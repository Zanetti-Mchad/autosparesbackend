const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  listCashTxns,
  createCashTxn,
  listMoneyTransfers,
  createMoneyTransfer,
  transactionHistory,
  dailyReport,
} = require("../controllers/cashController");

const router = express.Router();

router.get("/transactions", authenticate, listCashTxns);
router.post("/transactions", authenticate, createCashTxn);
router.get("/transfers", authenticate, listMoneyTransfers);
router.post("/transfers", authenticate, createMoneyTransfer);
router.get("/history", authenticate, transactionHistory);
router.get("/daily-report", authenticate, dailyReport);

module.exports = router;
