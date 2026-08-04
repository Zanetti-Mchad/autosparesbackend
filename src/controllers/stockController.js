const { formatResponse, prisma } = require("./_helpers");
const { canManageByCreatorOrAdmin } = require("../utils/canManage");
const {
  getStoreQty,
  adjustStoreStock,
  setStoreStock,
} = require("../utils/storeStock");

const stockStatus = (qty, minStock) =>
  qty <= 0 ? "out" : qty <= (minStock ?? 0) ? "low" : "ok";

/**
 * Stock levels: per-store rows + one "All stores" total per product.
 * Query: ?view=store|total|both (default both)
 * Optional: ?storeId=id1,id2 or repeated storeId= for multiple stores
 */
const stockLevels = async (req, res) => {
  try {
    const view = String(req.query.view || "both").toLowerCase();
    const rawStore = req.query.storeId;
    let storeIds = [];
    if (Array.isArray(rawStore)) {
      storeIds = rawStore.flatMap((v) => String(v).split(",")).map((s) => s.trim()).filter(Boolean);
    } else if (rawStore) {
      storeIds = String(rawStore).split(",").map((s) => s.trim()).filter(Boolean);
    }

    const [items, storeStocks] = await Promise.all([
      prisma.inventory.findMany({
        where: { deletedAt: null, isActive: true },
        include: { category: true, brand: true },
        orderBy: { name: "asc" },
      }),
      prisma.storeStock.findMany({
        where: {
          ...(storeIds.length ? { storeId: { in: storeIds } } : {}),
          inventory: { deletedAt: null, isActive: true },
        },
        include: {
          inventory: { include: { category: true, brand: true } },
          store: true,
        },
        orderBy: [{ store: { name: "asc" } }, { inventory: { name: "asc" } }],
      }),
    ]);

    const levels = [];

    if (view === "store" || view === "both") {
      for (const ss of storeStocks) {
        const inv = ss.inventory;
        levels.push({
          id: ss.id,
          inventoryId: inv.id,
          name: inv.name,
          sku: inv.sku,
          barcode: inv.barcode,
          quantity: ss.quantity,
          minStock: inv.minStock,
          store: ss.store?.name || "—",
          storeId: ss.storeId,
          isTotal: false,
          status: stockStatus(ss.quantity, inv.minStock),
          category: inv.category,
          brand: inv.brand,
        });
      }
    }

    if (view === "total" || view === "both") {
      for (const i of items) {
        const matched = storeStocks.filter((ss) => ss.inventoryId === i.id);
        const storeSum = matched.reduce((s, ss) => s + ss.quantity, 0);
        // When filtering stores, total row reflects sum of selected stores only
        const quantity = storeIds.length ? storeSum : i.quantity;
        levels.push({
          id: `total-${i.id}`,
          inventoryId: i.id,
          name: i.name,
          sku: i.sku,
          barcode: i.barcode,
          quantity,
          storeSum,
          minStock: i.minStock,
          store: storeIds.length ? "Selected stores" : "All stores",
          storeId: null,
          isTotal: true,
          status: stockStatus(quantity, i.minStock),
          category: i.category,
          brand: i.brand,
        });
      }
    }

    return res.status(200).json(formatResponse(200, "Stock levels", levels));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const listMovements = async (req, res) => {
  try {
    const { inventoryId, type, storeId } = req.query;
    const rows = await prisma.stockMovement.findMany({
      where: {
        ...(inventoryId ? { inventoryId } : {}),
        ...(type ? { type } : {}),
        ...(storeId ? { storeId } : {}),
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

    if (storeId) {
      const store = await prisma.store.findUnique({ where: { id: storeId } });
      if (!store) return res.status(404).json(formatResponse(404, "Store not found"));
    }

    const cost = parseFloat(unitCost || item.costPrice || 0) || 0;

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.inventory.update({
        where: { id: inventoryId },
        data: { quantity: { increment: qty } },
      });

      if (storeId) {
        await adjustStoreStock(tx, {
          inventoryId,
          storeId,
          delta: qty,
          productName: item.name,
        });
      }

      let restock = null;
      if (req.user?.id) {
        restock = await tx.restock.create({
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
          reference: restock?.id || null,
          userId: req.user?.id || null,
        },
      });
      return { updated, movement, restock };
    });

    return res.status(201).json(formatResponse(201, "Stock added", result));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

/**
 * Bulk add stock from Excel import (or any array of rows).
 * Body: { items: [{ sku?, productName?, inventoryId?, quantity, unitCost?, storeId?, storeName?, supplier?, notes? }] }
 * Resolves product by inventoryId → SKU → product name; store by storeId → store name.
 * Continues on per-row errors and returns a summary.
 */
const addStockBulk = async (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : null;
    if (!items || items.length === 0) {
      return res.status(400).json(formatResponse(400, "items array is required and must not be empty"));
    }
    if (items.length > 500) {
      return res.status(400).json(formatResponse(400, "Maximum 500 rows per upload"));
    }

    const [inventory, stores] = await Promise.all([
      prisma.inventory.findMany({
        where: { deletedAt: null },
        select: { id: true, name: true, sku: true, costPrice: true },
      }),
      prisma.store.findMany({
        where: { isActive: true },
        select: { id: true, name: true },
      }),
    ]);

    const byId = new Map(inventory.map((i) => [i.id, i]));
    const bySku = new Map(
      inventory
        .filter((i) => i.sku)
        .map((i) => [String(i.sku).trim().toLowerCase(), i])
    );
    const byName = new Map();
    for (const i of inventory) {
      const key = String(i.name || "").trim().toLowerCase();
      if (!key) continue;
      if (!byName.has(key)) byName.set(key, []);
      byName.get(key).push(i);
    }
    const storeById = new Map(stores.map((s) => [s.id, s]));
    const storeByName = new Map(
      stores.map((s) => [String(s.name).trim().toLowerCase(), s])
    );

    const results = [];
    let successCount = 0;
    let failCount = 0;

    for (let index = 0; index < items.length; index++) {
      const row = items[index] || {};
      const rowNum = index + 1;
      try {
        const qty = parseInt(row.quantity, 10);
        if (!qty || qty <= 0) {
          throw new Error("quantity must be a positive integer");
        }

        let item = null;
        if (row.inventoryId && byId.has(String(row.inventoryId))) {
          item = byId.get(String(row.inventoryId));
        } else if (row.sku) {
          item = bySku.get(String(row.sku).trim().toLowerCase()) || null;
          if (!item) throw new Error(`SKU not found: ${row.sku}`);
        } else if (row.productName) {
          const matches = byName.get(String(row.productName).trim().toLowerCase()) || [];
          if (matches.length === 0) throw new Error(`Product not found: ${row.productName}`);
          if (matches.length > 1) {
            throw new Error(
              `Multiple products named "${row.productName}" — use SKU to disambiguate`
            );
          }
          item = matches[0];
        } else {
          throw new Error("Provide sku, productName, or inventoryId");
        }

        let resolvedStoreId = null;
        if (row.storeId) {
          if (!storeById.has(String(row.storeId))) throw new Error("Store id not found");
          resolvedStoreId = String(row.storeId);
        } else if (row.storeName && String(row.storeName).trim()) {
          const store = storeByName.get(String(row.storeName).trim().toLowerCase());
          if (!store) throw new Error(`Store not found: ${row.storeName}`);
          resolvedStoreId = store.id;
        }

        const cost =
          parseFloat(row.unitCost != null && row.unitCost !== "" ? row.unitCost : item.costPrice || 0) ||
          0;
        const supplier =
          row.supplier != null && String(row.supplier).trim()
            ? String(row.supplier).trim()
            : null;
        const notes =
          row.notes != null && String(row.notes).trim() ? String(row.notes).trim() : null;

        const result = await prisma.$transaction(async (tx) => {
          const updated = await tx.inventory.update({
            where: { id: item.id },
            data: { quantity: { increment: qty } },
          });

          if (resolvedStoreId) {
            await adjustStoreStock(tx, {
              inventoryId: item.id,
              storeId: resolvedStoreId,
              delta: qty,
              productName: item.name,
            });
          }

          let restock = null;
          if (req.user?.id) {
            restock = await tx.restock.create({
              data: {
                inventoryId: item.id,
                quantity: qty,
                unitCost: cost,
                totalCost: cost * qty,
                supplier,
                notes,
                userId: req.user.id,
              },
            });
          }

          const movement = await tx.stockMovement.create({
            data: {
              inventoryId: item.id,
              storeId: resolvedStoreId || null,
              type: "RESTOCK",
              quantity: qty,
              notes,
              reference: restock?.id || null,
              userId: req.user?.id || null,
            },
          });
          return { updated, movement, restock };
        });

        successCount += 1;
        results.push({
          row: rowNum,
          ok: true,
          inventoryId: item.id,
          productName: item.name,
          sku: item.sku,
          quantity: qty,
          restockId: result.restock?.id || null,
        });
      } catch (err) {
        failCount += 1;
        results.push({
          row: rowNum,
          ok: false,
          error: err.message || "Failed",
          sku: row.sku || null,
          productName: row.productName || null,
        });
      }
    }

    const statusCode = successCount > 0 ? 200 : 400;
    return res.status(statusCode).json(
      formatResponse(statusCode, `Bulk stock add: ${successCount} succeeded, ${failCount} failed`, {
        successCount,
        failCount,
        results,
      })
    );
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const listRestocks = async (_req, res) => {
  try {
    const rows = await prisma.restock.findMany({
      include: {
        inventory: { select: { id: true, name: true, sku: true, quantity: true } },
        user: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { restockDate: "desc" },
      take: 300,
    });
    return res.status(200).json(formatResponse(200, "Restocks", rows));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const updateRestock = async (req, res) => {
  try {
    const existing = await prisma.restock.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json(formatResponse(404, "Restock not found"));

    if (!(await canManageByCreatorOrAdmin(req.user, existing.userId))) {
      return res
        .status(403)
        .json(formatResponse(403, "Only an admin or the user who created this restock can edit it"));
    }

    const { quantity, unitCost, supplier, notes } = req.body;
    const newQty = quantity !== undefined ? parseInt(quantity, 10) : existing.quantity;
    if (!newQty || newQty <= 0) {
      return res.status(400).json(formatResponse(400, "Positive quantity required"));
    }
    const newCost =
      unitCost !== undefined ? parseFloat(unitCost) : existing.unitCost;
    if (Number.isNaN(newCost) || newCost < 0) {
      return res.status(400).json(formatResponse(400, "Valid unit cost required"));
    }

    const qtyDelta = newQty - existing.quantity;

    const row = await prisma.$transaction(async (tx) => {
      const linked = await tx.stockMovement.findFirst({
        where: { reference: existing.id, type: "RESTOCK" },
      });

      if (qtyDelta !== 0) {
        await tx.inventory.update({
          where: { id: existing.inventoryId },
          data: { quantity: { increment: qtyDelta } },
        });
        if (linked?.storeId) {
          await adjustStoreStock(tx, {
            inventoryId: existing.inventoryId,
            storeId: linked.storeId,
            delta: qtyDelta,
          });
        }
      }

      const updated = await tx.restock.update({
        where: { id: existing.id },
        data: {
          quantity: newQty,
          unitCost: newCost,
          totalCost: newCost * newQty,
          supplier: supplier !== undefined ? supplier || null : existing.supplier,
          notes: notes !== undefined ? notes || null : existing.notes,
        },
        include: {
          inventory: { select: { id: true, name: true, sku: true, quantity: true } },
          user: { select: { id: true, firstName: true, lastName: true } },
        },
      });

      if (linked) {
        await tx.stockMovement.update({
          where: { id: linked.id },
          data: {
            quantity: newQty,
            notes: notes !== undefined ? notes || null : linked.notes,
          },
        });
      }

      return updated;
    });

    return res.status(200).json(formatResponse(200, "Restock updated", row));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const deleteRestock = async (req, res) => {
  try {
    const existing = await prisma.restock.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json(formatResponse(404, "Restock not found"));

    if (!(await canManageByCreatorOrAdmin(req.user, existing.userId))) {
      return res
        .status(403)
        .json(formatResponse(403, "Only an admin or the user who created this restock can delete it"));
    }

    await prisma.$transaction(async (tx) => {
      const linked = await tx.stockMovement.findFirst({
        where: { reference: existing.id, type: "RESTOCK" },
      });

      await tx.inventory.update({
        where: { id: existing.inventoryId },
        data: { quantity: { decrement: existing.quantity } },
      });

      if (linked?.storeId) {
        await adjustStoreStock(tx, {
          inventoryId: existing.inventoryId,
          storeId: linked.storeId,
          delta: -existing.quantity,
        });
      }

      await tx.stockMovement.deleteMany({
        where: { reference: existing.id, type: "RESTOCK" },
      });
      await tx.restock.delete({ where: { id: existing.id } });
    });

    return res.status(200).json(formatResponse(200, "Restock deleted"));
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
    if (fromStoreId === toStoreId) {
      return res.status(400).json(formatResponse(400, "fromStoreId and toStoreId must differ"));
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
          if (!qty || qty <= 0) throw new Error("Transfer quantity must be positive");

          const inv = await tx.inventory.findUnique({ where: { id: i.inventoryId } });
          if (!inv) throw new Error(`Product not found: ${i.inventoryId}`);

          await adjustStoreStock(tx, {
            inventoryId: i.inventoryId,
            storeId: fromStoreId,
            delta: -qty,
            productName: inv.name,
          });
          await adjustStoreStock(tx, {
            inventoryId: i.inventoryId,
            storeId: toStoreId,
            delta: qty,
            productName: inv.name,
          });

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
      const prepared = [];
      for (const i of items) {
        const systemQty =
          storeId && i.systemQty === undefined
            ? await getStoreQty(tx, i.inventoryId, storeId)
            : parseInt(i.systemQty, 10);
        const countedQty = parseInt(i.countedQty, 10);
        prepared.push({
          inventoryId: i.inventoryId,
          systemQty,
          countedQty,
          variance: countedQty - systemQty,
        });
      }

      const rec = await tx.stockReconciliation.create({
        data: {
          storeId: storeId || null,
          notes: notes || null,
          userId: req.user?.id || null,
          status: apply ? "Completed" : "Draft",
          reconciledAt: apply ? new Date() : null,
          items: { create: prepared },
        },
        include: { items: true },
      });

      if (apply) {
        for (const i of rec.items) {
          if (storeId) {
            const before = await getStoreQty(tx, i.inventoryId, storeId);
            await setStoreStock(tx, {
              inventoryId: i.inventoryId,
              storeId,
              quantity: i.countedQty,
            });
            const variance = i.countedQty - before;
            if (variance !== 0) {
              await tx.inventory.update({
                where: { id: i.inventoryId },
                data: { quantity: { increment: variance } },
              });
            }
          } else {
            await tx.inventory.update({
              where: { id: i.inventoryId },
              data: { quantity: i.countedQty },
            });
          }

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

      if (storeId) {
        await adjustStoreStock(tx, {
          inventoryId,
          storeId,
          delta: -qty,
          productName: item.name,
        });
      }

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
  addStockBulk,
  listRestocks,
  updateRestock,
  deleteRestock,
  listTransfers,
  createTransfer,
  listReconciliations,
  createReconciliation,
  listSpoilt,
  createSpoilt,
};
