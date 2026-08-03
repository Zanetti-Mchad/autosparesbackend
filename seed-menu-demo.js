/**
 * Seed demo data for every menu area (POS IA extensions + core).
 * Safe-ish to re-run: skips creating duplicates when counts already look populated.
 *
 * Usage: node seed-menu-demo.js
 */
require("dotenv").config();
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const stamp = () => Date.now().toString().slice(-6);

async function ensureMin(model, min, createFn) {
  const count = await prisma[model].count();
  if (count >= min) {
    console.log(`  skip ${model} (already ${count})`);
    return { skipped: true, count };
  }
  const created = await createFn(count);
  console.log(`  + ${model}: created ${created} (was ${count})`);
  return { skipped: false, created };
}

async function main() {
  console.log("Seeding menu demo data...\n");

  const admin =
    (await prisma.user.findFirst({ where: { email: "demo@gmail.com" } })) ||
    (await prisma.user.findFirst({ where: { role: "admin", isActive: true } })) ||
    (await prisma.user.findFirst());

  if (!admin) throw new Error("No admin/user found — login user required before seeding");

  let products = await prisma.inventory.findMany({
    where: { deletedAt: null, isActive: true },
    take: 10,
  });
  let customers = await prisma.customer.findMany({ where: { deletedAt: null }, take: 10 });
  let suppliers = await prisma.supplier.findMany({ where: { deletedAt: null }, take: 5 });
  let orders = await prisma.order.findMany({
    where: { isDraft: false },
    include: { items: true, payments: true },
    take: 10,
    orderBy: { createdAt: "desc" },
  });

  // --- Permissions & Roles ---
  console.log("User Management");
  const permNames = [
    "view_roles",
    "manage_roles",
    "view_permissions",
    "manage_permissions",
    "manage_users",
    "view_reports",
    "manage_stock",
    "manage_cash",
    "manage_sales",
  ];
  for (const name of permNames) {
    await prisma.permission.upsert({
      where: { name },
      update: {},
      create: { name, description: `Permission: ${name}` },
    });
  }
  console.log(`  permissions upserted (${permNames.length})`);

  await prisma.role.upsert({
    where: { name: "admin" },
    update: { permissions: ["*"], description: "Full access" },
    create: { name: "admin", description: "Full access", permissions: ["*"] },
  });
  await prisma.role.upsert({
    where: { name: "manager" },
    update: {
      permissions: ["view_reports", "manage_stock", "manage_cash", "manage_sales", "view_roles"],
      description: "Store manager",
    },
    create: {
      name: "manager",
      description: "Store manager",
      permissions: ["view_reports", "manage_stock", "manage_cash", "manage_sales", "view_roles"],
    },
  });
  await prisma.role.upsert({
    where: { name: "cashier" },
    update: { permissions: ["manage_sales", "manage_cash"], description: "POS cashier" },
    create: {
      name: "cashier",
      description: "POS cashier",
      permissions: ["manage_sales", "manage_cash"],
    },
  });
  console.log("  roles upserted (admin, manager, cashier)");

  // --- Catalog: stores, brands, units, payment methods, tax, expense categories ---
  console.log("\nCatalog / Stock / Payments masters");
  const storeA = await prisma.store.upsert({
    where: { code: "GABULA" },
    update: { name: "Gabula Road", isActive: true, isDefault: true },
    create: {
      name: "Gabula Road",
      code: "GABULA",
      address: "Gabula Road, Jinja",
      phone: "0700000001",
      isActive: true,
      isDefault: true,
    },
  });
  const storeB = await prisma.store.upsert({
    where: { code: "MAIN" },
    update: { name: "Main Store", isActive: true },
    create: {
      name: "Main Store",
      code: "MAIN",
      address: "Main Branch",
      phone: "0700000002",
      isActive: true,
    },
  });
  console.log("  stores:", storeA.name, "+", storeB.name);

  for (const name of ["Mwima", "FreshPack", "Generic"]) {
    await prisma.brand.upsert({
      where: { name },
      update: { isActive: true },
      create: { name, isActive: true },
    });
  }
  for (const u of [
    { name: "Piece", abbreviation: "pcs" },
    { name: "Kilogram", abbreviation: "kg" },
    { name: "Pack", abbreviation: "pack" },
    { name: "Carton", abbreviation: "ctn" },
  ]) {
    await prisma.productUnit.upsert({
      where: { name: u.name },
      update: { abbreviation: u.abbreviation, isActive: true },
      create: { ...u, isActive: true },
    });
  }

  const methods = [
    { name: "Cash", type: "cash" },
    { name: "Mobile Money", type: "mobile" },
    { name: "Bank Transfer", type: "bank" },
    { name: "Card", type: "card" },
  ];
  const paymentMethods = [];
  for (const m of methods) {
    paymentMethods.push(
      await prisma.paymentMethod.upsert({
        where: { name: m.name },
        update: { type: m.type, isActive: true },
        create: { ...m, isActive: true },
      })
    );
  }
  console.log("  brands, units, payment methods ready");

  await prisma.taxRate.upsert({
    where: { name: "VAT 18%" },
    update: { rate: 0.18, isActive: true },
    create: { name: "VAT 18%", rate: 0.18, isActive: true },
  });
  await prisma.taxRate.upsert({
    where: { name: "Zero Rated" },
    update: { rate: 0, isActive: true },
    create: { name: "Zero Rated", rate: 0, isActive: true },
  });

  for (const name of ["Fuel", "Salaries", "Packaging", "Transport", "Rent", "Repairs", "Marketing"]) {
    await prisma.expenseCategory.upsert({
      where: { name },
      update: { isActive: true },
      create: { name, isActive: true },
    });
  }
  console.log("  tax rates + expense categories ready");

  // Link brands to some products
  const brand = await prisma.brand.findFirst({ where: { name: "Mwima" } });
  if (brand && products.length) {
    for (const p of products.slice(0, 5)) {
      await prisma.inventory.update({ where: { id: p.id }, data: { brandId: brand.id } });
    }
  }

  // Price changes
  await ensureMin("priceChange", 3, async () => {
    let n = 0;
    for (const p of products.slice(0, 3)) {
      const oldPrice = p.price;
      const newPrice = Math.round(oldPrice * 1.05);
      await prisma.priceChange.create({
        data: {
          inventoryId: p.id,
          oldPrice,
          newPrice,
          reason: "Demo price adjustment",
          userId: admin.id,
        },
      });
      await prisma.inventory.update({ where: { id: p.id }, data: { price: newPrice } });
      n++;
    }
    return n;
  });

  // --- Services ---
  console.log("\nServices");
  const svcCats = ["Workshop", "Delivery", "Installation"];
  const svcCatRows = [];
  for (const name of svcCats) {
    svcCatRows.push(
      await prisma.serviceCategory.upsert({
        where: { name },
        update: { isActive: true },
        create: { name, isActive: true },
      })
    );
  }
  const serviceDefs = [
    { name: "Oil Change", price: 45000, categoryId: svcCatRows[0].id, description: "Engine oil & filter" },
    { name: "Brake Pad Fitting", price: 80000, categoryId: svcCatRows[0].id, description: "Labor only" },
    { name: "Same-day Delivery", price: 15000, categoryId: svcCatRows[1].id, description: "Within Jinja" },
    { name: "Part Installation", price: 30000, categoryId: svcCatRows[2].id, description: "Standard install" },
    { name: "Wheel Alignment", price: 60000, categoryId: svcCatRows[0].id, description: "Front/rear" },
  ];
  for (const s of serviceDefs) {
    const existing = await prisma.service.findFirst({ where: { name: s.name } });
    if (!existing) await prisma.service.create({ data: { ...s, isActive: true } });
  }
  console.log("  service categories + services ready");

  // Ensure customers exist
  if (customers.length < 3) {
    console.log("\nCustomers (creating demo)");
    const demos = [
      { customerType: "client", name: "John Walk-in", phone: "0701111001", segment: "walk_in", outstandingBalance: 50000 },
      { customerType: "company", companyName: "Jinja Hotel Ltd", contactPerson: "Sarah", phone: "0701111002", segment: "hotel", outstandingBalance: 120000 },
      { customerType: "client", name: "Peter Retail", phone: "0701111003", segment: "retail_shop", outstandingBalance: 25000 },
    ];
    for (const c of demos) {
      await prisma.customer.create({ data: c });
    }
    customers = await prisma.customer.findMany({ where: { deletedAt: null }, take: 10 });
  }

  // Ensure suppliers
  if (suppliers.length < 1) {
    await prisma.supplier.create({
      data: {
        name: "Demo Feed Supplies",
        contactPerson: "Vendor",
        phone: "0702222001",
        productsSupplied: "Feed, packaging",
      },
    });
    suppliers = await prisma.supplier.findMany({ take: 5 });
  }

  // Refresh products if empty — can't seed stock without products
  if (!products.length) {
    console.log("\nWARNING: no inventory products found. Run seed:mwima first for products.");
  } else {
    products = await prisma.inventory.findMany({
      where: { deletedAt: null, isActive: true },
      take: 10,
    });
  }

  // --- Cash / Payment Options ---
  console.log("\nPayment Options");
  const cashMethod = paymentMethods.find((m) => m.type === "cash") || paymentMethods[0];
  const mmMethod = paymentMethods.find((m) => m.type === "mobile") || paymentMethods[1];

  await ensureMin("cashTransaction", 6, async (have) => {
    const rows = [
      { type: "IN", amount: 150000, paymentMethodId: cashMethod.id, storeId: storeA.id, notes: "Opening float", counterparty: "Till" },
      { type: "IN", amount: 85000, paymentMethodId: mmMethod.id, storeId: storeA.id, notes: "Customer payment", counterparty: customers[0]?.name || "Customer" },
      { type: "OUT", amount: 40000, paymentMethodId: cashMethod.id, storeId: storeA.id, notes: "Petty cash", counterparty: "Office" },
      { type: "OUT", amount: 25000, paymentMethodId: cashMethod.id, storeId: storeA.id, notes: "Transport", counterparty: "Boda" },
      { type: "IN", amount: 200000, paymentMethodId: cashMethod.id, storeId: storeB.id, notes: "Branch float", counterparty: "Till" },
      { type: "OUT", amount: 60000, paymentMethodId: mmMethod.id, storeId: storeA.id, notes: "Supplier advance", counterparty: suppliers[0]?.name || "Supplier" },
    ];
    let n = 0;
    for (const r of rows.slice(0, Math.max(0, 6 - have))) {
      await prisma.cashTransaction.create({
        data: { ...r, userId: admin.id, txnDate: new Date(Date.now() - n * 3600_000) },
      });
      n++;
    }
    return n;
  });

  await ensureMin("moneyTransfer", 2, async () => {
    await prisma.moneyTransfer.create({
      data: {
        fromMethodId: cashMethod.id,
        toMethodId: mmMethod.id,
        fromStoreId: storeA.id,
        toStoreId: storeA.id,
        amount: 50000,
        notes: "Cash to MoMo float",
        status: "Completed",
        userId: admin.id,
      },
    });
    await prisma.moneyTransfer.create({
      data: {
        fromMethodId: mmMethod.id,
        toMethodId: cashMethod.id,
        fromStoreId: storeA.id,
        toStoreId: storeB.id,
        amount: 30000,
        notes: "Branch cash move",
        status: "Completed",
        userId: admin.id,
      },
    });
    return 2;
  });

  // --- Stock ops ---
  console.log("\nStock");
  if (products.length) {
    await ensureMin("stockMovement", 5, async (have) => {
      let n = 0;
      const types = ["RESTOCK", "SALE", "ADJUST", "IN", "OUT"];
      for (let i = 0; i < Math.max(0, 5 - have); i++) {
        const p = products[i % products.length];
        await prisma.stockMovement.create({
          data: {
            inventoryId: p.id,
            storeId: storeA.id,
            type: types[i % types.length],
            quantity: i % 2 === 0 ? 5 + i : -(2 + i),
            notes: "Demo stock movement",
            userId: admin.id,
            reference: `MV-${stamp()}-${i}`,
          },
        });
        n++;
      }
      return n;
    });

    await ensureMin("spoiltStock", 2, async () => {
      const p0 = products[0];
      const p1 = products[1] || products[0];
      // Don't decrement inventory again if already seeded; just create records if low
      await prisma.spoiltStock.create({
        data: {
          inventoryId: p0.id,
          storeId: storeA.id,
          quantity: 1,
          reason: "Demo: packaging damage",
          userId: admin.id,
        },
      });
      await prisma.spoiltStock.create({
        data: {
          inventoryId: p1.id,
          storeId: storeA.id,
          quantity: 2,
          reason: "Demo: expired sample",
          userId: admin.id,
        },
      });
      return 2;
    });

    await ensureMin("stockTransfer", 1, async () => {
      const p = products[0];
      const count = await prisma.stockTransfer.count();
      await prisma.stockTransfer.create({
        data: {
          transferNumber: `ST-DEMO-${String(count + 1).padStart(4, "0")}`,
          fromStoreId: storeA.id,
          toStoreId: storeB.id,
          status: "Completed",
          notes: "Demo inter-store transfer",
          userId: admin.id,
          transferredAt: new Date(),
          items: {
            create: [{ inventoryId: p.id, quantity: 3 }],
          },
        },
      });
      await prisma.stockMovement.createMany({
        data: [
          {
            inventoryId: p.id,
            storeId: storeA.id,
            type: "TRANSFER",
            quantity: -3,
            reference: "ST-DEMO",
            userId: admin.id,
            notes: "Transfer out",
          },
          {
            inventoryId: p.id,
            storeId: storeB.id,
            type: "TRANSFER",
            quantity: 3,
            reference: "ST-DEMO",
            userId: admin.id,
            notes: "Transfer in",
          },
        ],
      });
      return 1;
    });

    await ensureMin("stockReconciliation", 1, async () => {
      const items = products.slice(0, 3).map((p) => ({
        inventoryId: p.id,
        systemQty: p.quantity,
        countedQty: p.quantity,
        variance: 0,
      }));
      await prisma.stockReconciliation.create({
        data: {
          storeId: storeA.id,
          status: "Completed",
          notes: "Demo stock take",
          userId: admin.id,
          reconciledAt: new Date(),
          items: { create: items },
        },
      });
      return 1;
    });
  }

  // --- Expenses ---
  console.log("\nExpenses");
  await ensureMin("expense", 5, async (have) => {
    const rows = [
      { category: "Fuel", amount: 80000, description: "Delivery van fuel" },
      { category: "Packaging", amount: 45000, description: "Trays & labels" },
      { category: "Transport", amount: 30000, description: "Supplier pickup" },
      { category: "Rent", amount: 500000, description: "Shop rent" },
      { category: "Repairs", amount: 75000, description: "Cold room maintenance" },
    ];
    let n = 0;
    for (const r of rows.slice(0, Math.max(0, 5 - have))) {
      await prisma.expense.create({
        data: {
          ...r,
          paymentMethod: "Cash",
          userId: admin.id,
          expenseDate: new Date(Date.now() - n * 86400_000),
        },
      });
      n++;
    }
    return n;
  });

  // --- CRM extras ---
  console.log("\nCustomers extras");
  if (customers.length) {
    await ensureMin("customerDeposit", 3, async (have) => {
      let n = 0;
      for (let i = 0; i < Math.max(0, 3 - have); i++) {
        const c = customers[i % customers.length];
        await prisma.customerDeposit.create({
          data: {
            customerId: c.id,
            amount: 25000 * (i + 1),
            paymentMethodId: cashMethod.id,
            method: "Cash",
            notes: "Demo deposit",
            userId: admin.id,
          },
        });
        n++;
      }
      return n;
    });

    await ensureMin("customerRefund", 2, async () => {
      await prisma.customerRefund.create({
        data: {
          customerId: customers[0].id,
          amount: 10000,
          method: "Cash",
          reason: "Demo overpayment refund",
          userId: admin.id,
          paymentMethodId: cashMethod.id,
        },
      });
      await prisma.customerRefund.create({
        data: {
          customerId: customers[1]?.id || customers[0].id,
          amount: 15000,
          method: "Mobile Money",
          reason: "Demo return credit",
          userId: admin.id,
          paymentMethodId: mmMethod.id,
        },
      });
      return 2;
    });

    await ensureMin("customerMessage", 3, async () => {
      await prisma.customerMessage.createMany({
        data: [
          {
            customerId: customers[0].id,
            subject: "Order ready",
            body: "Your order is packed and ready for pickup.",
            channel: "sms",
            status: "Sent",
            userId: admin.id,
          },
          {
            customerId: customers[1]?.id || customers[0].id,
            subject: "Payment reminder",
            body: "Friendly reminder of outstanding balance.",
            channel: "internal",
            status: "Sent",
            userId: admin.id,
          },
          {
            customerId: customers[0].id,
            subject: "Promo",
            body: "This week: 5% off fillets.",
            channel: "email",
            status: "Draft",
            userId: admin.id,
          },
        ],
      });
      return 3;
    });
  }

  // --- Sales: drafts, invoices, returns ---
  console.log("\nSales extras");
  if (products.length) {
    await ensureMin("order", 1, async () => 0); // just check — we may create drafts below

    // Sales drafts (orders with isDraft=true)
    const draftCount = await prisma.order.count({ where: { isDraft: true } });
    if (draftCount < 2) {
      const p = products[0];
      for (let i = 0; i < 2 - draftCount; i++) {
        const qty = 2 + i;
        const unitPrice = p.price;
        const total = qty * unitPrice;
        const oc = await prisma.order.count();
        await prisma.order.create({
          data: {
            orderNumber: `DRF-${stamp()}-${i}`,
            customerId: customers[0]?.id || null,
            customerName: customers[0]?.name || customers[0]?.companyName || "Draft Customer",
            status: "Pending",
            paymentStatus: "Pending",
            source: "pos",
            isDraft: true,
            subtotal: total,
            total,
            notes: "Demo sales draft",
            items: {
              create: [
                {
                  inventoryId: p.id,
                  productName: p.name,
                  quantity: qty,
                  unitPrice,
                  totalPrice: total,
                  costPrice: p.costPrice || 0,
                },
              ],
            },
          },
        });
      }
      console.log("  + sales drafts created");
    } else {
      console.log(`  skip drafts (already ${draftCount})`);
    }

    // Ensure at least one non-draft order for invoice/return linking
    orders = await prisma.order.findMany({
      where: { isDraft: false },
      include: { items: true },
      take: 5,
      orderBy: { createdAt: "desc" },
    });

    if (!orders.length && products.length) {
      const p = products[0];
      const qty = 3;
      const total = qty * p.price;
      const order = await prisma.order.create({
        data: {
          orderNumber: `ORD-DEMO-${stamp()}`,
          customerId: customers[0]?.id || null,
          customerName: customers[0]?.name || customers[0]?.companyName || "Walk-in",
          status: "Completed",
          paymentStatus: "Partial",
          source: "pos",
          isDraft: false,
          includeVat: true,
          vatRate: 0.18,
          subtotal: total,
          vatAmount: Math.round(total * 0.18),
          total: Math.round(total * 1.18),
          items: {
            create: [
              {
                inventoryId: p.id,
                productName: p.name,
                quantity: qty,
                unitPrice: p.price,
                totalPrice: total,
                costPrice: p.costPrice || 0,
              },
            ],
          },
          payments: {
            create: [
              {
                amount: Math.round(total * 0.5),
                method: "Cash",
                notes: "Partial demo payment",
              },
            ],
          },
        },
        include: { items: true },
      });
      orders = [order];
      console.log("  + demo order created for invoices/returns");
    }

    await ensureMin("invoice", 2, async (have) => {
      let n = 0;
      for (const o of orders.slice(0, Math.max(0, 2 - have))) {
        const existing = await prisma.invoice.findUnique({ where: { orderId: o.id } }).catch(() => null);
        if (existing) continue;
        const ic = await prisma.invoice.count();
        await prisma.invoice.create({
          data: {
            invoiceNumber: `INV-DEMO-${String(ic + 1).padStart(4, "0")}`,
            orderId: o.id,
            customerId: o.customerId,
            customerName: o.customerName,
            status: "Issued",
            subtotal: o.subtotal,
            vatAmount: o.vatAmount,
            total: o.total,
            notes: "Demo invoice",
          },
        });
        n++;
      }
      // If still short, create invoice without unique order if needed
      if (n === 0 && have < 2) {
        const ic = await prisma.invoice.count();
        await prisma.invoice.create({
          data: {
            invoiceNumber: `INV-DEMO-${String(ic + 1).padStart(4, "0")}`,
            customerId: customers[0]?.id || null,
            customerName: customers[0]?.name || "Walk-in",
            status: "Issued",
            subtotal: 50000,
            vatAmount: 9000,
            total: 59000,
            notes: "Standalone demo invoice",
          },
        });
        n = 1;
      }
      return n;
    });

    await ensureMin("salesReturn", 2, async () => {
      const p = products[0];
      for (let i = 0; i < 2; i++) {
        const rc = await prisma.salesReturn.count();
        await prisma.salesReturn.create({
          data: {
            returnNumber: `SR-DEMO-${String(rc + 1).padStart(4, "0")}`,
            orderId: orders[0]?.id || null,
            customerId: customers[0]?.id || null,
            status: "Completed",
            total: p.price,
            reason: i === 0 ? "Damaged on delivery" : "Wrong item",
            userId: admin.id,
            items: {
              create: [
                {
                  inventoryId: p.id,
                  productName: p.name,
                  quantity: 1,
                  unitPrice: p.price,
                  totalPrice: p.price,
                },
              ],
            },
          },
        });
      }
      return 2;
    });
  }

  // --- Purchases if empty ---
  console.log("\nPurchases");
  if (suppliers.length && products.length) {
    await ensureMin("purchase", 2, async (have) => {
      let n = 0;
      for (let i = 0; i < Math.max(0, 2 - have); i++) {
        const p = products[i % products.length];
        const qty = 10;
        const unitCost = p.costPrice || 5000;
        const total = qty * unitCost;
        const pc = await prisma.purchase.count();
        await prisma.purchase.create({
          data: {
            purchaseNumber: `PO-DEMO-${String(pc + 1).padStart(4, "0")}`,
            supplierId: suppliers[0].id,
            status: "Received",
            paymentStatus: i === 0 ? "Paid" : "Partial",
            subtotal: total,
            total,
            amountPaid: i === 0 ? total : total / 2,
            dueBalance: i === 0 ? 0 : total / 2,
            userId: admin.id,
            notes: "Demo purchase",
            items: {
              create: [
                {
                  inventoryId: p.id,
                  itemName: p.name,
                  quantity: qty,
                  unitCost,
                  totalCost: total,
                },
              ],
            },
          },
        });
        n++;
      }
      return n;
    });
  }

  // Final counts
  console.log("\n=== Final counts ===");
  const finalModels = [
    "permission", "role", "store", "brand", "productUnit", "paymentMethod",
    "taxRate", "expenseCategory", "serviceCategory", "service", "priceChange",
    "cashTransaction", "moneyTransfer", "stockMovement", "spoiltStock",
    "stockTransfer", "stockReconciliation", "expense", "customerDeposit",
    "customerRefund", "customerMessage", "invoice", "salesReturn", "purchase",
    "customer", "inventory", "order",
  ];
  for (const m of finalModels) {
    const c = await prisma[m].count();
    console.log(`  ${m}: ${c}`);
  }

  console.log("\nDone. Login as demo@gmail.com / demo and walk the menus.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
