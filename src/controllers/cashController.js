const { formatResponse, prisma } = require("./_helpers");

const listCashTxns = async (req, res) => {
  try {
    const { type, from, to } = req.query;
    const where = {
      ...(type ? { type } : {}),
      ...(from || to
        ? {
            txnDate: {
              ...(from ? { gte: new Date(from) } : {}),
              ...(to ? { lte: new Date(to) } : {}),
            },
          }
        : {}),
    };
    const rows = await prisma.cashTransaction.findMany({
      where,
      include: {
        paymentMethod: true,
        store: true,
        user: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { txnDate: "desc" },
      take: 300,
    });
    const cashIn = rows.filter((r) => r.type === "IN").reduce((s, r) => s + r.amount, 0);
    const cashOut = rows.filter((r) => r.type === "OUT").reduce((s, r) => s + r.amount, 0);
    return res.status(200).json(
      formatResponse(200, "Cash transactions", { transactions: rows, cashIn, cashOut, net: cashIn - cashOut })
    );
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const createCashTxn = async (req, res) => {
  try {
    const { type, amount, paymentMethodId, storeId, reference, notes, counterparty, txnDate } = req.body;
    if (!["IN", "OUT"].includes(type)) {
      return res.status(400).json(formatResponse(400, "type must be IN or OUT"));
    }
    const parsed = parseFloat(amount);
    if (!parsed || parsed <= 0) return res.status(400).json(formatResponse(400, "Valid amount required"));

    const row = await prisma.cashTransaction.create({
      data: {
        type,
        amount: parsed,
        paymentMethodId: paymentMethodId || null,
        storeId: storeId || null,
        reference: reference || null,
        notes: notes || null,
        counterparty: counterparty || null,
        userId: req.user?.id || null,
        txnDate: txnDate ? new Date(txnDate) : new Date(),
      },
      include: { paymentMethod: true, store: true },
    });
    return res.status(201).json(formatResponse(201, `Cash ${type} recorded`, row));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const listMoneyTransfers = async (_req, res) => {
  try {
    const rows = await prisma.moneyTransfer.findMany({
      include: { user: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: { transferDate: "desc" },
      take: 200,
    });
    return res.status(200).json(formatResponse(200, "Money transfers", rows));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const createMoneyTransfer = async (req, res) => {
  try {
    const { fromMethodId, toMethodId, fromStoreId, toStoreId, amount, reference, notes, transferDate } = req.body;
    const parsed = parseFloat(amount);
    if (!parsed || parsed <= 0) return res.status(400).json(formatResponse(400, "Valid amount required"));

    const transfer = await prisma.$transaction(async (tx) => {
      const t = await tx.moneyTransfer.create({
        data: {
          fromMethodId: fromMethodId || null,
          toMethodId: toMethodId || null,
          fromStoreId: fromStoreId || null,
          toStoreId: toStoreId || null,
          amount: parsed,
          reference: reference || null,
          notes: notes || null,
          userId: req.user?.id || null,
          transferDate: transferDate ? new Date(transferDate) : new Date(),
          status: "Completed",
        },
      });
      await tx.cashTransaction.create({
        data: {
          type: "TRANSFER",
          amount: parsed,
          paymentMethodId: fromMethodId || null,
          storeId: fromStoreId || null,
          reference: reference || t.id,
          notes: notes || "Money transfer out",
          userId: req.user?.id || null,
        },
      });
      await tx.cashTransaction.create({
        data: {
          type: "TRANSFER",
          amount: parsed,
          paymentMethodId: toMethodId || null,
          storeId: toStoreId || null,
          reference: reference || t.id,
          notes: notes || "Money transfer in",
          userId: req.user?.id || null,
        },
      });
      return t;
    });

    return res.status(201).json(formatResponse(201, "Transfer recorded", transfer));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const transactionHistory = async (req, res) => {
  try {
    const { from, to } = req.query;
    let dateFilter;
    if (from || to) {
      dateFilter = {};
      if (from) {
        const start = new Date(from);
        start.setHours(0, 0, 0, 0);
        dateFilter.gte = start;
      }
      if (to) {
        const end = new Date(to);
        end.setHours(23, 59, 59, 999);
        dateFilter.lte = end;
      }
    }

    const [cash, payments, transfers] = await Promise.all([
      prisma.cashTransaction.findMany({
        where: dateFilter ? { txnDate: dateFilter } : {},
        orderBy: { txnDate: "desc" },
        take: 150,
        include: { paymentMethod: true },
      }),
      prisma.payment.findMany({
        where: dateFilter ? { paidAt: dateFilter } : {},
        orderBy: { paidAt: "desc" },
        take: 150,
        include: { order: { select: { orderNumber: true, customerName: true } } },
      }),
      prisma.moneyTransfer.findMany({
        where: dateFilter ? { transferDate: dateFilter } : {},
        orderBy: { transferDate: "desc" },
        take: 100,
      }),
    ]);

    const history = [
      ...cash.map((c) => ({
        id: c.id,
        kind: "cash",
        type: c.type,
        amount: c.amount,
        method: c.paymentMethod?.name || null,
        date: c.txnDate,
        notes: c.notes,
      })),
      ...payments.map((p) => ({
        id: p.id,
        kind: "sale_payment",
        type: "IN",
        amount: p.amount,
        method: p.method,
        date: p.paidAt,
        notes: p.order?.orderNumber || p.notes,
      })),
      ...transfers.map((t) => ({
        id: t.id,
        kind: "transfer",
        type: "TRANSFER",
        amount: t.amount,
        method: null,
        date: t.transferDate,
        notes: t.notes,
      })),
    ].sort((a, b) => new Date(b.date) - new Date(a.date));

    return res.status(200).json(formatResponse(200, "Transaction history", history));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const dailyReport = async (req, res) => {
  try {
    const day = req.query.date ? new Date(req.query.date) : new Date();
    const start = new Date(day);
    start.setHours(0, 0, 0, 0);
    const end = new Date(day);
    end.setHours(23, 59, 59, 999);

    const [orders, payments, cash, expenses] = await Promise.all([
      prisma.order.findMany({
        where: { createdAt: { gte: start, lte: end }, status: { not: "Cancelled" }, isDraft: false },
      }),
      prisma.payment.findMany({ where: { paidAt: { gte: start, lte: end } } }),
      prisma.cashTransaction.findMany({ where: { txnDate: { gte: start, lte: end } } }),
      prisma.expense.findMany({ where: { expenseDate: { gte: start, lte: end } } }),
    ]);

    const salesTotal = orders.reduce((s, o) => s + (o.total || 0), 0);
    const paymentsTotal = payments.reduce((s, p) => s + p.amount, 0);
    const cashIn = cash.filter((c) => c.type === "IN").reduce((s, c) => s + c.amount, 0);
    const cashOut = cash.filter((c) => c.type === "OUT").reduce((s, c) => s + c.amount, 0);
    const expenseTotal = expenses.reduce((s, e) => s + e.amount, 0);

    return res.status(200).json(
      formatResponse(200, "Daily report", {
        date: start,
        salesCount: orders.length,
        salesTotal,
        paymentsTotal,
        cashIn,
        cashOut,
        expenseTotal,
        netCash: cashIn + paymentsTotal - cashOut - expenseTotal,
        orders,
        payments,
        cash,
        expenses,
      })
    );
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

module.exports = {
  listCashTxns,
  createCashTxn,
  listMoneyTransfers,
  createMoneyTransfer,
  transactionHistory,
  dailyReport,
};
