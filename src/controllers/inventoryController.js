const prisma = require("../config/prisma");

// Helper function to format response
const formatResponse = (statusCode, message, data = null) => ({
  status: {
    returnCode: statusCode,
    returnMessage: message
  },
  ...(data && { data })
});

// ==================== CATEGORY OPERATIONS ====================

// Get all categories
const getCategories = async (req, res) => {
  try {
    const { isActive = 'true' } = req.query;
    const categories = await prisma.category.findMany({
      where: {
        isActive: isActive === 'true',
      },
      orderBy: { name: 'asc' },
    });

    return res.status(200).json(
      formatResponse(200, 'Categories retrieved successfully', categories)
    );
  } catch (error) {
    console.error('Error fetching categories:', error);
    return res.status(500).json(
      formatResponse(500, 'Failed to fetch categories', { error: error.message })
    );
  }
};

// Create a new category
const createCategory = async (req, res) => {
  try {
    const { name } = req.body;

    // Validate required fields
    if (!name || !name.trim()) {
      return res.status(400).json(
        formatResponse(400, 'Category name is required')
      );
    }

    // Check if category name already exists
    const existingCategory = await prisma.category.findFirst({
      where: { 
        name: { equals: name.trim() }
      },
    });

    if (existingCategory) {
      return res.status(400).json(
        formatResponse(400, 'Category with this name already exists')
      );
    }

    const newCategory = await prisma.category.create({
      data: {
        name: name.trim(),
        isActive: true,
      },
    });

    return res.status(201).json(
      formatResponse(201, 'Category created successfully', newCategory)
    );
  } catch (error) {
    console.error('Error creating category:', error);
    return res.status(500).json(
      formatResponse(500, 'Failed to create category', { error: error.message })
    );
  }
};

// Update a category
const updateCategory = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, isActive } = req.body;

    // Check if category exists
    const existingCategory = await prisma.category.findUnique({
      where: { id },
    });

    if (!existingCategory) {
      return res.status(404).json(
        formatResponse(404, 'Category not found')
      );
    }

    // Check if category name is being changed and if the new name already exists
    if (name && name.trim() !== existingCategory.name) {
      const nameExists = await prisma.category.findFirst({
        where: { 
          name: { equals: name.trim() },
          id: { not: id }
        },
      });

      if (nameExists) {
        return res.status(400).json(
          formatResponse(400, 'Category with this name already exists')
        );
      }
    }

    const updatedCategory = await prisma.category.update({
      where: { id },
      data: {
        name: name ? name.trim() : existingCategory.name,
        isActive: isActive !== undefined ? isActive : existingCategory.isActive,
      },
    });

    return res.status(200).json(
      formatResponse(200, 'Category updated successfully', updatedCategory)
    );
  } catch (error) {
    console.error('Error updating category:', error);
    return res.status(500).json(
      formatResponse(500, 'Failed to update category', { error: error.message })
    );
  }
};

// Delete a category (hard delete)
const deleteCategory = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if category exists
    const existingCategory = await prisma.category.findUnique({
      where: { id },
      include: { items: { take: 1 } }, // Check if category has items
    });

    if (!existingCategory) {
      return res.status(404).json(
        formatResponse(404, 'Category not found')
      );
    }

    // Check if category has items
    if (existingCategory.items.length > 0) {
      return res.status(400).json(
        formatResponse(400, 'Cannot delete category with associated inventory items')
      );
    }

    // Hard delete - permanently remove from database
    await prisma.category.delete({
      where: { id },
    });

    return res.status(200).json(
      formatResponse(200, 'Category deleted successfully')
    );
  } catch (error) {
    console.error('Error deleting category:', error);
    return res.status(500).json(
      formatResponse(500, 'Failed to delete category', { error: error.message })
    );
  }
};

// ==================== INVENTORY OPERATIONS ====================

