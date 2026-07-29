/**
 * Seed Mwima Eliken Poultry Farm demo data for Phase 1 review.
 * Safe to re-run: upserts by unique keys where possible.
 */
const bcrypt = require("bcrypt");
const prisma = require("./src/config/prisma");

const CUTS = [
  { name: "Whole Dressed Chicken", cutType: "Whole Chicken", sku: "MW-WHL-01", barcode: "6001001001001", weightBand: "1.1-1.3kg", weight: 1.2, price: 28000, costPrice: 20000, qty: 80 },
  { name: "Chicken Fillet", cutType: "Fillets", sku: "MW-FIL-01", barcode: "6001001001002", weightBand: "0.5kg", weight: 0.5, price: 18000, costPrice: 12000, qty: 60 },
  { name: "Chicken Drumsticks", cutType: "Drumsticks", sku: "MW-DRM-01", barcode: "6001001001003", weightBand: "1kg pack", weight: 1, price: 15000, costPrice: 10000, qty: 45 },
  { name: "Chicken Wings", cutType: "Wings", sku: "MW-WNG-01", barcode: "6001001001004", weightBand: "1kg pack", weight: 1, price: 14000, costPrice: 9000, qty: 40 },
  { name: "Chicken Thighs", cutType: "Thighs", sku: "MW-THI-01", barcode: "6001001001005", weightBand: "1kg pack", weight: 1, price: 16000, costPrice: 11000, qty: 50 },
  { name: "Chicken Breast", cutType: "Breast", sku: "MW-BRT-01", barcode: "6001001001006", weightBand: "1kg pack", weight: 1, price: 20000, costPrice: 14000, qty: 35 },
  { name: "Gizzards", cutType: "Gizzards", sku: "MW-GIZ-01", barcode: "6001001001007", weightBand: "0.5kg", weight: 0.5, price: 8000, costPrice: 5000, qty: 25 },
  { name: "Liver", cutType: "Liver", sku: "MW-LIV-01", barcode: "6001001001008", weightBand: "0.5kg", weight: 0.5, price: 7000, costPrice: 4000, qty: 20 },
  { name: "Chicken Neck", cutType: "Neck", sku: "MW-NCK-01", barcode: "6001001001009", weightBand: "1kg pack", weight: 1, price: 6000, costPrice: 3500, qty: 30 },
  { name: "Chicken Feet", cutType: "Feet", sku: "MW-FET-01", barcode: "6001001001010", weightBand: "1kg pack", weight: 1, price: 5000, costPrice: 2500, qty: 28 },
  { name: "Minced Chicken", cutType: "Minced chicken", sku: "MW-MNC-01", barcode: "6001001001011", weightBand: "0.5kg", weight: 0.5, price: 12000, costPrice: 8000, qty: 22 },
];

const PACKAGING = [
  { name: "Plastic Trays", cutType: null, sku: "PKG-TRAY-01", barcode: "6002002002001", price: 0, costPrice: 500, qty: 500, kind: "packaging", unit: "pcs" },
  { name: "Product Stickers / Labels", cutType: null, sku: "PKG-STK-01", barcode: "6002002002002", price: 0, costPrice: 100, qty: 2000, kind: "packaging", unit: "pcs" },
  { name: "Shrink Bags", cutType: null, sku: "PKG-BAG-01", barcode: "6002002002003", price: 0, costPrice: 200, qty: 800, kind: "packaging", unit: "pcs" },
  { name: "Cartons", cutType: null, sku: "PKG-CTN-01", barcode: "6002002002004", price: 0, costPrice: 1500, qty: 120, kind: "packaging", unit: "pcs" },
  { name: "Cleaning Chemicals", cutType: null, sku: "MAT-CLN-01", barcode: "6002002002005", price: 0, costPrice: 25000, qty: 15, kind: "material", unit: "litre" },
];

async function upsertCategory(name) {
  return prisma.category.upsert({
    where: { name },
    update: { isActive: true },
    create: { name, isActive: true },
  });
}

