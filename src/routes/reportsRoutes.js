const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  getProfitAndLoss,
  getAlerts,
  getInventoryValuation,
} = require("../controllers/reportsController");

const router = express.Router();

router.get("/pnl", authenticate, getProfitAndLoss);
router.get("/dashboard", authenticate, getProfitAndLoss);
router.get("/alerts", authenticate, getAlerts);
router.get("/inventory-valuation", authenticate, getInventoryValuation);

module.exports = router;
