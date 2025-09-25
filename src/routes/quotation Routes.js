const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  createQuote,
  getQuotes,
  getQuoteById,
  updateQuote,
  updateQuoteStatus,
  deleteQuote,
  deleteQuotes,
  duplicateQuote,
  getQuoteStats
} = require("../controllers/quotationController");

const router = express.Router();

// Apply authentication middleware to all routes
router.use(authenticate);

// Create a new quote
router.post("/", createQuote);

// Get all quotes with filtering and pagination
router.get("/", getQuotes);

// Get quote statistics
router.get("/stats", getQuoteStats);

// Get single quote by ID
router.get("/:id", getQuoteById);

// Update quote
router.put("/:id", updateQuote);

// Update quote status
router.patch("/:id/status", updateQuoteStatus);

// Duplicate quote
router.post("/:id/duplicate", duplicateQuote);

// Delete single quote
router.delete("/:id", deleteQuote);

// Delete multiple quotes
router.delete("/", deleteQuotes);

module.exports = router;
