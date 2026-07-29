const prisma = require("../config/prisma");

const formatResponse = (statusCode, message, data = null) => ({
  status: { returnCode: statusCode, returnMessage: message },
  ...(data && { data }),
});

const listSuppliers = async (req, res) => {
  try {
    const { q, isActive = "true" } = req.query;
    const where = {
      deletedAt: null,
      ...(isActive !== "all" ? { isActive: isActive === "true" } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { contactPerson: { contains: q, mode: "insensitive" } },
              { phone: { contains: q } },
            ],
          }
        : {}),
    };

    const suppliers = await prisma.supplier.findMany({
      where,
      include: {
        _count: { select: { purchases: true } },
      },
      orderBy: { name: "asc" },
    });

    return res.status(200).json(formatResponse(200, "Suppliers retrieved", suppliers));
  } catch (error) {
    console.error("listSuppliers:", error);
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const getSupplier = async (req, res) => {
  try {
    const supplier = await prisma.supplier.findFirst({
      where: { id: req.params.id, deletedAt: null },
      include: {
        purchases: {
          orderBy: { purchaseDate: "desc" },
          take: 50,
          include: { items: true },
        },
      },
    });
    if (!supplier) return res.status(404).json(formatResponse(404, "Supplier not found"));
    return res.status(200).json(formatResponse(200, "Supplier retrieved", supplier));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const createSupplier = async (req, res) => {
  try {
    const { name, contactPerson, phone, email, address, productsSupplied, notes } = req.body;
    if (!name?.trim()) return res.status(400).json(formatResponse(400, "Supplier name is required"));

    const supplier = await prisma.supplier.create({
      data: {
        name: name.trim(),
        contactPerson: contactPerson?.trim() || null,
        phone: phone?.trim() || null,
        email: email?.trim() || null,
        address: address?.trim() || null,
        productsSupplied: productsSupplied?.trim() || null,
        notes: notes?.trim() || null,
      },
    });
    return res.status(201).json(formatResponse(201, "Supplier created", supplier));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const updateSupplier = async (req, res) => {
  try {
    const existing = await prisma.supplier.findFirst({
      where: { id: req.params.id, deletedAt: null },
    });
    if (!existing) return res.status(404).json(formatResponse(404, "Supplier not found"));

    const {
      name,
      contactPerson,
      phone,
      email,
      address,
      productsSupplied,
      notes,
      isActive,
      amountOwed,
    } = req.body;

    const supplier = await prisma.supplier.update({
      where: { id: req.params.id },
      data: {
        name: name !== undefined ? name.trim() : existing.name,
        contactPerson: contactPerson !== undefined ? contactPerson?.trim() || null : existing.contactPerson,
        phone: phone !== undefined ? phone?.trim() || null : existing.phone,
        email: email !== undefined ? email?.trim() || null : existing.email,
        address: address !== undefined ? address?.trim() || null : existing.address,
        productsSupplied:
          productsSupplied !== undefined ? productsSupplied?.trim() || null : existing.productsSupplied,
        notes: notes !== undefined ? notes?.trim() || null : existing.notes,
        isActive: isActive !== undefined ? !!isActive : existing.isActive,
        amountOwed: amountOwed !== undefined ? parseFloat(amountOwed) : existing.amountOwed,
      },
    });
    return res.status(200).json(formatResponse(200, "Supplier updated", supplier));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

const deleteSupplier = async (req, res) => {
  try {
    const existing = await prisma.supplier.findFirst({
      where: { id: req.params.id, deletedAt: null },
    });
    if (!existing) return res.status(404).json(formatResponse(404, "Supplier not found"));

    await prisma.supplier.update({
      where: { id: req.params.id },
      data: { deletedAt: new Date(), isActive: false },
    });
    return res.status(200).json(formatResponse(200, "Supplier deleted"));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

module.exports = {
  listSuppliers,
  getSupplier,
  createSupplier,
  updateSupplier,
  deleteSupplier,
};