async function upsertInventory(catId, item, extras = {}) {
  const existing = await prisma.inventory.findFirst({
    where: { OR: [{ sku: item.sku }, { barcode: item.barcode }] },
  });
  const data = {
    name: item.name,
    description: extras.description || `Mwima Eliken ${item.name} — Fresh & Healthy`,
    price: item.price,
    costPrice: item.costPrice,
    sku: item.sku,
    barcode: item.barcode,
    quantity: item.qty,
    minStock: extras.minStock ?? 10,
    weight: item.weight ?? null,
    weightBand: item.weightBand || null,
    grade: extras.grade || "Grade-1",
    batchNumber: extras.batchNumber || `BCH-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`,
    expiryDate: extras.expiryDate || new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
    cutType: item.cutType,
    kind: item.kind || "product",
    unit: item.unit || "pack",
    categoryId: catId,
    isActive: true,
  };
  if (existing) {
    return prisma.inventory.update({ where: { id: existing.id }, data });
  }
  return prisma.inventory.create({ data });
}

const seedMwima = async () => {
  console.log("Seeding Mwima Eliken Poultry Farm data...");

  const adminEmail = process.env.ADMIN_EMAIL || "admin@mwimafarm.com";
  let admin = await prisma.user.findUnique({ where: { email: adminEmail } });
  if (!admin) {
    // Prefer existing admin if present
    admin = await prisma.user.findFirst({ where: { role: "admin" } });
  }
  if (!admin) {
    const hashed = await bcrypt.hash(process.env.ADMIN_PASSWORD || "password", 10);
    admin = await prisma.user.create({
      data: {
        email: adminEmail,
        firstName: "Mwima",
        lastName: "Admin",
        phone: "0740308590",
        password: hashed,
        isActive: true,
        role: "admin",
      },
    });
    console.log("Created admin:", adminEmail);
  }

  // Business settings
  const existingSettings = await prisma.businessSettings.findFirst();
  const settingsData = {
    businessName: "Mwima Eliken Poultry Farm",
    businessTagLine: "Serve it your own way. Fresh Chicken every day.",
    location: "Gokhale Road, Opposite Masjid Habib, Jinja City, Uganda",
    tin: "MWIMA-TIN-001",
    email: "mwimaelikenpoultry@gmail.com",
    telephone: "0740 308 590 / 0763 550 499",
    currency: "UGX",
    photo: "/mwima-logo.png",
    updatedById: admin.id,
  };
  if (existingSettings) {
    await prisma.businessSettings.update({ where: { id: existingSettings.id }, data: settingsData });
  } else {
    await prisma.businessSettings.create({ data: settingsData });
  }
  console.log("Business settings set to Mwima Eliken.");

  const chickenCat = await upsertCategory("Processed Chicken");
  const packagingCat = await upsertCategory("Packaging Materials");
  const materialsCat = await upsertCategory("Farm Materials");

  const products = [];
  for (const cut of CUTS) {
    products.push(await upsertInventory(chickenCat.id, cut));
  }
  for (const pkg of PACKAGING) {
    const catId = pkg.kind === "material" ? materialsCat.id : packagingCat.id;
    products.push(await upsertInventory(catId, pkg, { grade: null, minStock: 50, expiryDate: null }));
  }
  console.log(`Inventory items: ${products.length}`);

  // Suppliers
  const suppliersData = [
    { name: "Jinja Agro Feeds Ltd", contactPerson: "Okello James", phone: "0700111222", email: "feeds@jinjaagro.ug", productsSupplied: "Chicken feed, concentrates", address: "Jinja Industrial Area" },
    { name: "Uganda Packaging Solutions", contactPerson: "Aisha Nakato", phone: "0755333444", email: "sales@ugpack.ug", productsSupplied: "Trays, bags, stickers, cartons", address: "Kampala Road, Jinja" },
    { name: "VetCare Uganda", contactPerson: "Dr. Musa", phone: "0788999000", email: "orders@vetcare.ug", productsSupplied: "Medicines, vaccines, cleaning chemicals", address: "Main Street, Jinja" },
  ];

  const suppliers = [];
  for (const s of suppliersData) {
    let row = await prisma.supplier.findFirst({ where: { name: s.name, deletedAt: null } });
    if (!row) row = await prisma.supplier.create({ data: s });
    suppliers.push(row);
  }
  console.log(`Suppliers: ${suppliers.length}`);

  // Customers
  const customersData = [
    { customerType: "company", segment: "hotel", companyName: "Source of the Nile Hotel", contactPerson: "Front Desk", phone: "0434123456", workEmail: "orders@nilehotel.ug", address: "Jinja", creditLimit: 500000, outstandingBalance: 85000, tin: "HTL-001" },
    { customerType: "company", segment: "restaurant", companyName: "Ripon Falls Grill", contactPerson: "Chef Brian", phone: "0702222333", workEmail: "chef@ripon.ug", address: "Jinja Town", creditLimit: 300000, outstandingBalance: 0, tin: "RST-001" },
    { customerType: "company", segment: "supermarket", companyName: "Mwima Fresh Mart", contactPerson: "Store Manager", phone: "0704444555", workEmail: "store@mwimamart.ug", address: "Gokhale Road", creditLimit: 1000000, outstandingBalance: 120000, tin: "SMK-001" },
    { customerType: "client", segment: "retail_shop", name: "Kakira Retail Shop", phone: "0706666777", location: "Kakira", creditLimit: 150000, outstandingBalance: 25000 },
    { customerType: "client", segment: "walk_in", name: "Walk-in Customer", phone: "0700000000", location: "Jinja", creditLimit: 0, outstandingBalance: 0 },
  ];

  const customers = [];
  for (const c of customersData) {
    let row = null;
    if (c.tin) row = await prisma.customer.findFirst({ where: { tin: c.tin } });
    if (!row && c.phone) row = await prisma.customer.findFirst({ where: { phone: c.phone } });
    if (!row) row = await prisma.customer.create({ data: c });
    else row = await prisma.customer.update({ where: { id: row.id }, data: c });
    customers.push(row);
  }
  console.log(`Customers: ${customers.length}`);

  // Purchases
  const feedPurchaseCount = await prisma.purchase.count();
  if (feedPurchaseCount === 0) {
    const tray = products.find((p) => p.sku === "PKG-TRAY-01");
    const purchase = await prisma.purchase.create({
      data: {
        purchaseNumber: "PUR/26/07/001",
        supplierId: suppliers[1].id,
        invoiceNumber: "UPS-7781",
        status: "Received",
        paymentStatus: "Partial",
        subtotal: 250000,
        total: 250000,
        amountPaid: 150000,
        dueBalance: 100000,
        notes: "Weekly packaging restock",
        userId: admin.id,
        items: {
          create: [
            {
              inventoryId: tray?.id || null,
              itemName: "Plastic Trays",
              quantity: 200,
              unitCost: 500,
              totalCost: 100000,
            },
            {
              itemName: "Stickers",
              quantity: 1000,
              unitCost: 100,
              totalCost: 100000,
            },
            {
              itemName: "Shrink Bags",
              quantity: 250,
              unitCost: 200,
              totalCost: 50000,
            },
          ],
        },
      },
    });
    await prisma.supplier.update({
      where: { id: suppliers[1].id },
      data: { amountOwed: 100000 },
    });
    console.log("Sample purchase:", purchase.purchaseNumber);
  }

  // Expenses
  const expenseCount = await prisma.expense.count();
  if (expenseCount < 5) {
    const expenseRows = [
      { category: "Fuel", description: "Delivery van fuel", amount: 120000, paymentMethod: "Cash" },
      { category: "Electricity", description: "Cold room power", amount: 350000, paymentMethod: "Mobile Money" },
      { category: "Water", description: "Processing plant water", amount: 80000, paymentMethod: "Cash" },
      { category: "Salaries", description: "Weekly casual wages", amount: 900000, paymentMethod: "Mobile Money" },
      { category: "Transport", description: "Jinja routes", amount: 150000, paymentMethod: "Cash" },
      { category: "Packaging", description: "Extra labels print run", amount: 75000, paymentMethod: "Cash" },
      { category: "Rent", description: "Shop rent Gokhale Rd", amount: 500000, paymentMethod: "Bank" },
    ];
    for (const e of expenseRows) {
      await prisma.expense.create({
        data: { ...e, userId: admin.id, expenseDate: new Date() },
      });
    }
    console.log(`Expenses created: ${expenseRows.length}`);
  }

  // Sample POS sales
  const orderCount = await prisma.order.count({ where: { source: "pos" } });
  if (orderCount < 3) {
    const fillet = products.find((p) => p.sku === "MW-FIL-01");
    const whole = products.find((p) => p.sku === "MW-WHL-01");
    const drums = products.find((p) => p.sku === "MW-DRM-01");
    const walkIn = customers.find((c) => c.segment === "walk_in");
    const hotel = customers.find((c) => c.segment === "hotel");

    const sales = [
      {
        customerId: walkIn?.id,
        customerName: "Walk-in Customer",
        items: [
          { inv: fillet, qty: 2 },
          { inv: drums, qty: 1 },
        ],
        payments: [{ amount: 51000, method: "Cash" }],
        source: "pos",
      },
      {
        customerId: hotel?.id,
        customerName: hotel?.companyName || "Hotel",
        items: [
          { inv: whole, qty: 10 },
          { inv: fillet, qty: 5 },
        ],
        payments: [
          { amount: 200000, method: "Mobile Money" },
          { amount: 170000, method: "Cash" },
        ],
        source: "pos",
      },
      {
        customerId: customers.find((c) => c.segment === "supermarket")?.id,
        customerName: "Mwima Fresh Mart",
        items: [
          { inv: whole, qty: 20 },
          { inv: drums, qty: 10 },
          { inv: products.find((p) => p.sku === "MW-WNG-01"), qty: 8 },
        ],
        payments: [{ amount: 500000, method: "Card" }],
        source: "order",
        status: "Pending",
      },
    ];

    let idx = 1;
    for (const sale of sales) {
      const prepared = sale.items
        .filter((x) => x.inv)
        .map((x) => ({
          inventoryId: x.inv.id,
          productName: x.inv.name,
          size: x.inv.weightBand,
          quantity: x.qty,
          unitPrice: x.inv.price,
          totalPrice: x.qty * x.inv.price,
          costPrice: x.inv.costPrice,
        }));
      if (!prepared.length) continue;
      const subtotal = prepared.reduce((s, i) => s + i.totalPrice, 0);
      const paid = sale.payments.reduce((s, p) => s + p.amount, 0);
      const orderNumber = `ORD/26/07/${String(900 + idx).padStart(3, "0")}`;
      idx += 1;

      await prisma.$transaction(async (tx) => {
        const order = await tx.order.create({
          data: {
            orderNumber,
            customerId: sale.customerId || null,
            customerName: sale.customerName,
            status: sale.status || "Completed",
            paymentStatus: paid >= subtotal ? "Paid" : "Partial",
            source: sale.source,
            subtotal,
            total: subtotal,
            vatAmount: 0,
            includeVat: false,
            items: { create: prepared },
            payments: {
              create: sale.payments.map((p) => ({
                amount: p.amount,
                method: p.method,
              })),
            },
          },
        });
        for (const item of prepared) {
          await tx.inventory.update({
            where: { id: item.inventoryId },
            data: { quantity: { decrement: item.quantity } },
          });
        }
        return order;
      });
    }
    console.log("Sample POS/orders created.");
  }

  console.log("Mwima seed completed.");
};

if (require.main === module) {
  seedMwima()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}

module.exports = seedMwima;
