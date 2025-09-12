const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  createOrder,
  listOrders,
  getOrder,
  updateOrderStatus,
  updateOrderPayment,
  createPayment,
  listPayments,
  deleteOrder,
  getDashboardStats,
  updateOrder
} = require("../controllers/ordersController");

const router = express.Router();

router.use(authenticate);

router.post("/", createOrder);
router.get("/", listOrders);
router.get("/:id", getOrder);
router.delete("/:id", deleteOrder);
router.patch("/:id", updateOrder);
router.patch("/:id/status", updateOrderStatus);
router.patch("/:id/payment", updateOrderPayment);
router.post("/:orderId/payments", createPayment);
router.get("/:orderId/payments", listPayments);
router.get("/dashboard/stats", getDashboardStats);

module.exports = router;