// Get all inventory items with pagination and filtering
const getInventory = async (req, res) => {
  try {
    const { page = 1, limit = 10, search = '', category = '' } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const where = {
      isActive: true,
    };

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
        { sku: { contains: search, mode: 'insensitive' } },
        { barcode: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (category) {
      where.categoryId = category;
    }

    const [items, total] = await Promise.all([
      prisma.inventory.findMany({
        where,
        include: {
          category: {
            select: {
              id: true,
              name: true,
            },
          },
          brand: {
            select: {
              id: true,
              name: true,
            },
          },
        },
        skip,
        take: parseInt(limit),
        orderBy: { name: 'asc' },
      }),
      prisma.inventory.count({ where }),
    ]);

    return res.status(200).json(
      formatResponse(200, 'Inventory items retrieved successfully', {
        items,
        pagination: {
          total,
          page: parseInt(page),
          limit: parseInt(limit),
          totalPages: Math.ceil(total / limit)
        }
      })
    );
  } catch (error) {
    console.error('Error fetching inventory:', error);
    return res.status(500).json(
      formatResponse(500, 'Failed to fetch inventory', { error: error.message })
    );
  }
};

// Get single inventory item by ID
const getInventoryItem = async (req, res) => {
  try {
    const { id } = req.params;
    const item = await prisma.inventory.findUnique({
      where: { id },
      include: {
        category: true,
        restocks: {
          orderBy: { restockDate: 'desc' },
          take: 10,
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
              },
            },
          },
        },
      },
    });

    if (!item) {
      return res.status(404).json(
        formatResponse(404, 'Inventory item not found')
      );
    }

    return res.status(200).json(
      formatResponse(200, 'Inventory item retrieved successfully', item)
    );
  } catch (error) {
    console.error('Error fetching inventory item:', error);
    return res.status(500).json(
      formatResponse(500, 'Failed to fetch inventory item', { error: error.message })
    );
  }
};

