const { formatResponse, prisma } = require("./_helpers");

const stockLevels = async (_req, res) => {
  try {
    const items = await prisma.inventory.findMany({
      where: { deletedAt: null, isActive: true },
      include: { category: true, brand: true },
      orderBy: { name: "asc" },
    });
    const levels = items.map((i) => ({
      ...i,
      status:
        i.quantity <= 0 ? "out" : i.quantity <= (i.minStock ?? 0) ? "low" : "ok",
    }));
    return res.status(200).json(formatResponse(200, "Stock levels", levels));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const listMovements = async (req, res) => {
  try {
    const { inventoryId, type } = req.query;
    const rows = await prisma.stockMovement.findMany({
      where: {
        ...(inventoryId ? { inventoryId } : {}),
        ...(type ? { type } : {}),
      },
      include: {
        inventory: { select: { id: true, name: true } },
        store: true,
        user: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { movedAt: "desc" },
      take: 300,
    });
    return res.status(200).json(formatResponse(200, "Stock movements", rows));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const addStock = async (req, res) => {
  try {
    const { inventoryId, quantity, unitCost, storeId, notes, supplier } = req.body;
    const qty = parseInt(quantity, 10);
    if (!inventoryId || !qty || qty <= 0) {
      return res.status(400).json(formatResponse(400, "inventoryId and positive quantity required"));
    }
    const item = await prisma.inventory.findUnique({ where: { id: inventoryId } });
    if (!item) return res.status(404).json(formatResponse(404, "Product not found"));

    const cost = parseFloat(unitCost || item.costPrice || 0) || 0;

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.inventory.update({
        where: { id: inventoryId },
        data: { quantity: { increment: qty } },
      });
      if (req.user?.id) {
        await tx.restock.create({
          data: {
            inventoryId,
            quantity: qty,
            unitCost: cost,
            totalCost: cost * qty,
            supplier: supplier || null,
            notes: notes || null,
            userId: req.user.id,
          },
        });
      }
      const movement = await tx.stockMovement.create({
        data: {
          inventoryId,
          storeId: storeId || null,
          type: "RESTOCK",
          quantity: qty,
          notes: notes || null,
          userId: req.user?.id || null,
        },
      });
      return { updated, movement };
    });

    return res.status(201).json(formatResponse(201, "Stock added", result));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const listTransfers = async (_req, res) => {
  try {
    const rows = await prisma.stockTransfer.findMany({
      include: {
        fromStore: true,
        toStore: true,
        items: { include: { inventory: { select: { id: true, name: true } } } },
        user: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    return res.status(200).json(formatResponse(200, "Stock transfers", rows));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const createTransfer = async (req, res) => {
  try {
    const { fromStoreId, toStoreId, notes, items, complete } = req.body;
    if (!fromStoreId || !toStoreId) {
      return res.status(400).json(formatResponse(400, "fromStoreId and toStoreId required"));
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json(formatResponse(400, "items required"));
    }

    const transfer = await prisma.$transaction(async (tx) => {
      const count = await tx.stockTransfer.count();
      const transferNumber = `ST-${String(count + 1).padStart(5, "0")}`;
      const t = await tx.stockTransfer.create({
        data: {
          transferNumber,
          fromStoreId,
          toStoreId,
          notes: notes || null,
          userId: req.user?.id || null,
          status: complete ? "Completed" : "Draft",
          transferredAt: complete ? new Date() : null,
          items: {
            create: items.map((i) => ({
              inventoryId: i.inventoryId,
              quantity: parseInt(i.quantity, 10),
            })),
          },
        },
        include: { items: true, fromStore: true, toStore: true },
      });

      if (complete) {
        for (const i of items) {
          const qty = parseInt(i.quantity, 10);
          await tx.inventory.update({
            where: { id: i.inventoryId },
            data: { quantity: { decrement: qty } },
          });
          // Destination store shares same inventory pool in v1; log movement both ways
          await tx.stockMovement.create({
            data: {
              inventoryId: i.inventoryId,
              storeId: fromStoreId,
              type: "TRANSFER",
              quantity: -qty,
              reference: t.transferNumber,
              userId: req.user?.id || null,
            },
          });
          await tx.stockMovement.create({
            data: {
              inventoryId: i.inventoryId,
              storeId: toStoreId,
              type: "TRANSFER",
              quantity: qty,
              reference: t.transferNumber,
              userId: req.user?.id || null,
            },
          });
          // Re-add qty so net inventory unchanged (location tracking only in v1)
          await tx.inventory.update({
            where: { id: i.inventoryId },
            data: { quantity: { increment: qty } },
          });
        }
      }
      return t;
    });

    return res.status(201).json(formatResponse(201, "Transfer created", transfer));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const listReconciliations = async (_req, res) => {
  try {
    const rows = await prisma.stockReconciliation.findMany({
      include: {
        store: true,
        items: { include: { inventory: { select: { id: true, name: true } } } },
        user: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    return res.status(200).json(formatResponse(200, "Reconciliations", rows));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const createReconciliation = async (req, res) => {
  try {
    const { storeId, notes, items, apply } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json(formatResponse(400, "items required"));
    }

    const row = await prisma.$transaction(async (tx) => {
      const rec = await tx.stockReconciliation.create({
        data: {
          storeId: storeId || null,
          notes: notes || null,
          userId: req.user?.id || null,
          status: apply ? "Completed" : "Draft",
          reconciledAt: apply ? new Date() : null,
          items: {
            create: items.map((i) => {
              const systemQty = parseInt(i.systemQty, 10);
              const countedQty = parseInt(i.countedQty, 10);
              return {
                inventoryId: i.inventoryId,
                systemQty,
                countedQty,
                variance: countedQty - systemQty,
              };
            }),
          },
        },
        include: { items: true },
      });

      if (apply) {
        for (const i of rec.items) {
          await tx.inventory.update({
            where: { id: i.inventoryId },
            data: { quantity: i.countedQty },
          });
          await tx.stockMovement.create({
            data: {
              inventoryId: i.inventoryId,
              storeId: storeId || null,
              type: "RECONCILE",
              quantity: i.variance,
              reference: rec.id,
              notes: notes || null,
              userId: req.user?.id || null,
            },
          });
        }
      }
      return rec;
    });

    return res.status(201).json(formatResponse(201, "Reconciliation saved", row));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const listSpoilt = async (_req, res) => {
  try {
    const rows = await prisma.spoiltStock.findMany({
      include: {
        inventory: { select: { id: true, name: true } },
        store: true,
        user: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { spoiltAt: "desc" },
    });
    return res.status(200).json(formatResponse(200, "Spoilt stock", rows));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const createSpoilt = async (req, res) => {
  try {
    const { inventoryId, quantity, reason, storeId, spoiltAt } = req.body;
    const qty = parseInt(quantity, 10);
    if (!inventoryId || !qty || qty <= 0) {
      return res.status(400).json(formatResponse(400, "inventoryId and positive quantity required"));
    }

    const row = await prisma.$transaction(async (tx) => {
      const item = await tx.inventory.findUnique({ where: { id: inventoryId } });
      if (!item) throw new Error("Product not found");
      if (item.quantity < qty) throw new Error("Insufficient stock");

      await tx.inventory.update({
        where: { id: inventoryId },
        data: { quantity: { decrement: qty } },
      });
      const spoilt = await tx.spoiltStock.create({
        data: {
          inventoryId,
          storeId: storeId || null,
          quantity: qty,
          reason: reason || null,
          userId: req.user?.id || null,
          spoiltAt: spoiltAt ? new Date(spoiltAt) : new Date(),
        },
        include: { inventory: true, store: true },
      });
      await tx.stockMovement.create({
        data: {
          inventoryId,
          storeId: storeId || null,
          type: "SPOIL",
          quantity: -qty,
          notes: reason || null,
          userId: req.user?.id || null,
        },
      });
      return spoilt;
    });

    return res.status(201).json(formatResponse(201, "Spoilt stock recorded", row));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

module.exports = {
  stockLevels,
  listMovements,
  addStock,
  listTransfers,
  createTransfer,
  listReconciliations,
  createReconciliation,
  listSpoilt,
  createSpoilt,
};
