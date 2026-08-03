const { formatResponse, prisma } = require("./_helpers");

const listDeposits = async (_req, res) => {
  try {
    const rows = await prisma.customerDeposit.findMany({
      include: {
        customer: { select: { id: true, name: true, companyName: true, phone: true } },
        paymentMethod: true,
      },
      orderBy: { depositDate: "desc" },
    });
    return res.status(200).json(formatResponse(200, "Customer deposits", rows));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const createDeposit = async (req, res) => {
  try {
    const { customerId, amount, paymentMethodId, method, reference, notes, depositDate } = req.body;
    const parsed = parseFloat(amount);
    if (!customerId || !parsed || parsed <= 0) {
      return res.status(400).json(formatResponse(400, "customerId and valid amount required"));
    }

    const row = await prisma.$transaction(async (tx) => {
      const deposit = await tx.customerDeposit.create({
        data: {
          customerId,
          amount: parsed,
          paymentMethodId: paymentMethodId || null,
          method: method || null,
          reference: reference || null,
          notes: notes || null,
          userId: req.user?.id || null,
          depositDate: depositDate ? new Date(depositDate) : new Date(),
        },
        include: { customer: true },
      });
      await tx.customer.update({
        where: { id: customerId },
        data: { outstandingBalance: { decrement: parsed } },
      });
      return deposit;
    });

    return res.status(201).json(formatResponse(201, "Deposit recorded", row));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const listRefunds = async (_req, res) => {
  try {
    const rows = await prisma.customerRefund.findMany({
      include: {
        customer: { select: { id: true, name: true, companyName: true } },
        paymentMethod: true,
      },
      orderBy: { refundDate: "desc" },
    });
    return res.status(200).json(formatResponse(200, "Customer refunds", rows));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const createRefund = async (req, res) => {
  try {
    const { customerId, orderId, amount, paymentMethodId, method, reason, refundDate } = req.body;
    const parsed = parseFloat(amount);
    if (!customerId || !parsed || parsed <= 0) {
      return res.status(400).json(formatResponse(400, "customerId and valid amount required"));
    }

    const row = await prisma.customerRefund.create({
      data: {
        customerId,
        orderId: orderId || null,
        amount: parsed,
        paymentMethodId: paymentMethodId || null,
        method: method || null,
        reason: reason || null,
        userId: req.user?.id || null,
        refundDate: refundDate ? new Date(refundDate) : new Date(),
      },
      include: { customer: true },
    });
    return res.status(201).json(formatResponse(201, "Refund recorded", row));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const listMessages = async (_req, res) => {
  try {
    const rows = await prisma.customerMessage.findMany({
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            companyName: true,
            phone: true,
            email: true,
            workEmail: true,
          },
        },
        user: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return res.status(200).json(formatResponse(200, "Messages", rows));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const createMessage = async (req, res) => {
  try {
    const { customerId, subject, body, channel, status } = req.body;
    if (!subject?.trim() || !body?.trim()) {
      return res.status(400).json(formatResponse(400, "subject and body required"));
    }
    const row = await prisma.customerMessage.create({
      data: {
        customerId: customerId || null,
        subject: subject.trim(),
        body: body.trim(),
        channel: channel || "internal",
        status: status || "Sent",
        userId: req.user?.id || null,
      },
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            companyName: true,
            phone: true,
            email: true,
            workEmail: true,
          },
        },
      },
    });
    return res.status(201).json(formatResponse(201, "Message saved", row));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

module.exports = {
  listDeposits,
  createDeposit,
  listRefunds,
  createRefund,
  listMessages,
  createMessage,
};
