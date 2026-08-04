const express = require("express");
const {
  getInventory,
  getInventoryItem,
  createInventoryItem,
  createInventoryBulk,
  updateInventoryItem,
  deleteInventoryItem,
  restockInventory,
  getInventoryStats,
  getStockAlerts,
  lookupByBarcode,
  getCategories,
  createCategory,
  updateCategory,
  deleteCategory
} = require("../controllers/inventoryController");
const authenticate = require("../middlewares/authMiddleware");
const { inventoryValidationRules, validateRequest } = require("../middlewares/inventoryValidation");

const router = express.Router();

// Apply validation middleware to all routes
router.use(validateRequest);

// Inventory CRUD routes
router.post("/inventory", authenticate, inventoryValidationRules.createInventoryItem, createInventoryItem);
router.post("/inventory/bulk", authenticate, createInventoryBulk);
router.get("/inventory", authenticate, inventoryValidationRules.getInventory, getInventory);
router.get("/inventory/barcode/:code", authenticate, lookupByBarcode);
router.get("/inventory/:id", authenticate, inventoryValidationRules.getInventoryItem, getInventoryItem);
router.put("/inventory/:id", authenticate, inventoryValidationRules.updateInventoryItem, updateInventoryItem);
router.delete("/inventory/:id", authenticate, inventoryValidationRules.deleteInventoryItem, deleteInventoryItem);

// Inventory management routes
router.post("/inventory/restock", authenticate, inventoryValidationRules.restockInventory, restockInventory);
router.get("/inventory-stats", authenticate, getInventoryStats);
router.get("/stock-alerts", authenticate, getStockAlerts);

// Category routes
router.get("/categories", authenticate, inventoryValidationRules.getCategories, getCategories);
router.post("/categories", authenticate, inventoryValidationRules.createCategory, createCategory);
router.put("/categories/:id", authenticate, inventoryValidationRules.updateCategory, updateCategory);
router.delete("/categories/:id", authenticate, inventoryValidationRules.deleteCategory, deleteCategory);

module.exports = router;