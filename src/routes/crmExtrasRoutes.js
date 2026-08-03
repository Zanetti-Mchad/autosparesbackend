const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  listDeposits,
  createDeposit,
  listRefunds,
  createRefund,
  listMessages,
  createMessage,
} = require("../controllers/crmExtrasController");

const router = express.Router();

router.get("/deposits", authenticate, listDeposits);
router.post("/deposits", authenticate, createDeposit);
router.get("/refunds", authenticate, listRefunds);
router.post("/refunds", authenticate, createRefund);
router.get("/messages", authenticate, listMessages);
router.post("/messages", authenticate, createMessage);

module.exports = router;
