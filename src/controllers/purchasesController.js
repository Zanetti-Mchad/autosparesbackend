const prisma = require("../config/prisma");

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
      include: { supplier: true, items: true, user: { select: { id: true, firstName: true, lastName: true } } },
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
        include: { items: true, supplier: true },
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
  recordPurchasePayment,
};
