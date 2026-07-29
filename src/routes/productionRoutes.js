const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  listProduction,
  getProduction,
  createProduction,
  getProductionStats,
} = require("../controllers/productionController");

const router = express.Router();

router.get("/stats", authenticate, getProductionStats);
router.get("/", authenticate, listProduction);
router.get("/:id", authenticate, getProduction);
router.post("/", authenticate, createProduction);

module.exports = router;