// Create new inventory item
const createInventoryItem = async (req, res) => {
  try {
    const {
      name,
      description,
      price,
      category, // This will be the category name from the form
      categoryId, // This will be the category ID if provided
      size,
      stock, // This is the quantity from the form
      quantity = stock, // Fallback to stock if quantity not provided
      photo,
      costPrice,
      sku,
      barcode,
      minStock,
      maxStock,
      color,
      weight,
      weightBand,
      grade,
      batchNumber,
      expiryDate,
      cutType,
      kind,
      unit,
      brandId,
    } = req.body;

    // Validate required fields
    if (!name || !name.trim()) {
      return res.status(400).json(
        formatResponse(400, 'Product name is required')
      );
    }

    if (!price || isNaN(parseFloat(price)) || parseFloat(price) < 0) {
      return res.status(400).json(
        formatResponse(400, 'Valid price is required')
      );
    }

    // Handle category - either by ID or by name
    let finalCategoryId = categoryId;
    
    if (!finalCategoryId && category) {
      // Find category by name
      const foundCategory = await prisma.category.findFirst({
        where: { 
          name: { equals: category.trim() },
          isActive: true
        },
      });
      
      if (foundCategory) {
        finalCategoryId = foundCategory.id;
      } else {
        // Create new category if it doesn't exist
        const newCategory = await prisma.category.create({
          data: {
            name: category.trim(),
            isActive: true,
          },
        });
        finalCategoryId = newCategory.id;
      }
    }

    if (!finalCategoryId) {
      return res.status(400).json(
        formatResponse(400, 'Category is required')
      );
    }

    // Check if category exists
    const categoryExists = await prisma.category.findUnique({
      where: { id: finalCategoryId },
    });

    if (!categoryExists) {
      return res.status(400).json(
        formatResponse(400, 'Category not found')
      );
    }

    let finalBrandId = brandId || null;
    if (finalBrandId) {
      const brandExists = await prisma.brand.findUnique({ where: { id: finalBrandId } });
      if (!brandExists) {
        return res.status(400).json(formatResponse(400, "Brand not found"));
      }
    }

    const newItem = await prisma.inventory.create({
      data: {
        name: name.trim(),
        description: description?.trim() || null,
        price: parseFloat(price),
        costPrice: costPrice ? parseFloat(costPrice) : null,
        sku: sku?.trim() || null,
        barcode: barcode?.trim() || null,
        quantity: parseInt(quantity || stock || 0, 10),
        minStock: minStock ? parseInt(minStock, 10) : null,
        maxStock: maxStock ? parseInt(maxStock, 10) : null,
        size: size?.trim() || null,
        color: color?.trim() || null,
        weight: weight ? parseFloat(weight) : null,
        weightBand: weightBand?.trim() || null,
        grade: grade?.trim() || null,
        batchNumber: batchNumber?.trim() || null,
        expiryDate: expiryDate ? new Date(expiryDate) : null,
        cutType: cutType?.trim() || null,
        kind: kind || "product",
        unit: unit?.trim() || null,
        photo: photo?.trim() || null,
        categoryId: finalCategoryId,
        brandId: finalBrandId,
        isActive: true,
      },
    });

    // Fetch the created item with category information
    const createdItem = await prisma.inventory.findUnique({
      where: { id: newItem.id },
      include: {
        category: {
          select: {
            id: true,
            name: true,
          },
        },
        brand: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    return res.status(201).json(
      formatResponse(201, 'Inventory item created successfully', createdItem)
    );
  } catch (error) {
    console.error('Error creating inventory item:', error);
    return res.status(500).json(
      formatResponse(500, 'Failed to create inventory item', { error: error.message })
    );
  }
};

/**
 * Bulk create inventory products from Excel import.
 * Body: { items: [{ name, category, price, costPrice?, stock?, sku?, barcode?, brand?, unit?, kind?, ... }] }
 */
const createInventoryBulk = async (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : null;
    if (!items || items.length === 0) {
      return res.status(400).json(formatResponse(400, "items array is required and must not be empty"));
    }
    if (items.length > 500) {
      return res.status(400).json(formatResponse(400, "Maximum 500 rows per upload"));
    }

    const [categories, brands, units] = await Promise.all([
      prisma.category.findMany({ where: { isActive: true }, select: { id: true, name: true } }),
      prisma.brand.findMany({ where: { isActive: true }, select: { id: true, name: true } }),
      prisma.productUnit.findMany({ where: { isActive: true }, select: { id: true, name: true, abbreviation: true } }),
    ]);

    const categoryByName = new Map(
      categories.map((c) => [String(c.name).trim().toLowerCase(), c])
    );
    const brandByName = new Map(
      brands.map((b) => [String(b.name).trim().toLowerCase(), b])
    );
    const unitByKey = new Map();
    for (const u of units) {
      unitByKey.set(String(u.name).trim().toLowerCase(), u);
      if (u.abbreviation) {
        unitByKey.set(String(u.abbreviation).trim().toLowerCase(), u);
      }
    }

    const existingSkus = new Set(
      (
        await prisma.inventory.findMany({
          where: { sku: { not: null }, deletedAt: null },
          select: { sku: true },
        })
      )
        .map((i) => String(i.sku).trim().toLowerCase())
        .filter(Boolean)
    );

    const results = [];
    let successCount = 0;
    let failCount = 0;

    for (let index = 0; index < items.length; index++) {
      const row = items[index] || {};
      const rowNum = index + 1;
      try {
        const name = row.name != null ? String(row.name).trim() : "";
        if (!name) throw new Error("Product name is required");

        const price = parseFloat(row.price);
        if (!Number.isFinite(price) || price < 0) {
          throw new Error("Valid selling price is required");
        }

        const categoryName = row.category != null ? String(row.category).trim() : "";
        if (!categoryName) throw new Error("Category is required");

        let category = categoryByName.get(categoryName.toLowerCase());
        if (!category) {
          category = await prisma.category.create({
            data: { name: categoryName, isActive: true },
          });
          categoryByName.set(categoryName.toLowerCase(), category);
        }

        let brandId = null;
        if (row.brandId) {
          brandId = String(row.brandId);
        } else if (row.brand && String(row.brand).trim()) {
          const brand = brandByName.get(String(row.brand).trim().toLowerCase());
          if (!brand) throw new Error(`Brand not found: ${row.brand}`);
          brandId = brand.id;
        }

        let unitValue = null;
        if (row.unit != null && String(row.unit).trim()) {
          const u = unitByKey.get(String(row.unit).trim().toLowerCase());
          unitValue = u ? u.abbreviation || u.name : String(row.unit).trim();
        }

        const sku = row.sku != null && String(row.sku).trim() ? String(row.sku).trim() : null;
        if (sku) {
          const skuKey = sku.toLowerCase();
          if (existingSkus.has(skuKey)) {
            throw new Error(`SKU already exists: ${sku}`);
          }
        }

        const stock = parseInt(row.stock ?? row.quantity ?? 0, 10);
        if (!Number.isFinite(stock) || stock < 0) {
          throw new Error("Stock must be a non-negative integer");
        }

        const minStock =
          row.minStock != null && row.minStock !== ""
            ? parseInt(row.minStock, 10)
            : null;
        if (minStock != null && (!Number.isFinite(minStock) || minStock < 0)) {
          throw new Error("Min stock must be a non-negative integer");
        }

        const costPrice =
          row.costPrice != null && row.costPrice !== ""
            ? parseFloat(row.costPrice)
            : null;
        if (costPrice != null && (!Number.isFinite(costPrice) || costPrice < 0)) {
          throw new Error("Cost price must be a non-negative number");
        }

        const weight =
          row.weight != null && row.weight !== "" ? parseFloat(row.weight) : null;
        if (weight != null && !Number.isFinite(weight)) {
          throw new Error("Weight must be a number");
        }

        const kind = row.kind != null && String(row.kind).trim()
          ? String(row.kind).trim().toLowerCase()
          : "product";
        const allowedKinds = new Set(["product", "packaging", "material", "other"]);
        if (!allowedKinds.has(kind)) {
          throw new Error("Kind must be product, packaging, material, or other");
        }

        const newItem = await prisma.inventory.create({
          data: {
            name,
            description:
              row.description != null && String(row.description).trim()
                ? String(row.description).trim()
                : null,
            price,
            costPrice,
            sku,
            barcode:
              row.barcode != null && String(row.barcode).trim()
                ? String(row.barcode).trim()
                : null,
            quantity: stock,
            minStock,
            size:
              row.size != null && String(row.size).trim()
                ? String(row.size).trim()
                : row.weightBand != null && String(row.weightBand).trim()
                  ? String(row.weightBand).trim()
                  : null,
            weight,
            weightBand:
              row.weightBand != null && String(row.weightBand).trim()
                ? String(row.weightBand).trim()
                : null,
            grade:
              row.grade != null && String(row.grade).trim()
                ? String(row.grade).trim()
                : null,
            batchNumber:
              row.batchNumber != null && String(row.batchNumber).trim()
                ? String(row.batchNumber).trim()
                : null,
            expiryDate: row.expiryDate ? new Date(row.expiryDate) : null,
            cutType:
              row.cutType != null && String(row.cutType).trim()
                ? String(row.cutType).trim()
                : null,
            kind,
            unit: unitValue,
            categoryId: category.id,
            brandId,
            isActive: true,
          },
        });

        if (sku) existingSkus.add(sku.toLowerCase());

        successCount += 1;
        results.push({
          row: rowNum,
          ok: true,
          id: newItem.id,
          name: newItem.name,
          sku: newItem.sku,
          stock: newItem.quantity,
        });
      } catch (err) {
        failCount += 1;
        let message = err.message || "Failed";
        if (err.code === "P2002") {
          const field = err.meta?.target?.[0] || "field";
          message = `A product with this ${field} already exists`;
        }
        results.push({
          row: rowNum,
          ok: false,
          error: message,
          name: row.name || null,
          sku: row.sku || null,
        });
      }
    }

    const statusCode = successCount > 0 ? 200 : 400;
    return res.status(statusCode).json(
      formatResponse(statusCode, `Bulk create: ${successCount} succeeded, ${failCount} failed`, {
        successCount,
        failCount,
        results,
      })
    );
  } catch (error) {
    console.error("Error bulk creating inventory:", error);
    return res.status(500).json(formatResponse(500, error.message));
  }
};

// Update inventory item
const updateInventoryItem = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      name,
      description,
      price,
      categoryId,
      size,
      quantity,
      photo,
      costPrice,
      sku,
      barcode,
      minStock,
      maxStock,
      color,
      weight,
      weightBand,
      grade,
      batchNumber,
      expiryDate,
      cutType,
      kind,
      unit,
      brandId,
      isActive
    } = req.body;

    // Check if item exists
    const existingItem = await prisma.inventory.findUnique({
      where: { id },
    });

    if (!existingItem) {
      return res.status(404).json(
        formatResponse(404, 'Inventory item not found')
      );
    }

    // Check if category exists if provided
    if (categoryId) {
      const category = await prisma.category.findUnique({
        where: { id: categoryId },
      });

      if (!category) {
        return res.status(400).json(
          formatResponse(400, 'Category not found')
        );
      }
    }

    if (brandId) {
      const brand = await prisma.brand.findUnique({ where: { id: brandId } });
      if (!brand) {
        return res.status(400).json(formatResponse(400, "Brand not found"));
      }
    }

    const updatedItem = await prisma.inventory.update({
      where: { id },
      data: {
        name: name || existingItem.name,
        description: description !== undefined ? description : existingItem.description,
        price: price !== undefined ? parseFloat(price) : existingItem.price,
        costPrice: costPrice !== undefined ? parseFloat(costPrice) : existingItem.costPrice,
        sku: sku !== undefined ? sku : existingItem.sku,
        barcode: barcode !== undefined ? barcode : existingItem.barcode,
        quantity: quantity !== undefined ? parseInt(quantity, 10) : existingItem.quantity,
        minStock: minStock !== undefined ? parseInt(minStock, 10) : existingItem.minStock,
        maxStock: maxStock !== undefined ? parseInt(maxStock, 10) : existingItem.maxStock,
        size: size !== undefined ? size : existingItem.size,
        color: color !== undefined ? color : existingItem.color,
        weight: weight !== undefined ? parseFloat(weight) : existingItem.weight,
        weightBand: weightBand !== undefined ? weightBand : existingItem.weightBand,
        grade: grade !== undefined ? grade : existingItem.grade,
        batchNumber: batchNumber !== undefined ? batchNumber : existingItem.batchNumber,
        expiryDate: expiryDate !== undefined ? (expiryDate ? new Date(expiryDate) : null) : existingItem.expiryDate,
        cutType: cutType !== undefined ? cutType : existingItem.cutType,
        kind: kind !== undefined ? kind : existingItem.kind,
        unit: unit !== undefined ? unit : existingItem.unit,
        photo: photo !== undefined ? photo : existingItem.photo,
        categoryId: categoryId || existingItem.categoryId,
        brandId: brandId !== undefined ? (brandId || null) : existingItem.brandId,
        isActive: isActive !== undefined ? isActive : existingItem.isActive,
      },
      include: {
        category: { select: { id: true, name: true } },
        brand: { select: { id: true, name: true } },
      },
    });

    return res.status(200).json(
      formatResponse(200, 'Inventory item updated successfully', updatedItem)
    );
  } catch (error) {
    console.error('Error updating inventory item:', error);
    return res.status(500).json(
      formatResponse(500, 'Failed to update inventory item', { error: error.message })
    );
  }
};

