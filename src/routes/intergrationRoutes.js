const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  addNewUser,
  getAllUsers,
  getUserById,
  updateUser,
  deleteUser,
  toggleUserStatus,
  getUserStatistics
} = require("../controllers/intergrationController");
const router = express.Router();

router.use(authenticate);

router.post("/users", addNewUser);
router.get("/users", getAllUsers);
router.get("/users/statistics", getUserStatistics);
router.get("/users/:id", getUserById);
router.put("/users/:id", updateUser);
router.delete("/users/:id", deleteUser);
router.patch("/users/:id/status", toggleUserStatus);

module.exports = router;
