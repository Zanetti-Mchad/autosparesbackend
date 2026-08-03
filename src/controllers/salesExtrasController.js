const { formatResponse, prisma } = require("./_helpers");

const listInvoices = async (_req, res) => {
  try {
    const rows = await prisma.invoice.findMany({
      include: {
        customer: { select: { id: true, name: true, companyName: true } },
        order: { select: { id: true, orderNumber: true, status: true } },
      },
      orderBy: { issuedAt: "desc" },
    });
    return res.status(200).json(formatResponse(200, "Invoices", rows));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const createInvoiceFromOrder = async (req, res) => {
  try {
    const { orderId, dueDate, notes } = req.body;
    if (!orderId) return res.status(400).json(formatResponse(400, "orderId required"));

    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) return res.status(404).json(formatResponse(404, "Order not found"));

    const existing = await prisma.invoice.findUnique({ where: { orderId } });
    if (existing) return res.status(200).json(formatResponse(200, "Invoice exists", existing));

    const count = await prisma.invoice.count();
    const invoiceNumber = `INV-${String(count + 1).padStart(5, "0")}`;

    const invoice = await prisma.invoice.create({
      data: {
        invoiceNumber,
        orderId,
        customerId: order.customerId,
        customerName: order.customerName,
        status: "Issued",
        subtotal: order.subtotal,
        vatAmount: order.vatAmount,
        total: order.total,
        dueDate: dueDate ? new Date(dueDate) : null,
        notes: notes || null,
      },
    });
    return res.status(201).json(formatResponse(201, "Invoice created", invoice));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const listDrafts = async (_req, res) => {
  try {
    const rows = await prisma.order.findMany({
      where: { isDraft: true },
      include: { items: true, customer: true },
      orderBy: { updatedAt: "desc" },
    });
    return res.status(200).json(formatResponse(200, "Sales drafts", rows));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const listReturns = async (_req, res) => {
  try {
    const rows = await prisma.salesReturn.findMany({
      include: {
        order: { select: { id: true, orderNumber: true } },
        customer: { select: { id: true, name: true, companyName: true } },
        items: true,
      },
      orderBy: { returnedAt: "desc" },
    });
    return res.status(200).json(formatResponse(200, "Sales returns", rows));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const createReturn = async (req, res) => {
  try {
    const { orderId, customerId, reason, items, restock } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json(formatResponse(400, "items required"));
    }

    const total = items.reduce((s, i) => s + parseFloat(i.unitPrice || 0) * parseInt(i.quantity, 10), 0);
    const count = await prisma.salesReturn.count();
    const returnNumber = `SR-${String(count + 1).padStart(5, "0")}`;

    const row = await prisma.$transaction(async (tx) => {
      const ret = await tx.salesReturn.create({
        data: {
          returnNumber,
          orderId: orderId || null,
          customerId: customerId || null,
          reason: reason || null,
          total,
          status: "Completed",
          userId: req.user?.id || null,
          items: {
            create: items.map((i) => ({
              inventoryId: i.inventoryId || null,
              productName: i.productName || "Item",
              quantity: parseInt(i.quantity, 10),
              unitPrice: parseFloat(i.unitPrice || 0),
              totalPrice: parseFloat(i.unitPrice || 0) * parseInt(i.quantity, 10),
            })),
          },
        },
        include: { items: true },
      });

      if (restock !== false) {
        for (const i of ret.items) {
          if (i.inventoryId) {
            await tx.inventory.update({
              where: { id: i.inventoryId },
              data: { quantity: { increment: i.quantity } },
            });
            await tx.stockMovement.create({
              data: {
                inventoryId: i.inventoryId,
                type: "IN",
                quantity: i.quantity,
                reference: returnNumber,
                notes: reason || "Sales return",
                userId: req.user?.id || null,
              },
            });
          }
        }
      }
      return ret;
    });

    return res.status(201).json(formatResponse(201, "Sales return created", row));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

module.exports = {
  listInvoices,
  createInvoiceFromOrder,
  listDrafts,
  listReturns,
  createReturn,
};
