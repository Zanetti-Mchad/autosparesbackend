const prisma = require("../config/prisma");

const formatResponse = (statusCode, message, data = null) => ({
  status: { returnCode: statusCode, returnMessage: message },
  ...(data && { data }),
});

const generateDeliveryNumber = async () => {
  const now = new Date();
  const y = now.getFullYear().toString().slice(-2);
  const m = (now.getMonth() + 1).toString().padStart(2, "0");
  const prefix = `DEL/${y}/${m}/`;
  const last = await prisma.delivery.findFirst({
    where: { deliveryNumber: { startsWith: prefix } },
    orderBy: { deliveryNumber: "desc" },
  });
  let next = 1;
  if (last) next = parseInt(last.deliveryNumber.split("/").pop(), 10) + 1;
  return `${prefix}${next.toString().padStart(3, "0")}`;
};

const listDeliveries = async (req, res) => {
  try {
    const { status, route } = req.query;
    const where = {
      ...(status ? { status } : {}),
      ...(route ? { route: { contains: route, mode: "insensitive" } } : {}),
    };

    const deliveries = await prisma.delivery.findMany({
      where,
      include: {
        order: {
          select: {
            id: true,
            orderNumber: true,
            status: true,
            total: true,
            subtotal: true,
            customerName: true,
            customerPhone: true,
            notes: true,
            items: {
              select: {
                productName: true,
                quantity: true,
                unitPrice: true,
                totalPrice: true,
                size: true,
              },
            },
          },
        },
        user: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return res.status(200).json(formatResponse(200, "Deliveries retrieved", deliveries));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const getDelivery = async (req, res) => {
  try {
    const delivery = await prisma.delivery.findUnique({
      where: { id: req.params.id },
      include: {
        order: { include: { items: true, customer: true } },
        user: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    if (!delivery) return res.status(404).json(formatResponse(404, "Delivery not found"));
    return res.status(200).json(formatResponse(200, "Delivery retrieved", delivery));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const createDelivery = async (req, res) => {
  try {
    const {
      orderId,
      customerName,
      customerPhone,
      deliveryAddress,
      route,
      driverName,
      driverPhone,
      transportCost = 0,
      notes,
      scheduledAt,
      status = "Pending",
    } = req.body;

    let order = null;
    if (orderId) {
      order = await prisma.order.findUnique({ where: { id: orderId } });
      if (!order) return res.status(404).json(formatResponse(404, "Order not found"));
    }

    const deliveryNumber = await generateDeliveryNumber();
    const delivery = await prisma.$transaction(async (tx) => {
      const row = await tx.delivery.create({
        data: {
          deliveryNumber,
          orderId: orderId || null,
          customerName: customerName || order?.customerName || null,
          customerPhone: customerPhone || order?.customerPhone || null,
          deliveryAddress:
            deliveryAddress ||
            [order?.shippingAddress, order?.shippingCity, order?.shippingDistrict]
              .filter(Boolean)
              .join(", ") ||
            null,
          route: route || null,
          driverName: driverName || null,
          driverPhone: driverPhone || null,
          transportCost: parseFloat(transportCost) || 0,
          notes: notes || null,
          scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
          status,
          userId: req.user?.id || null,
        },
        include: { order: true },
      });

      if (orderId && (status === "Assigned" || status === "OutForDelivery")) {
        await tx.order.update({
          where: { id: orderId },
          data: { status: status === "OutForDelivery" ? "Out for delivery" : "Packed" },
        });
      }

      return row;
    });

    return res.status(201).json(formatResponse(201, "Delivery created", delivery));
  } catch (error) {
    console.error("createDelivery:", error);
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const updateDelivery = async (req, res) => {
  try {
    const existing = await prisma.delivery.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json(formatResponse(404, "Delivery not found"));

    const {
      status,
      driverName,
      driverPhone,
      route,
      transportCost,
      customerSignature,
      notes,
      scheduledAt,
      deliveryAddress,
      customerName,
      customerPhone,
      force = false,
    } = req.body;

    // Once Delivered/Cancelled, keep record stable unless force=true
    if (
      (existing.status === "Delivered" || existing.status === "Cancelled") &&
      status &&
      status !== existing.status &&
      !force
    ) {
      return res.status(400).json(
        formatResponse(
          400,
          `Delivery is already ${existing.status} and locked in the database. Pass force=true only if you must reopen it.`
        )
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const data = {
        ...(status !== undefined ? { status } : {}),
        ...(driverName !== undefined ? { driverName } : {}),
        ...(driverPhone !== undefined ? { driverPhone } : {}),
        ...(route !== undefined ? { route } : {}),
        ...(transportCost !== undefined ? { transportCost: parseFloat(transportCost) || 0 } : {}),
        ...(customerSignature !== undefined ? { customerSignature } : {}),
        ...(notes !== undefined ? { notes } : {}),
        ...(deliveryAddress !== undefined ? { deliveryAddress } : {}),
        ...(customerName !== undefined ? { customerName } : {}),
        ...(customerPhone !== undefined ? { customerPhone } : {}),
        ...(scheduledAt !== undefined ? { scheduledAt: scheduledAt ? new Date(scheduledAt) : null } : {}),
      };

      if (status === "Delivered") {
        data.deliveredAt = new Date();
      }

      const delivery = await tx.delivery.update({
        where: { id: existing.id },
        data,
        include: { order: true },
      });

      if (existing.orderId && status) {
        const orderStatusMap = {
          Assigned: "Packed",
          OutForDelivery: "Out for delivery",
          Delivered: "Delivered",
          Failed: "Packed",
          Cancelled: "Cancelled",
        };
        if (orderStatusMap[status]) {
          await tx.order.update({
            where: { id: existing.orderId },
            data: { status: orderStatusMap[status] },
          });
        }
      }

      return delivery;
    });

    return res.status(200).json(formatResponse(200, "Delivery updated", updated));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const getDeliveryRoutes = async (_req, res) => {
  try {
    const rows = await prisma.delivery.findMany({
      where: { route: { not: null } },
      select: { route: true },
      distinct: ["route"],
    });
    const routes = rows.map((r) => r.route).filter(Boolean);
    const defaults = [
      "Jinja Town Centre",
      "Gokhale Road",
      "Kakira",
      "Njeru",
      "Bugembe",
      "Source of the Nile",
    ];
    const merged = [...new Set([...defaults, ...routes])];
    return res.status(200).json(formatResponse(200, "Routes", merged));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

module.exports = {
  listDeliveries,
  getDelivery,
  createDelivery,
  updateDelivery,
  getDeliveryRoutes,
};
