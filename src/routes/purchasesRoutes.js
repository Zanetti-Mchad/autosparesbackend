const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  listPurchases,
  getPurchase,
  createPurchase,
  updatePurchase,
  deletePurchase,
  recordPurchasePayment,
} = require("../controllers/purchasesController");

const router = express.Router();

router.get("/", authenticate, listPurchases);
router.get("/:id", authenticate, getPurchase);
router.post("/", authenticate, createPurchase);
router.put("/:id", authenticate, updatePurchase);
router.delete("/:id", authenticate, deletePurchase);
router.post("/:id/payments", authenticate, recordPurchasePayment);

module.exports = router;
