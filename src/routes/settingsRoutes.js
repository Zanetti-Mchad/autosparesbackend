const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  updateSettings,
  viewSettings
} = require("../controllers/settingsController");

const router = express.Router();

// Update business settings (creates or updates)
router.put("/business", authenticate, updateSettings);

// Get current business settings
router.get("/business", authenticate, viewSettings);

module.exports = router;