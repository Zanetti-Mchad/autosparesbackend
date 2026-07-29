const express = require("express");
const authenticate = require("../middlewares/authMiddleware");
const {
  listExpenses,
  createExpense,
  updateExpense,
  deleteExpense,
  getExpenseCategories,
} = require("../controllers/expensesController");

const router = express.Router();

router.get("/categories", authenticate, getExpenseCategories);
router.get("/", authenticate, listExpenses);
router.post("/", authenticate, createExpense);
router.put("/:id", authenticate, updateExpense);
router.delete("/:id", authenticate, deleteExpense);

module.exports = router;
