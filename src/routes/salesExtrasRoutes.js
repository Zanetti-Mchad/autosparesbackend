const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  listInvoices,
  createInvoiceFromOrder,
  listDrafts,
  listReturns,
  createReturn,
} = require("../controllers/salesExtrasController");

const router = express.Router();

router.get("/invoices", authenticate, listInvoices);
router.post("/invoices", authenticate, createInvoiceFromOrder);
router.get("/drafts", authenticate, listDrafts);
router.get("/returns", authenticate, listReturns);
router.post("/returns", authenticate, createReturn);

module.exports = router;
