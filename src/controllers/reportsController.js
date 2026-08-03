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

const periodFilter = (req) => {
  const { from, to } = req.query;
  const fromDate = from ? new Date(from) : startOfMonth();
  fromDate.setHours(0, 0, 0, 0);
  const toDate = to ? new Date(to) : new Date();
  toDate.setHours(23, 59, 59, 999);
  return { fromDate, toDate, dateFilter: { gte: fromDate, lte: toDate } };
};

const salesReport = async (req, res) => {
  try {
    const { fromDate, toDate, dateFilter } = periodFilter(req);
    const orders = await prisma.order.findMany({
      where: { createdAt: dateFilter, status: { not: "Cancelled" }, isDraft: false },
      include: { payments: true, items: true },
      orderBy: { createdAt: "desc" },
    });
    const revenue = orders.reduce((s, o) => s + (o.total || 0), 0);
    const paid = orders.reduce(
      (s, o) => s + (o.payments || []).reduce((ps, p) => ps + p.amount, 0),
      0
    );
    return res.status(200).json(
      formatResponse(200, "Sales report", {
        period: { from: fromDate, to: toDate },
        count: orders.length,
        revenue,
        paid,
        outstanding: revenue - paid,
        orders,
      })
    );
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const topSellingProducts = async (req, res) => {
  try {
    const { dateFilter, fromDate, toDate } = periodFilter(req);
    const orders = await prisma.order.findMany({
      where: { createdAt: dateFilter, status: { not: "Cancelled" }, isDraft: false },
      include: { items: true },
    });
    const map = new Map();
    for (const o of orders) {
      for (const i of o.items || []) {
        const cur = map.get(i.productName) || { name: i.productName, qty: 0, revenue: 0 };
        cur.qty += i.quantity;
        cur.revenue += i.totalPrice;
        map.set(i.productName, cur);
      }
    }
    const products = [...map.values()].sort((a, b) => b.qty - a.qty);
    return res.status(200).json(
      formatResponse(200, "Top selling products", { period: { from: fromDate, to: toDate }, products })
    );
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const productSalesReport = async (req, res) => topSellingProducts(req, res);

const profitAnalysis = async (req, res) => getProfitAndLoss(req, res);

const staffPerformance = async (req, res) => {
  try {
    const { dateFilter, fromDate, toDate } = periodFilter(req);
    const [expenses, production, deliveries, restocks] = await Promise.all([
      prisma.expense.groupBy({
        by: ["userId"],
        where: { expenseDate: dateFilter, userId: { not: null } },
        _sum: { amount: true },
        _count: true,
      }),
      prisma.productionLog.groupBy({
        by: ["userId"],
        where: { productionDate: dateFilter, userId: { not: null } },
        _count: true,
        _sum: { packsCompleted: true },
      }),
      prisma.delivery.groupBy({
        by: ["userId"],
        where: { createdAt: dateFilter, userId: { not: null } },
        _count: true,
      }),
      prisma.restock.groupBy({
        by: ["userId"],
        where: { restockDate: dateFilter },
        _count: true,
        _sum: { quantity: true },
      }),
    ]);

    const userIds = [
      ...new Set(
        [...expenses, ...production, ...deliveries, ...restocks]
          .map((r) => r.userId)
          .filter(Boolean)
      ),
    ];
    const users = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, firstName: true, lastName: true, role: true },
    });
    const byId = Object.fromEntries(users.map((u) => [u.id, u]));

    const staff = userIds.map((id) => {
      const exp = expenses.find((e) => e.userId === id);
      const prod = production.find((e) => e.userId === id);
      const del = deliveries.find((e) => e.userId === id);
      const rst = restocks.find((e) => e.userId === id);
      const u = byId[id];
      return {
        userId: id,
        name: u ? `${u.firstName} ${u.lastName || ""}`.trim() : id,
        role: u?.role,
        expensesLogged: exp?._count || 0,
        expenseAmount: exp?._sum?.amount || 0,
        productionBatches: prod?._count || 0,
        packsCompleted: prod?._sum?.packsCompleted || 0,
        deliveries: del?._count || 0,
        restocks: rst?._count || 0,
        restockQty: rst?._sum?.quantity || 0,
      };
    });

    return res.status(200).json(
      formatResponse(200, "Staff performance", { period: { from: fromDate, to: toDate }, staff })
    );
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const creditSalesReport = async (req, res) => {
  try {
    const { dateFilter, fromDate, toDate } = periodFilter(req);
    const orders = await prisma.order.findMany({
      where: {
        createdAt: dateFilter,
        status: { not: "Cancelled" },
        isDraft: false,
        OR: [{ paymentStatus: "Pending" }, { paymentStatus: "Partial" }],
      },
      include: { payments: true, customer: true },
      orderBy: { createdAt: "desc" },
    });
    const rows = orders.map((o) => {
      const paid = (o.payments || []).reduce((s, p) => s + p.amount, 0);
      return {
        ...o,
        paid,
        balance: (o.total || 0) - paid,
      };
    });
    const totalBalance = rows.reduce((s, r) => s + r.balance, 0);
    return res.status(200).json(
      formatResponse(200, "Credit sales", {
        period: { from: fromDate, to: toDate },
        count: rows.length,
        totalBalance,
        orders: rows,
      })
    );
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const netIncomeReport = async (req, res) => getProfitAndLoss(req, res);

const monthlyExpenseReport = async (req, res) => {
  try {
    const { dateFilter, fromDate, toDate } = periodFilter(req);
    const expenses = await prisma.expense.findMany({
      where: { expenseDate: dateFilter },
      orderBy: { expenseDate: "desc" },
    });
    const byCategory = {};
    for (const e of expenses) {
      byCategory[e.category] = (byCategory[e.category] || 0) + e.amount;
    }
    const total = expenses.reduce((s, e) => s + e.amount, 0);
    return res.status(200).json(
      formatResponse(200, "Monthly expense report", {
        period: { from: fromDate, to: toDate },
        total,
        byCategory,
        expenses,
      })
    );
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const taxReport = async (req, res) => {
  try {
    const { dateFilter, fromDate, toDate } = periodFilter(req);
    const orders = await prisma.order.findMany({
      where: { createdAt: dateFilter, status: { not: "Cancelled" }, isDraft: false, includeVat: true },
      select: {
        id: true,
        orderNumber: true,
        createdAt: true,
        subtotal: true,
        vatRate: true,
        vatAmount: true,
        total: true,
        customerName: true,
      },
      orderBy: { createdAt: "desc" },
    });
    const taxRates = await prisma.taxRate.findMany({ where: { isActive: true } });
    const totalVat = orders.reduce((s, o) => s + (o.vatAmount || 0), 0);
    const taxable = orders.reduce((s, o) => s + (o.subtotal || 0), 0);
    return res.status(200).json(
      formatResponse(200, "Tax report", {
        period: { from: fromDate, to: toDate },
        taxableSales: taxable,
        totalVat,
        taxRates,
        orders,
      })
    );
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

module.exports = {
  getProfitAndLoss,
  getAlerts,
  getInventoryValuation,
  salesReport,
  topSellingProducts,
  productSalesReport,
  profitAnalysis,
  staffPerformance,
  creditSalesReport,
  netIncomeReport,
  monthlyExpenseReport,
  taxReport,
};

