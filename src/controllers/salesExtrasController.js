const { formatResponse, prisma } = require("./_helpers");

const invoiceInclude = {
  customer: { select: { id: true, name: true, companyName: true, email: true, phone: true } },
  order: { select: { id: true, orderNumber: true, status: true } },
  quote: { select: { id: true, quoteNumber: true, status: true } },
  items: true,
};

const nextInvoiceNumber = async (tx = prisma) => {
  const count = await tx.invoice.count();
  return `INV-${String(count + 1).padStart(5, "0")}`;
};

const listInvoices = async (_req, res) => {
  try {
    const rows = await prisma.invoice.findMany({
      include: invoiceInclude,
      orderBy: { issuedAt: "desc" },
    });
    return res.status(200).json(formatResponse(200, "Invoices", rows));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const getInvoice = async (req, res) => {
  try {
    const row = await prisma.invoice.findUnique({
      where: { id: req.params.id },
      include: invoiceInclude,
    });
    if (!row) return res.status(404).json(formatResponse(404, "Invoice not found"));
    return res.status(200).json(formatResponse(200, "Invoice", row));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const createInvoiceFromOrder = async (req, res) => {
  try {
    const { orderId, dueDate, notes } = req.body;
    if (!orderId) return res.status(400).json(formatResponse(400, "orderId required"));

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
    if (!order) return res.status(404).json(formatResponse(404, "Order not found"));

    const existing = await prisma.invoice.findUnique({
      where: { orderId },
      include: invoiceInclude,
    });
    if (existing) return res.status(200).json(formatResponse(200, "Invoice exists", existing));

    const invoice = await prisma.$transaction(async (tx) => {
      const invoiceNumber = await nextInvoiceNumber(tx);
      return tx.invoice.create({
        data: {
          invoiceNumber,
          orderId,
          customerId: order.customerId,
          customerName: order.customerName,
          customerEmail: order.customerEmail,
          customerPhone: order.customerPhone,
          customerAddress: order.shippingAddress,
          status: "Issued",
          includeVat: Boolean(order.includeVat),
          vatRate: Number(order.vatRate || 0),
          subtotal: order.subtotal,
          vatAmount: order.vatAmount,
          total: order.total,
          dueDate: dueDate ? new Date(dueDate) : null,
          notes: notes || null,
          items: {
            create: (order.items || []).map((i) => ({
              productName: i.productName || "Item",
              quantity: i.quantity,
              unitPrice: i.unitPrice,
              totalPrice: i.totalPrice,
            })),
          },
        },
        include: invoiceInclude,
      });
    });

    return res.status(201).json(formatResponse(201, "Invoice created", invoice));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const createInvoiceFromQuote = async (req, res) => {
  try {
    const { quoteId, dueDate, notes } = req.body;
    if (!quoteId) return res.status(400).json(formatResponse(400, "quoteId required"));

    const quote = await prisma.quote.findFirst({
      where: { id: quoteId, deletedAt: null },
      include: { items: true },
    });
    if (!quote) return res.status(404).json(formatResponse(404, "Quote not found"));

    const existing = await prisma.invoice.findUnique({
      where: { quoteId },
      include: invoiceInclude,
    });
    if (existing) return res.status(200).json(formatResponse(200, "Invoice exists", existing));

    const invoice = await prisma.$transaction(async (tx) => {
      const invoiceNumber = await nextInvoiceNumber(tx);
      const created = await tx.invoice.create({
        data: {
          invoiceNumber,
          quoteId: quote.id,
          customerId: quote.customerId,
          customerName: quote.customerName,
          customerEmail: quote.customerEmail,
          customerPhone: quote.customerPhone,
          customerCompany: quote.customerCompany,
          customerAddress: quote.customerAddress,
          status: "Issued",
          includeVat: Boolean(quote.includeVat),
          vatRate: Number(quote.vatRate || 0),
          subtotal: quote.subtotal,
          vatAmount: quote.vatAmount,
          total: quote.total,
          dueDate: dueDate ? new Date(dueDate) : null,
          notes: notes || quote.notes || null,
          items: {
            create: (quote.items || []).map((i) => ({
              productName: i.productName || "Item",
              quantity: i.quantity,
              unitPrice: i.unitPrice,
              totalPrice: i.totalPrice,
              description: i.description || (i.size ? `Size: ${i.size}` : null),
            })),
          },
        },
        include: invoiceInclude,
      });

      if (quote.status === "Draft" || quote.status === "Sent") {
        await tx.quote.update({
          where: { id: quote.id },
          data: { status: "Accepted" },
        });
      }

      return created;
    });

    return res.status(201).json(formatResponse(201, "Invoice created from quote", invoice));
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
        invoice: {
          select: {
            id: true,
            invoiceNumber: true,
            customerName: true,
            customerCompany: true,
            customerId: true,
          },
        },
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
    const { orderId, customerId, invoiceId, reason, items, restock } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json(formatResponse(400, "items required"));
    }

    let resolvedOrderId = orderId || null;
    let resolvedCustomerId = customerId || null;
    let resolvedInvoiceId = invoiceId || null;

    if (resolvedInvoiceId) {
      const invoice = await prisma.invoice.findUnique({
        where: { id: resolvedInvoiceId },
        select: { id: true, orderId: true, customerId: true },
      });
      if (!invoice) {
        return res.status(404).json(formatResponse(404, "Invoice not found"));
      }
      resolvedOrderId = resolvedOrderId || invoice.orderId || null;
      resolvedCustomerId = resolvedCustomerId || invoice.customerId || null;
    }

    const total = items.reduce((s, i) => s + parseFloat(i.unitPrice || 0) * parseInt(i.quantity, 10), 0);
    const count = await prisma.salesReturn.count();
    const returnNumber = `SR-${String(count + 1).padStart(5, "0")}`;

    const row = await prisma.$transaction(async (tx) => {
      const ret = await tx.salesReturn.create({
        data: {
          returnNumber,
          orderId: resolvedOrderId,
          invoiceId: resolvedInvoiceId,
          customerId: resolvedCustomerId,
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
        include: {
          items: true,
          invoice: {
            select: {
              id: true,
              invoiceNumber: true,
              customerName: true,
              customerCompany: true,
            },
          },
          customer: { select: { id: true, name: true, companyName: true } },
          order: { select: { id: true, orderNumber: true } },
        },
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
  getInvoice,
  createInvoiceFromOrder,
  createInvoiceFromQuote,
  listDrafts,
  listReturns,
  createReturn,
};
