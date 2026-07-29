const prisma = require("../config/prisma");

const formatResponse = (statusCode, message, data = null) => ({
  status: { returnCode: statusCode, returnMessage: message },
  ...(data && { data }),
});

const generateBatchNumber = async (date = new Date()) => {
  const y = date.getFullYear().toString().slice(-2);
  const m = (date.getMonth() + 1).toString().padStart(2, "0");
  const d = date.getDate().toString().padStart(2, "0");
  const prefix = `PRD-${y}${m}${d}-`;
  const last = await prisma.productionLog.findFirst({
    where: { batchNumber: { startsWith: prefix } },
    orderBy: { batchNumber: "desc" },
  });
  let next = 1;
  if (last) {
    const part = parseInt(last.batchNumber.split("-").pop(), 10);
    if (!Number.isNaN(part)) next = part + 1;
  }
  return `${prefix}${next.toString().padStart(2, "0")}`;
};

const listProduction = async (req, res) => {
  try {
    const { from, to, limit = 50 } = req.query;
    const where = {
      ...(from || to
        ? {
            productionDate: {
              ...(from ? { gte: new Date(from) } : {}),
              ...(to ? { lte: new Date(to) } : {}),
            },
          }
        : {}),
    };

    const logs = await prisma.productionLog.findMany({
      where,
      include: {
        outputs: true,
        user: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { productionDate: "desc" },
      take: parseInt(limit, 10) || 50,
    });

    const summary = logs.reduce(
      (acc, row) => {
        acc.birdsReceived += row.birdsReceived;
        acc.birdsSlaughtered += row.birdsSlaughtered;
        acc.dressedWeightKg += row.dressedWeightKg;
        acc.wasteKg += row.wasteKg;
        acc.packsCompleted += row.packsCompleted;
        return acc;
      },
      { birdsReceived: 0, birdsSlaughtered: 0, dressedWeightKg: 0, wasteKg: 0, packsCompleted: 0 }
    );

    return res.status(200).json(formatResponse(200, "Production logs retrieved", { logs, summary }));
  } catch (error) {
    console.error("listProduction:", error);
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const getProduction = async (req, res) => {
  try {
    const log = await prisma.productionLog.findUnique({
      where: { id: req.params.id },
      include: {
        outputs: { include: { inventory: { select: { id: true, name: true, sku: true } } } },
        user: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    if (!log) return res.status(404).json(formatResponse(404, "Production log not found"));
    return res.status(200).json(formatResponse(200, "Production log retrieved", log));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const createProduction = async (req, res) => {
  try {
    const {
      productionDate,
      birdsReceived = 0,
      birdsSlaughtered = 0,
      liveWeightKg = 0,
      dressedWeightKg = 0,
      wasteKg = 0,
      packsCompleted = 0,
      notes,
      supervisorName,
      status = "Completed",
      batchNumber,
      outputs = [],
      updateStock = true,
    } = req.body;

    const received = parseInt(birdsReceived, 10) || 0;
    const slaughtered = parseInt(birdsSlaughtered, 10) || 0;
    const live = parseFloat(liveWeightKg) || 0;
    const dressed = parseFloat(dressedWeightKg) || 0;
    const waste = parseFloat(wasteKg) || (live > 0 && dressed >= 0 ? Math.max(0, live - dressed) : 0);
    const yieldPercent = live > 0 ? Math.round((dressed / live) * 10000) / 100 : 0;
    const date = productionDate ? new Date(productionDate) : new Date();
    const finalBatch = batchNumber?.trim() || (await generateBatchNumber(date));

    const preparedOutputs = (Array.isArray(outputs) ? outputs : []).map((o) => ({
      inventoryId: o.inventoryId || null,
      productName: o.productName || o.name || "Output",
      cutType: o.cutType || null,
      quantity: parseInt(o.quantity, 10) || 0,
      weightKg: parseFloat(o.weightKg) || 0,
      batchNumber: o.batchNumber || finalBatch,
      expiryDate: o.expiryDate ? new Date(o.expiryDate) : new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
    }));

    const packs =
      parseInt(packsCompleted, 10) ||
      preparedOutputs.reduce((s, o) => s + (o.quantity || 0), 0);

    const created = await prisma.$transaction(async (tx) => {
      const log = await tx.productionLog.create({
        data: {
          batchNumber: finalBatch,
          productionDate: date,
          status,
          birdsReceived: received,
          birdsSlaughtered: slaughtered,
          liveWeightKg: live,
          dressedWeightKg: dressed,
          wasteKg: waste,
          yieldPercent,
          packsCompleted: packs,
          notes: notes || null,
          supervisorName: supervisorName || null,
          userId: req.user?.id || null,
          outputs: { create: preparedOutputs },
        },
        include: { outputs: true },
      });

      if (updateStock) {
        for (const out of preparedOutputs) {
          if (!out.inventoryId || out.quantity <= 0) continue;
          await tx.inventory.update({
            where: { id: out.inventoryId },
            data: {
              quantity: { increment: out.quantity },
              batchNumber: out.batchNumber,
              expiryDate: out.expiryDate,
              ...(out.cutType ? { cutType: out.cutType } : {}),
            },
          });
        }
      }

      return log;
    });

    return res.status(201).json(formatResponse(201, "Production log created", created));
  } catch (error) {
    console.error("createProduction:", error);
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const getProductionStats = async (req, res) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);

    const [todayLogs, monthLogs] = await Promise.all([
      prisma.productionLog.findMany({ where: { productionDate: { gte: today } } }),
      prisma.productionLog.findMany({ where: { productionDate: { gte: monthStart } } }),
    ]);

    const reduce = (rows) =>
      rows.reduce(
        (a, r) => {
          a.birdsSlaughtered += r.birdsSlaughtered;
          a.dressedWeightKg += r.dressedWeightKg;
          a.wasteKg += r.wasteKg;
          a.packsCompleted += r.packsCompleted;
          a.avgYield += r.yieldPercent;
          return a;
        },
        { birdsSlaughtered: 0, dressedWeightKg: 0, wasteKg: 0, packsCompleted: 0, avgYield: 0 }
      );

    const t = reduce(todayLogs);
    const m = reduce(monthLogs);
    if (todayLogs.length) t.avgYield = Math.round((t.avgYield / todayLogs.length) * 100) / 100;
    if (monthLogs.length) m.avgYield = Math.round((m.avgYield / monthLogs.length) * 100) / 100;

    return res.status(200).json(
      formatResponse(200, "Production stats", {
        today: t,
        month: m,
        todayBatches: todayLogs.length,
        monthBatches: monthLogs.length,
      })
    );
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

module.exports = {
  listProduction,
  getProduction,
  createProduction,
  getProductionStats,
};
