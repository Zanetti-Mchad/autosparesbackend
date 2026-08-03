const prisma = require("../config/prisma");

const formatResponse = (statusCode, message, data = null) => ({
  status: { returnCode: statusCode, returnMessage: message },
  ...(data && { data }),
});

const EXPENSE_CATEGORIES = [
  "Fuel",
  "Electricity",
  "Water",
  "Salaries",
  "Packaging",
  "Transport",
  "Marketing",
  "Rent",
  "Repairs",
  "Internet",
  "Miscellaneous",
];

const listExpenses = async (req, res) => {
  try {
    const { category, from, to } = req.query;
    let dateFilter;
    if (from || to) {
      dateFilter = {};
      if (from) {
        const start = new Date(from);
        start.setHours(0, 0, 0, 0);
        dateFilter.gte = start;
      }
      if (to) {
        const end = new Date(to);
        end.setHours(23, 59, 59, 999);
        dateFilter.lte = end;
      }
    }
    const where = {
      ...(category ? { category } : {}),
      ...(dateFilter ? { expenseDate: dateFilter } : {}),
    };

    const expenses = await prisma.expense.findMany({
      where,
      include: { user: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: { expenseDate: "desc" },
    });

    let categories = EXPENSE_CATEGORIES;
    try {
      const dbCats = await prisma.expenseCategory.findMany({ where: { isActive: true } });
      categories = [...new Set([...EXPENSE_CATEGORIES, ...dbCats.map((c) => c.name)])];
    } catch (_) {
      /* ignore if table missing mid-migrate */
    }

    const total = expenses.reduce((s, e) => s + e.amount, 0);
    return res.status(200).json(
      formatResponse(200, "Expenses retrieved", { expenses, total, categories })
    );
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const createExpense = async (req, res) => {
  try {
    const { category, description, amount, expenseDate, paymentMethod, reference, notes } = req.body;
    if (!category?.trim()) return res.status(400).json(formatResponse(400, "Category is required"));
    const parsedAmount = parseFloat(amount);
    if (!parsedAmount || parsedAmount <= 0) {
      return res.status(400).json(formatResponse(400, "Valid amount is required"));
    }

    const expense = await prisma.expense.create({
      data: {
        category: category.trim(),
        description: description?.trim() || null,
        amount: parsedAmount,
        expenseDate: expenseDate ? new Date(expenseDate) : new Date(),
        paymentMethod: paymentMethod || null,
        reference: reference || null,
        notes: notes || null,
        userId: req.user?.id || null,
      },
    });
    return res.status(201).json(formatResponse(201, "Expense created", expense));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const canEditExpense = async (req, existing) => {
  if (!req.user?.id) return false;
  if (existing.userId && existing.userId === req.user.id) return true;
  const actor = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: { role: true },
  });
  return String(actor?.role || "").toLowerCase() === "admin";
};

const updateExpense = async (req, res) => {
  try {
    const existing = await prisma.expense.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json(formatResponse(404, "Expense not found"));

    if (!(await canEditExpense(req, existing))) {
      return res
        .status(403)
        .json(formatResponse(403, "Only an admin or the user who created this expense can edit it"));
    }

    const { category, description, amount, expenseDate, paymentMethod, reference, notes } = req.body;
    if (amount !== undefined) {
      const parsed = parseFloat(amount);
      if (!parsed || parsed <= 0) {
        return res.status(400).json(formatResponse(400, "Valid amount is required"));
      }
    }

    const expense = await prisma.expense.update({
      where: { id: req.params.id },
      data: {
        category: category !== undefined ? category.trim() : existing.category,
        description: description !== undefined ? description?.trim() || null : existing.description,
        amount: amount !== undefined ? parseFloat(amount) : existing.amount,
        expenseDate: expenseDate ? new Date(expenseDate) : existing.expenseDate,
        paymentMethod: paymentMethod !== undefined ? paymentMethod : existing.paymentMethod,
        reference: reference !== undefined ? reference : existing.reference,
        notes: notes !== undefined ? notes : existing.notes,
      },
      include: { user: { select: { id: true, firstName: true, lastName: true } } },
    });
    return res.status(200).json(formatResponse(200, "Expense updated", expense));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const deleteExpense = async (req, res) => {
  try {
    const existing = await prisma.expense.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json(formatResponse(404, "Expense not found"));

    if (!(await canEditExpense(req, existing))) {
      return res
        .status(403)
        .json(formatResponse(403, "Only an admin or the user who created this expense can delete it"));
    }

    await prisma.expense.delete({ where: { id: req.params.id } });
    return res.status(200).json(formatResponse(200, "Expense deleted"));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const getExpenseCategories = async (_req, res) => {
  try {
    const dbCats = await prisma.expenseCategory.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    });
    const names = [
      ...new Set([...EXPENSE_CATEGORIES, ...dbCats.map((c) => c.name)]),
    ];
    return res.status(200).json(formatResponse(200, "Categories", names));
  } catch (error) {
    return res.status(200).json(formatResponse(200, "Categories", EXPENSE_CATEGORIES));
  }
};

module.exports = {
  listExpenses,
  createExpense,
  updateExpense,
  deleteExpense,
  getExpenseCategories,
  EXPENSE_CATEGORIES,
};
