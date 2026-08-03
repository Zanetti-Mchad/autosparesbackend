const prisma = require("../config/prisma");
const { canManageByCreatorOrAdmin } = require("../utils/canManage");

const formatResponse = (statusCode, message, data = null) => ({
  status: { returnCode: statusCode, returnMessage: message },
  ...(data && { data }),
});

const generatePurchaseNumber = async () => {
  const now = new Date();
  const year = now.getFullYear().toString().slice(-2);
  const month = (now.getMonth() + 1).toString().padStart(2, "0");
  const prefix = `PUR/${year}/${month}/`;
  const last = await prisma.purchase.findFirst({
    where: { purchaseNumber: { startsWith: prefix } },
    orderBy: { purchaseNumber: "desc" },
  });
  let next = 1;
  if (last) next = parseInt(last.purchaseNumber.split("/").pop(), 10) + 1;
  return `${prefix}${next.toString().padStart(3, "0")}`;
};

const listPurchases = async (req, res) => {
  try {
    const purchases = await prisma.purchase.findMany({
      include: {
        supplier: { select: { id: true, name: true, phone: true } },
        items: true,
        user: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { purchaseDate: "desc" },
    });
    return res.status(200).json(formatResponse(200, "Purchases retrieved", purchases));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const getPurchase = async (req, res) => {
  try {
    const purchase = await prisma.purchase.findUnique({
      where: { id: req.params.id },
      include: {
        supplier: true,
        items: true,
        user: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    if (!purchase) return res.status(404).json(formatResponse(404, "Purchase not found"));
    return res.status(200).json(formatResponse(200, "Purchase retrieved", purchase));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const createPurchase = async (req, res) => {
  try {
    const {
      supplierId,
      invoiceNumber,
      items,
      amountPaid = 0,
      status = "Received",
      purchaseDate,
      dueDate,
      notes,
      updateStock = true,
    } = req.body;

    if (!supplierId) return res.status(400).json(formatResponse(400, "supplierId is required"));
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json(formatResponse(400, "Purchase items are required"));
    }

    const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, deletedAt: null } });
    if (!supplier) return res.status(404).json(formatResponse(404, "Supplier not found"));

    const prepared = items.map((item) => {
      const quantity = parseFloat(item.quantity) || 0;
      const unitCost = parseFloat(item.unitCost) || 0;
      return {
        inventoryId: item.inventoryId || null,
        itemName: item.itemName || item.name || "Item",
        quantity,
        unitCost,
        totalCost: quantity * unitCost,
      };
    });

    const subtotal = prepared.reduce((s, i) => s + i.totalCost, 0);
    const paid = parseFloat(amountPaid) || 0;
    const dueBalance = Math.max(0, subtotal - paid);
    const paymentStatus = paid <= 0 ? "Pending" : paid >= subtotal ? "Paid" : "Partial";

    const created = await prisma.$transaction(async (tx) => {
      const purchaseNumber = await generatePurchaseNumber();
      const purchase = await tx.purchase.create({
        data: {
          purchaseNumber,
          supplierId,
          invoiceNumber: invoiceNumber || null,
          status,
          paymentStatus,
          subtotal,
          total: subtotal,
          amountPaid: paid,
          dueBalance,
          purchaseDate: purchaseDate ? new Date(purchaseDate) : new Date(),
          dueDate: dueDate ? new Date(dueDate) : null,
          notes: notes || null,
          userId: req.user?.id || null,
          items: { create: prepared },
        },
        include: {
          items: true,
          supplier: true,
          user: { select: { id: true, firstName: true, lastName: true } },
        },
      });

      if (updateStock && status === "Received") {
        for (const item of prepared) {
          if (!item.inventoryId) continue;
          await tx.inventory.update({
            where: { id: item.inventoryId },
            data: {
              quantity: { increment: Math.round(item.quantity) },
              costPrice: item.unitCost,
            },
          });
        }
      }

      if (dueBalance > 0) {
        await tx.supplier.update({
          where: { id: supplierId },
          data: { amountOwed: { increment: dueBalance } },
        });
      }

      return purchase;
    });

    return res.status(201).json(formatResponse(201, "Purchase created", created));
  } catch (error) {
    console.error("createPurchase:", error);
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const updatePurchase = async (req, res) => {
  try {
    const existing = await prisma.purchase.findUnique({
      where: { id: req.params.id },
      include: { items: true },
    });
    if (!existing) return res.status(404).json(formatResponse(404, "Purchase not found"));

    if (!(await canManageByCreatorOrAdmin(req.user, existing.userId))) {
      return res
        .status(403)
        .json(formatResponse(403, "Only an admin or the user who created this purchase can edit it"));
    }

    const {
      supplierId,
      invoiceNumber,
      notes,
      amountPaid,
      itemName,
      quantity,
      unitCost,
      inventoryId,
    } = req.body;

    const firstItem = existing.items[0];
    const newQty =
      quantity !== undefined ? parseFloat(quantity) : firstItem?.quantity || 0;
    const newUnitCost =
      unitCost !== undefined ? parseFloat(unitCost) : firstItem?.unitCost || 0;
    if (!newQty || newQty <= 0) {
      return res.status(400).json(formatResponse(400, "Valid quantity required"));
    }
    if (Number.isNaN(newUnitCost) || newUnitCost < 0) {
      return res.status(400).json(formatResponse(400, "Valid unit cost required"));
    }

    const newTotal = newQty * newUnitCost;
    const paid =
      amountPaid !== undefined ? parseFloat(amountPaid) : existing.amountPaid;
    if (Number.isNaN(paid) || paid < 0) {
      return res.status(400).json(formatResponse(400, "Valid amount paid required"));
    }
    const dueBalance = Math.max(0, newTotal - paid);
    const paymentStatus = paid <= 0 ? "Pending" : paid >= newTotal ? "Paid" : "Partial";
    const nextSupplierId = supplierId || existing.supplierId;

    const updated = await prisma.$transaction(async (tx) => {
      if (existing.dueBalance > 0) {
        await tx.supplier.update({
          where: { id: existing.supplierId },
          data: { amountOwed: { decrement: existing.dueBalance } },
        });
      }

      if (existing.status === "Received" && firstItem?.inventoryId) {
        const qtyDelta = Math.round(newQty) - Math.round(firstItem.quantity);
        if (qtyDelta !== 0) {
          await tx.inventory.update({
            where: { id: firstItem.inventoryId },
            data: { quantity: { increment: qtyDelta } },
          });
        }
      }

      if (firstItem) {
        await tx.purchaseItem.update({
          where: { id: firstItem.id },
          data: {
            itemName: itemName !== undefined ? itemName : firstItem.itemName,
            quantity: newQty,
            unitCost: newUnitCost,
            totalCost: newTotal,
            inventoryId:
              inventoryId !== undefined ? inventoryId || null : firstItem.inventoryId,
          },
        });
      }

      const purchase = await tx.purchase.update({
        where: { id: existing.id },
        data: {
          supplierId: nextSupplierId,
          invoiceNumber:
            invoiceNumber !== undefined ? invoiceNumber || null : existing.invoiceNumber,
          notes: notes !== undefined ? notes || null : existing.notes,
          subtotal: newTotal,
          total: newTotal,
          amountPaid: paid,
          dueBalance,
          paymentStatus,
        },
        include: {
          supplier: { select: { id: true, name: true, phone: true } },
          items: true,
          user: { select: { id: true, firstName: true, lastName: true } },
        },
      });

      if (dueBalance > 0) {
        await tx.supplier.update({
          where: { id: nextSupplierId },
          data: { amountOwed: { increment: dueBalance } },
        });
      }

      return purchase;
    });

    return res.status(200).json(formatResponse(200, "Purchase updated", updated));
  } catch (error) {
    console.error("updatePurchase:", error);
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const deletePurchase = async (req, res) => {
  try {
    const existing = await prisma.purchase.findUnique({
      where: { id: req.params.id },
      include: { items: true },
    });
    if (!existing) return res.status(404).json(formatResponse(404, "Purchase not found"));

    if (!(await canManageByCreatorOrAdmin(req.user, existing.userId))) {
      return res
        .status(403)
        .json(formatResponse(403, "Only an admin or the user who created this purchase can delete it"));
    }

    await prisma.$transaction(async (tx) => {
      if (existing.dueBalance > 0) {
        await tx.supplier.update({
          where: { id: existing.supplierId },
          data: { amountOwed: { decrement: existing.dueBalance } },
        });
      }

      if (existing.status === "Received") {
        for (const item of existing.items) {
          if (!item.inventoryId) continue;
          await tx.inventory.update({
            where: { id: item.inventoryId },
            data: { quantity: { decrement: Math.round(item.quantity) } },
          });
        }
      }

      await tx.purchase.delete({ where: { id: existing.id } });
    });

    return res.status(200).json(formatResponse(200, "Purchase deleted"));
  } catch (error) {
    console.error("deletePurchase:", error);
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const recordPurchasePayment = async (req, res) => {
  try {
    const { amount } = req.body;
    const paidNow = parseFloat(amount);
    if (!paidNow || paidNow <= 0) {
      return res.status(400).json(formatResponse(400, "Valid payment amount required"));
    }

    const purchase = await prisma.purchase.findUnique({ where: { id: req.params.id } });
    if (!purchase) return res.status(404).json(formatResponse(404, "Purchase not found"));

    const amountPaid = purchase.amountPaid + paidNow;
    const dueBalance = Math.max(0, purchase.total - amountPaid);
    const paymentStatus = dueBalance <= 0 ? "Paid" : "Partial";

    const updated = await prisma.$transaction(async (tx) => {
      const p = await tx.purchase.update({
        where: { id: purchase.id },
        data: { amountPaid, dueBalance, paymentStatus },
        include: { supplier: true, items: true },
      });
      await tx.supplier.update({
        where: { id: purchase.supplierId },
        data: { amountOwed: { decrement: Math.min(paidNow, purchase.dueBalance) } },
      });
      return p;
    });

    return res.status(200).json(formatResponse(200, "Payment recorded", updated));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

module.exports = {
  listPurchases,
  getPurchase,
  createPurchase,
  updatePurchase,
  deletePurchase,
  recordPurchasePayment,
};
