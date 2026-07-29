const prisma = require("../config/prisma");

const formatResponse = (statusCode, message, data = null) => ({
  status: { returnCode: statusCode, returnMessage: message },
  ...(data && { data }),
});

const startOfDay = (d = new Date()) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

const startOfMonth = (d = new Date()) => {
  const x = new Date(d.getFullYear(), d.getMonth(), 1);
  x.setHours(0, 0, 0, 0);
  return x;
};

const daysAgo = (n) => {
  const x = new Date();
  x.setDate(x.getDate() - n);
  x.setHours(0, 0, 0, 0);
  return x;
};

/**
 * Profit & Loss + dashboard money metrics
 * Revenue − COGS − Expenses = Net Profit
 */
const getProfitAndLoss = async (req, res) => {
  try {
    const { from, to } = req.query;
    const fromDate = from ? new Date(from) : startOfMonth();
    const toDate = to ? new Date(to) : new Date();

    const dateFilter = { gte: fromDate, lte: toDate };

    const [orders, expenses, payments, customersDue, inventoryRows, expiringSoon] = await Promise.all([
      prisma.order.findMany({
        where: { createdAt: dateFilter, status: { not: "Cancelled" } },
        include: { items: true, payments: true },
      }),
      prisma.expense.findMany({ where: { expenseDate: dateFilter } }),
      prisma.payment.findMany({ where: { paidAt: dateFilter } }),
      prisma.customer.aggregate({
        where: { outstandingBalance: { gt: 0 }, deletedAt: null },
        _sum: { outstandingBalance: true },
        _count: true,
      }),
      prisma.inventory.findMany({
        where: { deletedAt: null, isActive: true },
        select: { quantity: true, minStock: true },
      }),
      prisma.inventory.count({
        where: {
          deletedAt: null,
          expiryDate: {
            not: null,
            lte: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            gte: new Date(),
          },
        },
      }),
    ]);

    const lowStock = inventoryRows.filter((r) => r.quantity <= (r.minStock ?? 0)).length;

    const revenue = orders.reduce((s, o) => s + (o.total || 0), 0);
    const cogs = orders.reduce(
      (s, o) =>
        s +
        (o.items || []).reduce((is, item) => is + (item.costPrice || 0) * item.quantity, 0),
      0
    );
    const expenseTotal = expenses.reduce((s, e) => s + e.amount, 0);
    const grossProfit = revenue - cogs;
    const netProfit = grossProfit - expenseTotal;
    const profitMargin = revenue > 0 ? (netProfit / revenue) * 100 : 0;
    const cashInHand = payments.reduce((s, p) => s + p.amount, 0);

    const todayStart = startOfDay();
    const weekStart = daysAgo(7);
    const monthStart = startOfMonth();

    const [todayOrders, weekOrders, monthOrders, monthExpenses] = await Promise.all([
      prisma.order.findMany({
        where: { createdAt: { gte: todayStart }, status: { not: "Cancelled" } },
      }),
      prisma.order.findMany({
        where: { createdAt: { gte: weekStart }, status: { not: "Cancelled" } },
      }),
      prisma.order.findMany({
        where: { createdAt: { gte: monthStart }, status: { not: "Cancelled" } },
      }),
      prisma.expense.findMany({ where: { expenseDate: { gte: monthStart } } }),
    ]);

    const sumTotal = (rows) => rows.reduce((s, o) => s + (o.total || 0), 0);

    // Best sellers in period
    const productMap = new Map();
    for (const order of orders) {
      for (const item of order.items || []) {
        const cur = productMap.get(item.productName) || { name: item.productName, qty: 0, revenue: 0 };
        cur.qty += item.quantity;
        cur.revenue += item.totalPrice;
        productMap.set(item.productName, cur);
      }
    }
    const bestSellers = [...productMap.values()].sort((a, b) => b.qty - a.qty).slice(0, 8);

    // Expense by category (month)
    const expenseByCategory = {};
    for (const e of monthExpenses) {
      expenseByCategory[e.category] = (expenseByCategory[e.category] || 0) + e.amount;
    }

    // Simple sales chart last 7 days
    const salesChart = [];
    for (let i = 6; i >= 0; i--) {
      const day = daysAgo(i);
      const next = new Date(day);
      next.setDate(next.getDate() + 1);
      const dayOrders = weekOrders.filter((o) => o.createdAt >= day && o.createdAt < next);
      salesChart.push({
        date: day.toLocaleDateString("en-UG", { weekday: "short", day: "numeric" }),
        sales: sumTotal(dayOrders),
      });
    }

    return res.status(200).json(
      formatResponse(200, "P&L retrieved", {
        period: { from: fromDate, to: toDate },
        revenue,
        cogs,
        expenses: expenseTotal,
        grossProfit,
        netProfit,
        profitMargin: Math.round(profitMargin * 100) / 100,
        cashInHand,
        todaySales: sumTotal(todayOrders),
        weeklyRevenue: sumTotal(weekOrders),
        monthlyRevenue: sumTotal(monthOrders),
        monthlyExpenses: monthExpenses.reduce((s, e) => s + e.amount, 0),
        outstandingBalances: customersDue._sum.outstandingBalance || 0,
        customersWithBalance: customersDue._count || 0,
        lowStockCount: lowStock,
        expiringSoonCount: expiringSoon,
        bestSellers,
        expenseByCategory,
        salesChart,
      })
    );
  } catch (error) {
    console.error("getProfitAndLoss:", error);
    return res.status(500).json(formatResponse(500, error.message));
  }
};

/**
 * Operational alerts: low stock, expiry, balances, supplier dues, deliveries
 */
