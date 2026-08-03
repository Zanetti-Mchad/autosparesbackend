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

const expenseCategories = makeCrud("expenseCategory", {
  createFields: ["name", "isActive"],
  required: ["name"],
  defaultOrder: { name: "asc" },
});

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
