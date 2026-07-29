const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  listPurchases,
  getPurchase,
  createPurchase,
  recordPurchasePayment,
} = require("../controllers/purchasesController");

const router = express.Router();

router.get("/", authenticate, listPurchases);
router.get("/:id", authenticate, getPurchase);
router.post("/", authenticate, createPurchase);
router.post("/:id/payments", authenticate, recordPurchasePayment);

module.exports = router;
