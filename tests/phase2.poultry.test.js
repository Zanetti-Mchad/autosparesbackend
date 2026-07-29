/**
 * Phase 2 API tests — production, deliveries, alerts, order pipeline
 */
const request = require("supertest");

process.env.SKIP_DB_CLEANUP = "1";

const app = require("../src/server");
const prisma = require("../src/config/prisma");

let token = "";
let orderId = "";
let deliveryId = "";
let productId = "";

beforeAll(async () => {
  let user =
    (await prisma.user.findFirst({ where: { email: "admin@mwimafarm.com" } })) ||
    (await prisma.user.findFirst({ where: { role: "admin", isActive: true } }));

  if (!user) {
    const bcrypt = require("bcrypt");
    user = await prisma.user.create({
      data: {
        email: "phase2test@mwima.local",
        firstName: "Phase2",
        lastName: "Test",
        password: await bcrypt.hash("password", 10),
        role: "admin",
        isActive: true,
        phone: "0799999777",
      },
    });
  }

  const passwords = [process.env.ADMIN_PASSWORD || "password", "password"];
  for (const pwd of passwords) {
    const res = await request(app).post("/api/v1/auth/login").send({ email: user.email, password: pwd });
    if (res.status === 200 && res.body.accessToken) {
      token = res.body.accessToken;
      break;
    }
  }
  if (!token) {
    const bcrypt = require("bcrypt");
    await prisma.user.update({
      where: { id: user.id },
      data: { password: await bcrypt.hash("password", 10) },
    });
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: user.email, password: "password" });
    token = res.body.accessToken;
  }
  expect(token).toBeTruthy();

  const inv = await prisma.inventory.findFirst({
    where: { kind: "product", quantity: { gt: 5 }, isActive: true },
  });
  productId = inv?.id;
}, 60000);

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Phase 2 — Production, Delivery, Alerts, Pipeline", () => {
  test("POST /production creates batch with yield", async () => {
    const res = await request(app)
      .post("/api/v1/production")
      .set("Authorization", `Bearer ${token}`)
      .send({
        birdsReceived: 50,
        birdsSlaughtered: 48,
        liveWeightKg: 100,
        dressedWeightKg: 75,
        packsCompleted: 40,
        supervisorName: "Jest Supervisor",
        updateStock: !!productId,
        outputs: productId
          ? [
              {
                inventoryId: productId,
                productName: "Test Pack",
                cutType: "Fillets",
                quantity: 2,
                weightKg: 1,
              },
            ]
          : [],
      });
    expect([200, 201]).toContain(res.status);
    expect(res.body.data.yieldPercent).toBe(75);
    expect(res.body.data.wasteKg).toBe(25);
    expect(res.body.data.batchNumber).toMatch(/^PRD-/);
  });

  test("GET /production/stats returns today/month", async () => {
    const res = await request(app)
      .get("/api/v1/production/stats")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty("today");
    expect(res.body.data).toHaveProperty("month");
  });

  test("order pipeline status transitions", async () => {
    expect(productId).toBeTruthy();
    const create = await request(app)
      .post("/api/v1/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({
        source: "whatsapp",
        status: "Pending",
        customer: { name: "Pipeline Test", phone: "0701111222" },
        items: [{ inventoryId: productId, quantity: 1 }],
      });
    expect([200, 201]).toContain(create.status);
    orderId = create.body.data.id;

    const prep = await request(app)
      .patch(`/api/v1/orders/${orderId}/status`)
      .set("Authorization", `Bearer ${token}`)
      .send({ status: "Preparing" });
    expect(prep.status).toBe(200);
    expect(prep.body.data.status).toBe("Preparing");

    const packed = await request(app)
      .patch(`/api/v1/orders/${orderId}/status`)
      .set("Authorization", `Bearer ${token}`)
      .send({ status: "Packed" });
    expect(packed.body.data.status).toBe("Packed");
  }, 30000);

  test("POST /deliveries creates delivery note", async () => {
    const res = await request(app)
      .post("/api/v1/deliveries")
      .set("Authorization", `Bearer ${token}`)
      .send({
        orderId: orderId || undefined,
        route: "Jinja Town Centre",
        driverName: "Test Driver",
        driverPhone: "0703333444",
        transportCost: 18000,
        status: "Assigned",
      });
    expect([200, 201]).toContain(res.status);
    deliveryId = res.body.data.id;
    expect(res.body.data.deliveryNumber).toMatch(/^DEL\//);
  });

  test("PATCH delivery to Delivered with signature", async () => {
    expect(deliveryId).toBeTruthy();
    const res = await request(app)
      .patch(`/api/v1/deliveries/${deliveryId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        status: "Delivered",
        customerSignature: "Jane Test Customer",
      });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("Delivered");
    expect(res.body.data.customerSignature).toBe("Jane Test Customer");
    expect(res.body.data.deliveredAt).toBeTruthy();
  });

  test("GET /reports/alerts returns summary", async () => {
    const res = await request(app)
      .get("/api/v1/reports/alerts")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty("alerts");
    expect(res.body.data).toHaveProperty("summary");
  });

  test("GET /reports/inventory-valuation returns totals", async () => {
    const res = await request(app)
      .get("/api/v1/reports/inventory-valuation")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.totals).toHaveProperty("atCost");
    expect(Array.isArray(res.body.data.rows)).toBe(true);
  });

  test("GET /deliveries/routes returns routes", async () => {
    const res = await request(app)
      .get("/api/v1/deliveries/routes")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
  });
});
