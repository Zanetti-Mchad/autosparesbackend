const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  updateSettings,
  viewSettings
} = require("../controllers/settingsController");

const router = express.Router();

// Update business settings (creates or updates)
router.put("/business", authenticate, updateSettings);

// Get current business settings (auth)
router.get("/business", authenticate, viewSettings);

// Public view for business settings (no auth)
router.get("/view", viewSettings);

module.exports = router;