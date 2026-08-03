/**
 * Phase 3 — POS IA extensions (cash, stock, catalog, CRM, sales extras, reports)
 */
const request = require("supertest");

process.env.SKIP_DB_CLEANUP = "1";

const app = require("../src/server");
const prisma = require("../src/config/prisma");

let token = "";
let storeId = "";
let productId = "";
let customerId = "";
let methodId = "";

beforeAll(async () => {
  let user =
    (await prisma.user.findFirst({ where: { email: "admin@mwimafarm.com" } })) ||
    (await prisma.user.findFirst({ where: { role: "admin", isActive: true } }));

  if (!user) {
    const bcrypt = require("bcrypt");
    const hashed = await bcrypt.hash("password", 10);
    user = await prisma.user.create({
      data: {
        email: "phase3test@mwima.local",
        firstName: "Phase",
        lastName: "Three",
        password: hashed,
        role: "admin",
        isActive: true,
        phone: "0799999777",
      },
    });
  }

  const passwords = [process.env.ADMIN_PASSWORD || "password", "password", "Admin@123"];
  for (const pwd of passwords) {
    const res = await request(app).post("/api/v1/auth/login").send({ email: user.email, password: pwd });
    if (res.status === 200 && (res.body?.data?.accessToken || res.body?.accessToken)) {
      token = res.body.data?.accessToken || res.body.accessToken;
      break;
    }
  }
  if (!token) {
    const bcrypt = require("bcrypt");
    const hashed = await bcrypt.hash("password", 10);
    await prisma.user.update({ where: { id: user.id }, data: { password: hashed } });
    const res = await request(app).post("/api/v1/auth/login").send({ email: user.email, password: "password" });
    token = res.body.data?.accessToken || res.body.accessToken;
  }
  expect(token).toBeTruthy();

  const product = await prisma.inventory.findFirst({ where: { deletedAt: null, isActive: true } });
  productId = product?.id;

  const customer = await prisma.customer.findFirst({ where: { deletedAt: null } });
  customerId = customer?.id;
}, 60000);

afterAll(async () => {
  await prisma.$disconnect();
});

const auth = () => ({ Authorization: `Bearer ${token}` });

describe("Phase 3 — Catalog & stores", () => {
  test("POST /catalog/stores creates store", async () => {
    const res = await request(app)
      .post("/api/v1/catalog/stores")
      .set(auth())
      .send({ name: `Store ${Date.now()}`, code: `S${Date.now().toString().slice(-5)}` });
    expect([200, 201]).toContain(res.status);
    storeId = res.body.data.id;
  });

  test("POST /catalog/payment-methods creates method", async () => {
    const res = await request(app)
      .post("/api/v1/catalog/payment-methods")
      .set(auth())
      .send({ name: `Cash ${Date.now()}`, type: "cash" });
    expect([200, 201]).toContain(res.status);
    methodId = res.body.data.id;
  });

  test("POST /catalog/brands and /units", async () => {
    const brand = await request(app)
      .post("/api/v1/catalog/brands")
      .set(auth())
      .send({ name: `Brand ${Date.now()}` });
    expect([200, 201]).toContain(brand.status);

    const unit = await request(app)
      .post("/api/v1/catalog/units")
      .set(auth())
      .send({ name: `Unit ${Date.now()}`, abbreviation: "u" });
    expect([200, 201]).toContain(unit.status);
  });

  test("POST /catalog/tax-rates and expense-categories", async () => {
    const tax = await request(app)
      .post("/api/v1/catalog/tax-rates")
      .set(auth())
      .send({ name: `VAT ${Date.now()}`, rate: 0.18 });
    expect([200, 201]).toContain(tax.status);

    const cat = await request(app)
      .post("/api/v1/catalog/expense-categories")
      .set(auth())
      .send({ name: `Cat ${Date.now()}` });
    expect([200, 201]).toContain(cat.status);
  });

  test("POST /catalog/services with category", async () => {
    const sc = await request(app)
      .post("/api/v1/catalog/service-categories")
      .set(auth())
      .send({ name: `SvcCat ${Date.now()}` });
    expect([200, 201]).toContain(sc.status);
    const svc = await request(app)
      .post("/api/v1/catalog/services")
      .set(auth())
      .send({ name: `Service ${Date.now()}`, price: 5000, categoryId: sc.body.data.id });
    expect([200, 201]).toContain(svc.status);
  });
});

describe("Phase 3 — Cash", () => {
  test("POST cash IN and OUT", async () => {
    const cin = await request(app)
      .post("/api/v1/cash/transactions")
      .set(auth())
      .send({ type: "IN", amount: 10000, paymentMethodId: methodId, storeId, notes: "test in" });
    expect([200, 201]).toContain(cin.status);

    const cout = await request(app)
      .post("/api/v1/cash/transactions")
      .set(auth())
      .send({ type: "OUT", amount: 2500, paymentMethodId: methodId, notes: "test out" });
    expect([200, 201]).toContain(cout.status);
  });

  test("POST money transfer + history + daily report", async () => {
    const t = await request(app)
      .post("/api/v1/cash/transfers")
      .set(auth())
      .send({ fromMethodId: methodId, toMethodId: methodId, amount: 1000, notes: "test transfer" });
    expect([200, 201]).toContain(t.status);

    const hist = await request(app).get("/api/v1/cash/history").set(auth());
    expect(hist.status).toBe(200);
    expect(Array.isArray(hist.body.data)).toBe(true);

    const daily = await request(app).get("/api/v1/cash/daily-report").set(auth());
    expect(daily.status).toBe(200);
    expect(daily.body.data).toHaveProperty("salesTotal");
  });
});

