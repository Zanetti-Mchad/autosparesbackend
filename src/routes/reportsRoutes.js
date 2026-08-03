const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  getProfitAndLoss,
  getAlerts,
  getInventoryValuation,
  salesReport,
  topSellingProducts,
  productSalesReport,
  profitAnalysis,
  staffPerformance,
  creditSalesReport,
  netIncomeReport,
  monthlyExpenseReport,
  taxReport,
} = require("../controllers/reportsController");

const router = express.Router();

router.get("/pnl", authenticate, getProfitAndLoss);
router.get("/dashboard", authenticate, getProfitAndLoss);
router.get("/alerts", authenticate, getAlerts);
router.get("/inventory-valuation", authenticate, getInventoryValuation);
router.get("/sales", authenticate, salesReport);
router.get("/top-selling", authenticate, topSellingProducts);
router.get("/product-sales", authenticate, productSalesReport);
router.get("/profit-analysis", authenticate, profitAnalysis);
router.get("/staff-performance", authenticate, staffPerformance);
router.get("/credit-sales", authenticate, creditSalesReport);
router.get("/net-income", authenticate, netIncomeReport);
router.get("/monthly-expenses", authenticate, monthlyExpenseReport);
router.get("/tax", authenticate, taxReport);

module.exports = router;
