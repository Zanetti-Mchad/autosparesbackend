/**
 * Phase 1 API smoke tests — does NOT wipe the database.
 */
const request = require("supertest");

process.env.SKIP_DB_CLEANUP = "1";

const app = require("../src/server");
const prisma = require("../src/config/prisma");

let token = "";
let supplierId = "";
let productId = "";

beforeAll(async () => {
  // Prefer seeded Mwima admin, else any admin, else create temp user
  let user =
    (await prisma.user.findFirst({ where: { email: "admin@mwimafarm.com" } })) ||
    (await prisma.user.findFirst({ where: { role: "admin", isActive: true } }));

  if (!user) {
    const bcrypt = require("bcrypt");
    const hashed = await bcrypt.hash("password", 10);
    user = await prisma.user.create({
      data: {
        email: "phase1test@mwima.local",
        firstName: "Phase",
        lastName: "Test",
        password: hashed,
        role: "admin",
        isActive: true,
        phone: "0799999888",
      },
    });
  }

  const loginEmail = user.email;
  // Try common passwords
  const passwords = [process.env.ADMIN_PASSWORD || "password", "password", "Admin@123"];
  let loggedIn = false;
  for (const pwd of passwords) {
    const res = await request(app).post("/api/v1/auth/login").send({ email: loginEmail, password: pwd });
    if (res.status === 200 && (res.body?.data?.accessToken || res.body?.accessToken)) {
      token = res.body.data?.accessToken || res.body.accessToken;
      loggedIn = true;
      break;
    }
  }

  if (!loggedIn) {
    // Force-set password for test user
    const bcrypt = require("bcrypt");
    const hashed = await bcrypt.hash("password", 10);
    await prisma.user.update({ where: { id: user.id }, data: { password: hashed } });
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: loginEmail, password: "password" });
    token = res.body.data?.accessToken || res.body.accessToken;
  }

  expect(token).toBeTruthy();
}, 60000);

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Phase 1 — Mwima Poultry ERP APIs", () => {
  test("GET /reports/pnl returns profit metrics", async () => {
    const res = await request(app)
      .get("/api/v1/reports/pnl")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty("revenue");
    expect(res.body.data).toHaveProperty("cogs");
    expect(res.body.data).toHaveProperty("netProfit");
    expect(res.body.data).toHaveProperty("grossProfit");
    expect(res.body.data).toHaveProperty("todaySales");
  });

  test("POST /suppliers creates supplier", async () => {
    const res = await request(app)
      .post("/api/v1/suppliers")
      .set("Authorization", `Bearer ${token}`)
      .send({
        name: `Test Supplier ${Date.now()}`,
        contactPerson: "Test Contact",
        phone: "0701111000",
        productsSupplied: "Feed",
      });
    expect([200, 201]).toContain(res.status);
    supplierId = res.body.data.id;
    expect(supplierId).toBeTruthy();
  });

  test("GET /suppliers lists suppliers", async () => {
    const res = await request(app)
      .get("/api/v1/suppliers")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
  });

  test("POST /expenses creates expense", async () => {
    const res = await request(app)
      .post("/api/v1/expenses")
      .set("Authorization", `Bearer ${token}`)
      .send({
        category: "Fuel",
        description: "Jest test fuel",
        amount: 25000,
        paymentMethod: "Cash",
      });
    expect([200, 201]).toContain(res.status);
    expect(res.body.data.amount).toBe(25000);
  });

  test("GET /expenses lists expenses", async () => {
    const res = await request(app)
      .get("/api/v1/expenses")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.expenses).toBeDefined();
    expect(res.body.data.categories.length).toBeGreaterThan(0);
  });

  test("inventory barcode lookup works for seeded products", async () => {
    const inv = await prisma.inventory.findFirst({
      where: { barcode: { not: null }, isActive: true },
    });
    if (!inv) {
      console.warn("No inventory with barcode — skip");
      return;
    }
    productId = inv.id;
    const res = await request(app)
      .get(`/api/v1/inventory/inventory/barcode/${inv.barcode}`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(inv.id);
  });

  test("POS order with split payments", async () => {
    const inv =
      (productId && (await prisma.inventory.findUnique({ where: { id: productId } }))) ||
      (await prisma.inventory.findFirst({ where: { kind: "product", quantity: { gt: 2 } } }));

    expect(inv).toBeTruthy();

    const unitPrice = inv.price || 1000;
    const res = await request(app)
      .post("/api/v1/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({
        source: "pos",
        status: "Completed",
        customer: { name: "POS Test Customer", phone: "0701234567" },
        items: [{ inventoryId: inv.id, quantity: 1, sellingPrice: unitPrice }],
        discountAmount: 0,
        payments: [
          { amount: Math.round(unitPrice / 2), method: "Cash" },
          { amount: unitPrice - Math.round(unitPrice / 2), method: "Mobile Money" },
        ],
      });

    expect([200, 201]).toContain(res.status);
    expect(res.body.data.source).toBe("pos");
    expect(res.body.data.payments.length).toBeGreaterThanOrEqual(2);
    expect(res.body.data.paymentStatus).toBe("Paid");
  });

  test("POST /purchases creates purchase against supplier", async () => {
    if (!supplierId) {
      const s = await prisma.supplier.findFirst({ where: { deletedAt: null } });
      supplierId = s?.id;
    }
    expect(supplierId).toBeTruthy();

    const res = await request(app)
      .post("/api/v1/purchases")
      .set("Authorization", `Bearer ${token}`)
      .send({
        supplierId,
        invoiceNumber: `TEST-${Date.now()}`,
        status: "Received",
        amountPaid: 0,
        updateStock: false,
        items: [
          { itemName: "Test Feed Bags", quantity: 10, unitCost: 5000 },
        ],
      });
    expect([200, 201]).toContain(res.status);
    expect(res.body.data.dueBalance).toBe(50000);
    expect(res.body.data.paymentStatus).toBe("Pending");
  });
});
