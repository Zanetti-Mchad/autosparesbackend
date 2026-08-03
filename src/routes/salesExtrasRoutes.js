const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  listInvoices,
  getInvoice,
  createInvoiceFromOrder,
  createInvoiceFromQuote,
  listDrafts,
  listReturns,
  createReturn,
} = require("../controllers/salesExtrasController");

const router = express.Router();

router.get("/invoices", authenticate, listInvoices);
router.get("/invoices/:id", authenticate, getInvoice);
router.post("/invoices", authenticate, createInvoiceFromOrder);
router.post("/invoices/from-quote", authenticate, createInvoiceFromQuote);
router.get("/drafts", authenticate, listDrafts);
router.get("/returns", authenticate, listReturns);
router.post("/returns", authenticate, createReturn);

module.exports = router;