describe("Phase 3 — Stock", () => {
  test("GET stock levels", async () => {
    const res = await request(app).get("/api/v1/stock/levels").set(auth());
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
  });

  test("POST add stock + spoilt when product exists", async () => {
    if (!productId) return;
    const add = await request(app)
      .post("/api/v1/stock/add")
      .set(auth())
      .send({ inventoryId: productId, quantity: 2, unitCost: 1000, storeId });
    expect([200, 201]).toContain(add.status);

    const spoilt = await request(app)
      .post("/api/v1/stock/spoilt")
      .set(auth())
      .send({ inventoryId: productId, quantity: 1, reason: "test spoil", storeId });
    expect([200, 201]).toContain(spoilt.status);

    const moves = await request(app).get("/api/v1/stock/movements").set(auth());
    expect(moves.status).toBe(200);
  });

  test("POST stock transfer between stores", async () => {
    if (!productId || !storeId) return;
    const store2 = await request(app)
      .post("/api/v1/catalog/stores")
      .set(auth())
      .send({ name: `StoreB ${Date.now()}` });
    const toId = store2.body.data.id;
    const res = await request(app)
      .post("/api/v1/stock/transfers")
      .set(auth())
      .send({
        fromStoreId: storeId,
        toStoreId: toId,
        complete: true,
        items: [{ inventoryId: productId, quantity: 1 }],
      });
    expect([200, 201]).toContain(res.status);
  });

  test("POST reconciliation", async () => {
    if (!productId) return;
    const item = await prisma.inventory.findUnique({ where: { id: productId } });
    const res = await request(app)
      .post("/api/v1/stock/reconciliations")
      .set(auth())
      .send({
        storeId,
        apply: false,
        items: [{ inventoryId: productId, systemQty: item.quantity, countedQty: item.quantity }],
      });
    expect([200, 201]).toContain(res.status);
  });
});

describe("Phase 3 — CRM & sales extras", () => {
  test("deposits / refunds / messages when customer exists", async () => {
    if (!customerId) return;
    const d = await request(app)
      .post("/api/v1/crm/deposits")
      .set(auth())
      .send({ customerId, amount: 5000, method: "Cash" });
    expect([200, 201]).toContain(d.status);

    const r = await request(app)
      .post("/api/v1/crm/refunds")
      .set(auth())
      .send({ customerId, amount: 1000, reason: "test" });
    expect([200, 201]).toContain(r.status);

    const m = await request(app)
      .post("/api/v1/crm/messages")
      .set(auth())
      .send({ customerId, subject: "Hello", body: "Test message" });
    expect([200, 201]).toContain(m.status);
  });

  test("sales returns + drafts list", async () => {
    if (!productId) return;
    const ret = await request(app)
      .post("/api/v1/sales/returns")
      .set(auth())
      .send({
        reason: "damaged",
        restock: true,
        items: [{ inventoryId: productId, productName: "Test", quantity: 1, unitPrice: 1000 }],
      });
    expect([200, 201]).toContain(ret.status);

    const drafts = await request(app).get("/api/v1/sales/drafts").set(auth());
    expect(drafts.status).toBe(200);

    const invoices = await request(app).get("/api/v1/sales/invoices").set(auth());
    expect(invoices.status).toBe(200);
  });
});

describe("Phase 3 — Reports & RBAC", () => {
  test("extended report endpoints", async () => {
    const paths = [
      "/api/v1/reports/sales",
      "/api/v1/reports/top-selling",
      "/api/v1/reports/product-sales",
      "/api/v1/reports/profit-analysis",
      "/api/v1/reports/staff-performance",
      "/api/v1/reports/credit-sales",
      "/api/v1/reports/net-income",
      "/api/v1/reports/monthly-expenses",
      "/api/v1/reports/tax",
    ];
    for (const path of paths) {
      const res = await request(app).get(path).set(auth());
      expect(res.status).toBe(200);
    }
  }, 60000);

  test("roles and permissions CRUD for admin", async () => {
    const permName = `test.perm.${Date.now()}`;
    const perm = await request(app)
      .post("/api/v1/permissions")
      .set(auth())
      .send({ permissions: [{ name: permName, description: "phase3" }] });
    expect([200, 201]).toContain(perm.status);

    const role = await request(app)
      .post("/api/v1/roles")
      .set(auth())
      .send({ name: `role_${Date.now()}`, permissions: [permName], description: "test" });
    expect([200, 201]).toContain(role.status);

    const roles = await request(app).get("/api/v1/roles").set(auth());
    expect(roles.status).toBe(200);

    const perms = await request(app).get("/api/v1/permissions").set(auth());
    expect(perms.status).toBe(200);
  });
});
