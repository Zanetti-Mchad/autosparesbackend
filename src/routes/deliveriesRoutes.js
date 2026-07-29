const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  listDeliveries,
  getDelivery,
  createDelivery,
  updateDelivery,
  getDeliveryRoutes,
} = require("../controllers/deliveriesController");

const router = express.Router();

router.get("/routes", authenticate, getDeliveryRoutes);
router.get("/", authenticate, listDeliveries);
router.get("/:id", authenticate, getDelivery);
router.post("/", authenticate, createDelivery);
router.patch("/:id", authenticate, updateDelivery);
router.put("/:id", authenticate, updateDelivery);

module.exports = router;
