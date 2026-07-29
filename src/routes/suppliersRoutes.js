const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  listSuppliers,
  getSupplier,
  createSupplier,
  updateSupplier,
  deleteSupplier,
} = require("../controllers/suppliersController");

const router = express.Router();

router.get("/", authenticate, listSuppliers);
router.get("/:id", authenticate, getSupplier);
router.post("/", authenticate, createSupplier);
router.put("/:id", authenticate, updateSupplier);
router.delete("/:id", authenticate, deleteSupplier);

module.exports = router;
