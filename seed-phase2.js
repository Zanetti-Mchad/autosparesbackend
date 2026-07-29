/**
 * Phase 2 seed — production logs + deliveries for Mwima review
 */
const prisma = require("./src/config/prisma");

const seedPhase2 = async () => {
  console.log("Seeding Phase 2 (production + deliveries)...");

  const admin =
    (await prisma.user.findFirst({ where: { role: "admin", isActive: true } })) ||
    (await prisma.user.findFirst());

  const products = await prisma.inventory.findMany({
    where: { kind: "product", isActive: true },
    take: 6,
  });

  const customers = await prisma.customer.findMany({ where: { deletedAt: null }, take: 5 });

  // Production logs
  const existingProd = await prisma.productionLog.count();
  if (existingProd < 2 && products.length) {
    const today = new Date();
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const batches = [
      {
        batchNumber: `PRD-${today.toISOString().slice(2, 10).replace(/-/g, "")}-01`,
        productionDate: today,
        birdsReceived: 120,
        birdsSlaughtered: 115,
        liveWeightKg: 230,
        dressedWeightKg: 172.5,
        packsCompleted: 110,
        supervisorName: "Production Supervisor",
        notes: "Morning slaughter run — Grade-1 packs",
        outputs: products.slice(0, 4).map((p, i) => ({
          inventoryId: p.id,
          productName: p.name,
          cutType: p.cutType,
          quantity: 10 + i * 5,
          weightKg: (10 + i * 5) * (p.weight || 1),
          batchNumber: `PRD-${today.toISOString().slice(2, 10).replace(/-/g, "")}-01`,
          expiryDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
        })),
      },
      {
        batchNumber: `PRD-${yesterday.toISOString().slice(2, 10).replace(/-/g, "")}-01`,
        productionDate: yesterday,
        birdsReceived: 90,
        birdsSlaughtered: 88,
        liveWeightKg: 176,
        dressedWeightKg: 132,
        packsCompleted: 85,
        supervisorName: "Production Supervisor",
        notes: "Afternoon run",
        outputs: products.slice(0, 3).map((p, i) => ({
          inventoryId: p.id,
          productName: p.name,
          cutType: p.cutType,
          quantity: 8 + i * 3,
          weightKg: (8 + i * 3) * (p.weight || 1),
          batchNumber: `PRD-${yesterday.toISOString().slice(2, 10).replace(/-/g, "")}-01`,
          expiryDate: new Date(Date.now() + 9 * 24 * 60 * 60 * 1000),
        })),
      },
    ];

    for (const b of batches) {
      const exists = await prisma.productionLog.findUnique({ where: { batchNumber: b.batchNumber } });
      if (exists) continue;
      const waste = Math.max(0, b.liveWeightKg - b.dressedWeightKg);
      const yieldPercent = b.liveWeightKg > 0 ? Math.round((b.dressedWeightKg / b.liveWeightKg) * 10000) / 100 : 0;

      await prisma.$transaction(async (tx) => {
        await tx.productionLog.create({
          data: {
            batchNumber: b.batchNumber,
            productionDate: b.productionDate,
            status: "Completed",
            birdsReceived: b.birdsReceived,
            birdsSlaughtered: b.birdsSlaughtered,
            liveWeightKg: b.liveWeightKg,
            dressedWeightKg: b.dressedWeightKg,
            wasteKg: waste,
            yieldPercent,
            packsCompleted: b.packsCompleted,
            notes: b.notes,
            supervisorName: b.supervisorName,
            userId: admin?.id || null,
            outputs: { create: b.outputs },
          },
        });
        for (const out of b.outputs) {
          if (!out.inventoryId) continue;
          await tx.inventory.update({
            where: { id: out.inventoryId },
            data: {
              quantity: { increment: out.quantity },
              batchNumber: out.batchNumber,
              expiryDate: out.expiryDate,
            },
          });
        }
      });
    }
    console.log("Production batches seeded.");
  } else {
    console.log("Production logs already present.");
  }

  // Pipeline orders (WhatsApp / phone)
  const pipelineCount = await prisma.order.count({
    where: { source: { in: ["whatsapp", "phone"] } },
  });
  if (pipelineCount < 2 && products.length && customers.length) {
    const hotel = customers.find((c) => c.segment === "hotel") || customers[0];
    const market = customers.find((c) => c.segment === "supermarket") || customers[1] || customers[0];
    const fillet = products.find((p) => p.cutType === "Fillets") || products[0];
    const whole = products.find((p) => p.cutType === "Whole Chicken") || products[1] || products[0];

    const mkOrder = async (opts) => {
      const items = opts.items.map((x) => ({
        inventoryId: x.inv.id,
        productName: x.inv.name,
        size: x.inv.weightBand,
        quantity: x.qty,
        unitPrice: x.inv.price,
        totalPrice: x.qty * x.inv.price,
        costPrice: x.inv.costPrice,
      }));
      const subtotal = items.reduce((s, i) => s + i.totalPrice, 0);
      const orderNumber = opts.orderNumber;
      await prisma.order.create({
        data: {
          orderNumber,
          customerId: opts.customer.id,
          customerName: opts.customer.companyName || opts.customer.name,
          customerPhone: opts.customer.phone,
          shippingAddress: opts.customer.address || opts.customer.location || "Jinja",
          shippingCity: "Jinja",
          status: opts.status,
          paymentStatus: opts.paymentStatus || "Pending",
          source: opts.source,
          subtotal,
          total: subtotal,
          notes: opts.notes,
          items: { create: items },
        },
      });
    };

    await mkOrder({
      orderNumber: "ORD/26/07/801",
      customer: hotel,
      source: "whatsapp",
      status: "Preparing",
      notes: "WhatsApp order — deliver by 4pm",
      items: [
        { inv: whole, qty: 15 },
        { inv: fillet, qty: 8 },
      ],
    });
    await mkOrder({
      orderNumber: "ORD/26/07/802",
      customer: market,
      source: "phone",
      status: "Packed",
      notes: "Phone order — ready for van",
      items: [
        { inv: whole, qty: 25 },
        { inv: fillet, qty: 12 },
      ],
    });
    console.log("Pipeline orders seeded.");
  }

  // Deliveries
  const deliveryCount = await prisma.delivery.count();
  if (deliveryCount < 2) {
    const packed = await prisma.order.findFirst({
      where: { status: { in: ["Packed", "Preparing", "Out for delivery"] } },
      orderBy: { createdAt: "desc" },
    });
    const pending = await prisma.order.findFirst({
      where: { source: { in: ["whatsapp", "phone", "order"] }, status: { not: "Completed" } },
      orderBy: { createdAt: "desc" },
    });

    if (packed) {
      const exists = await prisma.delivery.findFirst({ where: { orderId: packed.id } });
      if (!exists) {
        await prisma.delivery.create({
          data: {
            deliveryNumber: "DEL/26/07/001",
            orderId: packed.id,
            customerName: packed.customerName,
            customerPhone: packed.customerPhone,
            deliveryAddress: packed.shippingAddress || "Jinja City",
            route: "Jinja Town Centre",
            driverName: "Musa Okello",
            driverPhone: "0705555666",
            status: packed.status === "Packed" ? "Assigned" : "OutForDelivery",
            transportCost: 25000,
            scheduledAt: new Date(),
            notes: "Call customer on arrival",
            userId: admin?.id || null,
          },
        });
      }
    }

    if (pending && pending.id !== packed?.id) {
      const exists = await prisma.delivery.findFirst({ where: { orderId: pending.id } });
      if (!exists) {
        await prisma.delivery.create({
          data: {
            deliveryNumber: "DEL/26/07/002",
            orderId: pending.id,
            customerName: pending.customerName,
            customerPhone: pending.customerPhone,
            deliveryAddress: pending.shippingAddress || "Gokhale Road, Jinja",
            route: "Gokhale Road",
            driverName: "Sarah Namukasa",
            driverPhone: "0707777888",
            status: "Pending",
            transportCost: 15000,
            scheduledAt: new Date(Date.now() + 3 * 60 * 60 * 1000),
            userId: admin?.id || null,
          },
        });
      }
    }
    console.log("Deliveries seeded.");
  } else {
    console.log("Deliveries already present.");
  }

  // Mark one product near expiry for alert testing
  const nearExpiry = await prisma.inventory.findFirst({
    where: { kind: "product", isActive: true },
  });
  if (nearExpiry) {
    await prisma.inventory.update({
      where: { id: nearExpiry.id },
      data: { expiryDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000) },
    });
  }

  console.log("Phase 2 seed completed.");
};

if (require.main === module) {
  seedPhase2()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}

module.exports = seedPhase2;