// Delete inventory item (hard delete)
const deleteInventoryItem = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if item exists
    const existingItem = await prisma.inventory.findUnique({
      where: { id },
    });

    if (!existingItem) {
      return res.status(404).json(
        formatResponse(404, 'Inventory item not found')
      );
    }

    // Hard delete - permanently remove from database
    await prisma.inventory.delete({
      where: { id },
    });

    return res.status(200).json(
      formatResponse(200, 'Inventory item deleted successfully')
    );
  } catch (error) {
    console.error('Error deleting inventory item:', error);
    return res.status(500).json(
      formatResponse(500, 'Failed to delete inventory item', { error: error.message })
    );
  }
};

// Restock inventory (supports multiple batches with different unit costs, dates, suppliers, and notes)
const restockInventory = async (req, res) => {
  try {
    const { inventoryId, userId } = req.body;
    let { batches, quantity, unitCost, supplier, notes, restockDate } = req.body;

    // If single-entry fields are provided, convert to batches array
    if (!Array.isArray(batches) || batches.length === 0) {
      if (quantity === undefined || unitCost === undefined) {
        return res.status(400).json(
          formatResponse(400, 'Provide either batches[] or both quantity and unitCost')
        );
      }

      batches = [{
        quantity: parseInt(quantity, 10),
        unitCost: parseFloat(unitCost),
        supplier: supplier || null,
        notes: notes || null,
        restockDate: restockDate || null,
      }];
    }

    // Check if inventory item exists
    const inventoryItem = await prisma.inventory.findUnique({
      where: { id: inventoryId },
      include: { restocks: true },
    });

    if (!inventoryItem) {
      return res.status(404).json(
        formatResponse(404, 'Inventory item not found')
      );
    }

    // Check if user exists
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      return res.status(404).json(
        formatResponse(404, 'User not found')
      );
    }

    // Normalize and validate batches
    const normalizedBatches = batches.map((b) => ({
      quantity: parseInt(b.quantity, 10),
      unitCost: parseFloat(b.unitCost),
      supplier: b.supplier ? String(b.supplier) : null,
      notes: b.notes ? String(b.notes) : null,
      restockDate: b.restockDate ? new Date(b.restockDate) : new Date(),
    })).filter((b) => Number.isInteger(b.quantity) && !Number.isNaN(b.unitCost));

    if (normalizedBatches.length === 0) {
      return res.status(400).json(
        formatResponse(400, 'No valid batches provided')
      );
    }

    const netQuantity = normalizedBatches.reduce((sum, b) => sum + b.quantity, 0);

    // Transaction: create many restocks and update quantity
    const result = await prisma.$transaction(async (tx) => {
      const createdRestocks = await Promise.all(
        normalizedBatches.map((b) =>
          tx.restock.create({
            data: {
              inventoryId,
              quantity: b.quantity,
              unitCost: b.unitCost,
              totalCost: Math.abs(b.quantity) * b.unitCost,
              supplier: b.supplier,
              notes: b.notes,
              userId,
              restockDate: b.restockDate,
            },
          })
        )
      );

      const updatedItem = await tx.inventory.update({
        where: { id: inventoryId },
        data: {
          quantity: { increment: netQuantity },
        },
      });

      // Update weighted average costPrice for positive quantities only
      const existingPositive = inventoryItem.restocks.filter(r => r.quantity > 0);
      const existingQty = existingPositive.reduce((s, r) => s + r.quantity, 0);
      const existingCost = existingPositive.reduce((s, r) => s + r.quantity * r.unitCost, 0);

      const addedPositive = normalizedBatches.filter(b => b.quantity > 0);
      const addedQty = addedPositive.reduce((s, b) => s + b.quantity, 0);
      const addedCost = addedPositive.reduce((s, b) => s + b.quantity * b.unitCost, 0);

      const totalQty = existingQty + addedQty;
      const totalCost = existingCost + addedCost;
      const newAvgCost = totalQty > 0 ? totalCost / totalQty : inventoryItem.costPrice || 0;

      const updatedWithCost = await tx.inventory.update({
        where: { id: inventoryId },
        data: { costPrice: newAvgCost },
      });

      return { createdRestocks, updatedItem: updatedWithCost };
    });

    return res.status(201).json(
      formatResponse(201, 'Inventory restocked successfully', result)
    );
  } catch (error) {
    console.error('Error restocking inventory:', error);
    return res.status(500).json(
      formatResponse(500, 'Failed to restock inventory', { error: error.message })
    );
  }
};

