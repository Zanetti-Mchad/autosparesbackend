const { formatResponse, makeCrud, prisma } = require("./_helpers");

const stores = makeCrud("store", {
  createFields: ["name", "code", "address", "phone", "isActive", "isDefault"],
  required: ["name"],
  defaultOrder: { name: "asc" },
});

const brands = makeCrud("brand", {
  createFields: ["name", "isActive"],
  required: ["name"],
  defaultOrder: { name: "asc" },
});

const productUnits = makeCrud("productUnit", {
  createFields: ["name", "abbreviation", "isActive"],
  required: ["name"],
  defaultOrder: { name: "asc" },
});

const paymentMethods = makeCrud("paymentMethod", {
  createFields: ["name", "type", "accountNumber", "isActive"],
  required: ["name"],
  defaultOrder: { name: "asc" },
});

const taxRates = makeCrud("taxRate", {
  createFields: ["name", "rate", "isActive"],
  required: ["name", "rate"],
  defaultOrder: { name: "asc" },
  transformCreate: (data) => ({ ...data, rate: parseFloat(data.rate) }),
});

const canManageExpenseCategory = async (req, existing) => {
  if (!req.user?.id) return false;
  if (existing.userId && existing.userId === req.user.id) return true;
  const actor = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: { role: true },
  });
  return String(actor?.role || "").toLowerCase() === "admin";
};

const expenseCategories = {
  list: async (_req, res) => {
    try {
      const rows = await prisma.expenseCategory.findMany({
        include: { user: { select: { id: true, firstName: true, lastName: true } } },
        orderBy: { name: "asc" },
      });
      return res.status(200).json(formatResponse(200, "expenseCategory list", rows));
    } catch (error) {
      return res.status(500).json(formatResponse(500, error.message));
    }
  },

  create: async (req, res) => {
    try {
      const name = req.body?.name?.trim();
      if (!name) return res.status(400).json(formatResponse(400, "name is required"));
      const row = await prisma.expenseCategory.create({
        data: {
          name,
          description: req.body?.description?.trim() || null,
          isActive: req.body?.isActive !== undefined ? Boolean(req.body.isActive) : true,
          userId: req.user?.id || null,
        },
        include: { user: { select: { id: true, firstName: true, lastName: true } } },
      });
      return res.status(201).json(formatResponse(201, "expenseCategory created", row));
    } catch (error) {
      return res.status(500).json(formatResponse(500, error.message));
    }
  },

  update: async (req, res) => {
    try {
      const existing = await prisma.expenseCategory.findUnique({ where: { id: req.params.id } });
      if (!existing) return res.status(404).json(formatResponse(404, "Not found"));
      if (!(await canManageExpenseCategory(req, existing))) {
        return res
          .status(403)
          .json(formatResponse(403, "Only an admin or the user who created this category can edit it"));
      }

      const data = {};
      if (req.body.name !== undefined) {
        const name = String(req.body.name).trim();
        if (!name) return res.status(400).json(formatResponse(400, "name is required"));
        data.name = name;
      }
      if (req.body.description !== undefined) {
        data.description = req.body.description?.trim() || null;
      }
      if (req.body.isActive !== undefined) {
        data.isActive = Boolean(req.body.isActive);
      }

      const row = await prisma.expenseCategory.update({
        where: { id: req.params.id },
        data,
        include: { user: { select: { id: true, firstName: true, lastName: true } } },
      });
      return res.status(200).json(formatResponse(200, "expenseCategory updated", row));
    } catch (error) {
      return res.status(500).json(formatResponse(500, error.message));
    }
  },

  remove: async (req, res) => {
    try {
      const existing = await prisma.expenseCategory.findUnique({ where: { id: req.params.id } });
      if (!existing) return res.status(404).json(formatResponse(404, "Not found"));
      if (!(await canManageExpenseCategory(req, existing))) {
        return res
          .status(403)
          .json(formatResponse(403, "Only an admin or the user who created this category can delete it"));
      }
      await prisma.expenseCategory.delete({ where: { id: req.params.id } });
      return res.status(200).json(formatResponse(200, "expenseCategory deleted"));
    } catch (error) {
      return res.status(500).json(formatResponse(500, error.message));
    }
  },
};

const serviceCategories = makeCrud("serviceCategory", {
  createFields: ["name", "isActive"],
  required: ["name"],
  defaultOrder: { name: "asc" },
});

const services = makeCrud("service", {
  createFields: ["name", "description", "price", "categoryId", "isActive"],
  required: ["name"],
  include: { category: true },
  defaultOrder: { name: "asc" },
  transformCreate: (data) => ({
    ...data,
    price: data.price !== undefined ? parseFloat(data.price) : 0,
    categoryId: data.categoryId || null,
  }),
});

const listPriceChanges = async (_req, res) => {
  try {
    const rows = await prisma.priceChange.findMany({
      include: {
        inventory: { select: { id: true, name: true, price: true } },
        user: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { effectiveAt: "desc" },
      take: 200,
    });
    return res.status(200).json(formatResponse(200, "Price changes", rows));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const createPriceChange = async (req, res) => {
  try {
    const { inventoryId, newPrice, reason, effectiveAt } = req.body;
    if (!inventoryId) return res.status(400).json(formatResponse(400, "inventoryId is required"));
    const parsed = parseFloat(newPrice);
    if (!parsed && parsed !== 0) return res.status(400).json(formatResponse(400, "newPrice is required"));

    const item = await prisma.inventory.findUnique({ where: { id: inventoryId } });
    if (!item) return res.status(404).json(formatResponse(404, "Product not found"));

    const [change] = await prisma.$transaction([
      prisma.priceChange.create({
        data: {
          inventoryId,
          oldPrice: item.price,
          newPrice: parsed,
          reason: reason || null,
          userId: req.user?.id || null,
          effectiveAt: effectiveAt ? new Date(effectiveAt) : new Date(),
        },
        include: {
          inventory: { select: { id: true, name: true, price: true } },
          user: { select: { id: true, firstName: true, lastName: true } },
        },
      }),
      prisma.inventory.update({ where: { id: inventoryId }, data: { price: parsed } }),
    ]);

    return res.status(201).json(formatResponse(201, "Price updated", change));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

module.exports = {
  stores,
  brands,
  productUnits,
  paymentMethods,
  taxRates,
  expenseCategories,
  serviceCategories,
  services,
  listPriceChanges,
  createPriceChange,
};