const getAlerts = async (_req, res) => {
  try {
    const now = new Date();
    const in7 = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const [inventory, customersDue, suppliersDue, pendingDeliveries, openOrders] = await Promise.all([
      prisma.inventory.findMany({
        where: { deletedAt: null, isActive: true },
        select: {
          id: true,
          name: true,
          quantity: true,
          minStock: true,
          expiryDate: true,
          batchNumber: true,
          kind: true,
          sku: true,
        },
      }),
      prisma.customer.findMany({
        where: { outstandingBalance: { gt: 0 }, deletedAt: null },
        select: {
          id: true,
          name: true,
          companyName: true,
          phone: true,
          outstandingBalance: true,
          creditLimit: true,
        },
        take: 20,
      }),
      prisma.supplier.findMany({
        where: { amountOwed: { gt: 0 }, deletedAt: null },
        select: { id: true, name: true, phone: true, amountOwed: true },
        take: 20,
      }),
      prisma.delivery.findMany({
        where: { status: { in: ["Pending", "Assigned", "OutForDelivery"] } },
        select: {
          id: true,
          deliveryNumber: true,
          status: true,
          route: true,
          driverName: true,
          customerName: true,
        },
        take: 20,
      }),
      prisma.order.findMany({
        where: {
          status: { in: ["Pending", "Preparing", "Packed", "Out for delivery"] },
          source: { not: "pos" },
        },
        select: {
          id: true,
          orderNumber: true,
          status: true,
          source: true,
          customerName: true,
          total: true,
        },
        take: 30,
        orderBy: { createdAt: "desc" },
      }),
    ]);

    const lowStock = inventory
      .filter((i) => i.quantity <= (i.minStock ?? 0))
      .map((i) => ({
        type: "low_stock",
        severity: i.quantity <= 0 ? "high" : "medium",
        message: `${i.name} is low (${i.quantity} left, min ${i.minStock ?? 0}) — restock to clear`,
        refId: i.id,
        meta: i,
      }));

    const expired = inventory
      .filter((i) => i.expiryDate && i.expiryDate < now)
      .map((i) => ({
        type: "expired",
        severity: "high",
        message: `${i.name} expired (batch ${i.batchNumber || "—"})`,
        refId: i.id,
        meta: i,
      }));

    const expiring = inventory
      .filter((i) => i.expiryDate && i.expiryDate >= now && i.expiryDate <= in7)
      .map((i) => ({
        type: "expiring",
        severity: "medium",
        message: `${i.name} expires soon (${i.expiryDate.toISOString().slice(0, 10)})`,
        refId: i.id,
        meta: i,
      }));

    const customerAlerts = customersDue.map((c) => ({
      type: "customer_balance",
      severity: c.creditLimit > 0 && c.outstandingBalance >= c.creditLimit ? "high" : "medium",
      message: `${c.companyName || c.name} owes UGX ${c.outstandingBalance.toLocaleString()}`,
      refId: c.id,
      meta: c,
    }));

    const supplierAlerts = suppliersDue.map((s) => ({
      type: "supplier_due",
      severity: "medium",
      message: `Pay ${s.name}: UGX ${s.amountOwed.toLocaleString()}`,
      refId: s.id,
      meta: s,
    }));

    const deliveryAlerts = pendingDeliveries.map((d) => ({
      type: "delivery",
      severity: d.status === "OutForDelivery" ? "medium" : "low",
      message: `Delivery ${d.deliveryNumber} — ${d.status}`,
      refId: d.id,
      meta: d,
    }));

    const orderAlerts = openOrders.map((o) => ({
      type: "order_pipeline",
      severity: o.status === "Pending" ? "medium" : "low",
      message: `Order ${o.orderNumber} (${o.source || "order"}) is ${o.status}`,
      refId: o.id,
      meta: o,
    }));

    const alerts = [
      ...expired,
      ...lowStock,
      ...expiring,
      ...customerAlerts,
      ...supplierAlerts,
      ...deliveryAlerts,
      ...orderAlerts,
    ];

    return res.status(200).json(
      formatResponse(200, "Alerts retrieved", {
        count: alerts.length,
        alerts,
        summary: {
          lowStock: lowStock.length,
          expired: expired.length,
          expiring: expiring.length,
          customerBalances: customerAlerts.length,
          supplierDues: supplierAlerts.length,
          openDeliveries: deliveryAlerts.length,
          openOrders: orderAlerts.length,
        },
      })
    );
  } catch (error) {
    console.error("getAlerts:", error);
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const getInventoryValuation = async (_req, res) => {
  try {
    const items = await prisma.inventory.findMany({
      where: { deletedAt: null, isActive: true },
      include: { category: { select: { name: true } } },
      orderBy: { name: "asc" },
    });

    const rows = items.map((i) => {
      const cost = i.costPrice || 0;
      const price = i.price || 0;
      return {
        id: i.id,
        name: i.name,
        sku: i.sku,
        category: i.category?.name,
        kind: i.kind,
        batchNumber: i.batchNumber,
        expiryDate: i.expiryDate,
        quantity: i.quantity,
        costPrice: cost,
        sellingPrice: price,
        stockValueAtCost: cost * i.quantity,
        stockValueAtSell: price * i.quantity,
      };
    });

    const totals = rows.reduce(
      (a, r) => {
        a.atCost += r.stockValueAtCost;
        a.atSell += r.stockValueAtSell;
        a.units += r.quantity;
        return a;
      },
      { atCost: 0, atSell: 0, units: 0 }
    );

    return res.status(200).json(formatResponse(200, "Inventory valuation", { rows, totals }));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

module.exports = { getProfitAndLoss, getAlerts, getInventoryValuation };