// Get inventory statistics
const getInventoryStats = async (req, res) => {
  try {
    const [totalItems, totalValue, lowStockItems, outOfStockItems] = await Promise.all([
      // Total number of active inventory items
      prisma.inventory.count({
        where: { isActive: true },
      }),
      // Total inventory value (sum of price * quantity for all items)
      prisma.inventory.aggregate({
        where: { isActive: true },
        _sum: {
          price: true,
        },
      }),
      // Count of low stock items (quantity <= minStock)
      prisma.inventory.count({
        where: {
          isActive: true,
          minStock: { not: null },
          quantity: { lte: prisma.inventory.fields.minStock },
        },
      }),
      // Count of out of stock items (quantity = 0)
      prisma.inventory.count({
        where: { isActive: true, quantity: 0 },
      }),
    ]);

    return res.status(200).json(
      formatResponse(200, 'Inventory statistics retrieved successfully', {
        totalItems,
        totalValue: totalValue._sum.price || 0,
        lowStockItems,
        outOfStockItems,
      })
    );
  } catch (error) {
    console.error('Error fetching inventory stats:', error);
    return res.status(500).json(
      formatResponse(500, 'Failed to fetch inventory statistics', { error: error.message })
    );
  }
};

// Get stock alerts (low stock items)
const getStockAlerts = async (req, res) => {
  try {
    const items = await prisma.inventory.findMany({
      where: { isActive: true, deletedAt: null },
      include: { category: { select: { name: true } } },
      orderBy: { quantity: 'asc' },
    });

    const stockAlerts = items.filter((item) => item.quantity <= (item.minStock ?? 0)).slice(0, 20);

    const alerts = stockAlerts.map(item => ({
      id: item.id,
      name: item.name,
      category: item.category?.name,
      quantity: item.quantity,
      minQuantity: item.minStock,
      sellingPrice: item.price,
      status: 'LOW_STOCK'
    }));

    return res.status(200).json(formatResponse(200, 'Stock alerts retrieved successfully', {
      alerts,
      totalAlerts: alerts.length
    }));
  } catch (error) {
    console.error('Error fetching stock alerts:', error);
    return res.status(500).json(
      formatResponse(500, 'Failed to fetch stock alerts', { error: error.message })
    );
  }
};

// Lookup by barcode or SKU (POS scanner)
const lookupByBarcode = async (req, res) => {
  try {
    const code = (req.params.code || '').trim();
    if (!code) return res.status(400).json(formatResponse(400, 'Barcode is required'));

    const item = await prisma.inventory.findFirst({
      where: {
        deletedAt: null,
        isActive: true,
        OR: [
          { barcode: code },
          { sku: code },
        ],
      },
      include: { category: { select: { id: true, name: true } } },
    });

    if (!item) return res.status(404).json(formatResponse(404, 'Product not found'));
    return res.status(200).json(formatResponse(200, 'Product found', item));
  } catch (error) {
    return res.status(500).json(formatResponse(500, error.message));
  }
};

module.exports = {
  // Category Operations (First as requested)
  getCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  
  // Inventory CRUD Operations
  getInventory,
  getInventoryItem,
  createInventoryItem,
  createInventoryBulk,
  updateInventoryItem,
  deleteInventoryItem,
  
  // Inventory Management
  restockInventory,
  getInventoryStats,
  getStockAlerts,
  lookupByBarcode,
};
