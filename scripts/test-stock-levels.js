require("dotenv").config();
const { stockLevels } = require("../src/controllers/stockController");

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

(async () => {
  const req = { query: { view: "both" } };
  const res = mockRes();
  await stockLevels(req, res);
  const data = res.body?.data;
  console.log("status", res.statusCode, res.body?.status);
  console.log("rows", Array.isArray(data) ? data.length : typeof data);
  const withStore = (Array.isArray(data) ? data : []).filter((r) => r.store && r.store !== "All stores");
  console.log("per-store rows", withStore.length);
  console.log("sample", JSON.stringify((Array.isArray(data) ? data : []).slice(0, 3), null, 2));
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
