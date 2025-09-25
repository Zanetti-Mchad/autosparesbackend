const prisma = require("../config/prisma");

const formatResponse = (statusCode, message, data = null) => ({
  status: { returnCode: statusCode, returnMessage: message },
  ...(data && { data })
});

// Generate custom quote number: QUO/YYMMDD/001
const generateQuoteNumber = async () => {
  const now = new Date();
  const year = now.getFullYear().toString().slice(-2); // 25
  const month = (now.getMonth() + 1).toString().padStart(2, '0'); // 01
  const day = now.getDate().toString().padStart(2, '0'); // 12
  const dateStr = `${year}${month}${day}`;
  const prefix = `QUO/${dateStr}/`;

  // Find the last quote for today
  const lastQuote = await prisma.quote.findFirst({
    where: {
      quoteNumber: {
        startsWith: prefix
      }
    },
    orderBy: {
      quoteNumber: 'desc'
    }
  });

  let nextNumber = 1;
  if (lastQuote) {
    const lastNumber = parseInt(lastQuote.quoteNumber.split('/').pop());
    nextNumber = lastNumber + 1;
  }

  return `${prefix}${nextNumber.toString().padStart(3, '0')}`;
};

// Create a new quote
const createQuote = async (req, res) => {
  try {
    const {
      customerId,
      customer,
      items,
      subtotal,
      vatAmount,
      total,
      includeVat = false,
      vatRate = 0.18,
      validUntil = 30,
      notes,
      terms,
      status = 'Draft'
    } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json(formatResponse(400, 'Quote items are required'));
    }

    // Validate required customer information
    if (!customer || !customer.name || !customer.email || !customer.phone) {
      return res.status(400).json(formatResponse(400, 'Customer information is required'));
    }

    // Generate quote number using backend logic (ignore frontend quoteNumber)
    const quoteNumber = await generateQuoteNumber();

    // Create quote with items in a transaction
    const result = await prisma.$transaction(async (tx) => {
      // Create the quote
      const quote = await tx.quote.create({
        data: {
          quoteNumber,
          customerId,
          customerName: customer.name,
          customerEmail: customer.email,
          customerPhone: customer.phone,
          customerCompany: customer.company,
          customerAddress: customer.address,
          customerCity: customer.shippingCity, // Map shippingCity to customerCity
          customerDistrict: customer.shippingDistrict, // Map shippingDistrict to customerDistrict
          status: status || 'Draft',
          includeVat,
          vatRate,
          subtotal: subtotal || 0,
          vatAmount: vatAmount || 0,
          total: total || 0,
          validUntil,
          notes,
          terms,
          items: {
            create: items.map(item => ({
              productId: item.productId,
              productName: item.productName,
              size: item.size,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              totalPrice: item.totalPrice,
              description: item.description
            }))
          }
        },
        include: {
          items: true,
          customer: true
        }
      });

      return quote;
    });

    res.status(201).json(formatResponse(201, 'Quote created successfully', result));

  } catch (error) {
    console.error('Error creating quote:', error);
    res.status(500).json(formatResponse(500, 'Failed to create quote'));
  }
};

// Get all quotes with filtering and pagination
const getQuotes = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 10,
      status,
      search,
      customerId,
      startDate,
      endDate,
      sortBy = 'createdAt',
      sortOrder = 'desc'
    } = req.query;

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const offset = (pageNum - 1) * limitNum;

    // Build where clause
    const where = {};

    if (status) {
      where.status = status;
    }

    if (customerId) {
      where.customerId = customerId;
    }

    if (search) {
      where.OR = [
        { quoteNumber: { contains: search, mode: 'insensitive' } },
        { customerName: { contains: search, mode: 'insensitive' } },
        { customerEmail: { contains: search, mode: 'insensitive' } },
        { customerCompany: { contains: search, mode: 'insensitive' } }
      ];
    }

    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) {
        where.createdAt.gte = new Date(startDate);
      }
      if (endDate) {
        where.createdAt.lte = new Date(endDate);
      }
    }

    // Build order by
    const orderBy = {};
    orderBy[sortBy] = sortOrder;

    // Get quotes with pagination
    const [quotes, totalCount] = await Promise.all([
      prisma.quote.findMany({
        where,
        include: {
          items: true,
          customer: true
        },
        orderBy,
        skip: offset,
        take: limitNum
      }),
      prisma.quote.count({ where })
    ]);

    const totalPages = Math.ceil(totalCount / limitNum);

    res.json(formatResponse(200, 'Quotes retrieved successfully', {
      quotes,
      pagination: {
        currentPage: pageNum,
        totalPages,
        totalCount,
        limit: limitNum,
        hasNextPage: pageNum < totalPages,
        hasPrevPage: pageNum > 1
      }
    }));

  } catch (error) {
    console.error('Error fetching quotes:', error);
    res.status(500).json(formatResponse(500, 'Failed to fetch quotes'));
  }
};

// Get single quote by ID
const getQuoteById = async (req, res) => {
  try {
    const { id } = req.params;

    const quote = await prisma.quote.findUnique({
      where: { id },
      include: {
        items: {
          orderBy: { createdAt: 'asc' }
        },
        customer: true
      }
    });

    if (!quote) {
      return res.status(404).json(formatResponse(404, 'Quote not found'));
    }

    res.json(formatResponse(200, 'Quote retrieved successfully', quote));

  } catch (error) {
    console.error('Error fetching quote:', error);
    res.status(500).json(formatResponse(500, 'Failed to fetch quote'));
  }
};

// Update quote
const updateQuote = async (req, res) => {
  try {
    const { id } = req.params;
    const updateData = req.body;

    // Check if quote exists
    const existingQuote = await prisma.quote.findUnique({
      where: { id },
      include: { items: true }
    });

    if (!existingQuote) {
      return res.status(404).json(formatResponse(404, 'Quote not found'));
    }

    // Prevent updating if quote is not in draft or sent status
    if (!['Draft', 'Sent'].includes(existingQuote.status)) {
      return res.status(400).json(formatResponse(400, 'Cannot update quote with current status'));
    }

    const result = await prisma.$transaction(async (tx) => {
      // Update quote items if provided
      if (updateData.items && Array.isArray(updateData.items)) {
        // Delete existing items
        await tx.quoteItem.deleteMany({
          where: { quoteId: id }
        });

        // Create new items
        await tx.quoteItem.createMany({
          data: updateData.items.map(item => ({
            quoteId: id,
            productId: item.productId,
            productName: item.productName,
            size: item.size,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            totalPrice: item.totalPrice,
            description: item.description
          }))
        });
      }

      // Update quote
      const { items, ...quoteData } = updateData;
      const updatedQuote = await tx.quote.update({
        where: { id },
        data: quoteData,
        include: {
          items: {
            orderBy: { createdAt: 'asc' }
          },
          customer: true
        }
      });

      return updatedQuote;
    });

    res.json(formatResponse(200, 'Quote updated successfully', result));

  } catch (error) {
    console.error('Error updating quote:', error);
    res.status(500).json(formatResponse(500, 'Failed to update quote'));
  }
};

// Update quote status
const updateQuoteStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!status || !['Draft', 'Sent', 'Accepted', 'Rejected', 'Expired'].includes(status)) {
      return res.status(400).json(formatResponse(400, 'Invalid status'));
    }

    const updatedQuote = await prisma.quote.update({
      where: { id },
      data: { status },
      include: {
        items: true,
        customer: true
      }
    });

    res.json(formatResponse(200, 'Quote status updated successfully', updatedQuote));

  } catch (error) {
    console.error('Error updating quote status:', error);
    res.status(500).json(formatResponse(500, 'Failed to update quote status'));
  }
};

// Delete quote (only Draft and Expired quotes can be deleted)
const deleteQuote = async (req, res) => {
  try {
    const { id } = req.params;

    const quote = await prisma.quote.findUnique({
      where: { id }
    });

    if (!quote) {
      return res.status(404).json(formatResponse(404, 'Quote not found'));
    }

    // Only allow deletion of Draft or Expired quotes
    if (!['Draft', 'Expired'].includes(quote.status)) {
      return res.status(400).json(formatResponse(400, 'Cannot delete quote with current status'));
    }

    await prisma.quote.delete({
      where: { id }
    });

    res.json(formatResponse(200, 'Quote deleted successfully'));

  } catch (error) {
    console.error('Error deleting quote:', error);
    res.status(500).json(formatResponse(500, 'Failed to delete quote'));
  }
};

// Delete multiple quotes
const deleteQuotes = async (req, res) => {
  try {
    const { ids } = req.body;

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json(formatResponse(400, 'Quote IDs are required'));
    }

    // Check which quotes can be deleted
    const quotes = await prisma.quote.findMany({
      where: { id: { in: ids } }
    });

    const deletableQuotes = quotes.filter(quote =>
      ['Draft', 'Expired'].includes(quote.status)
    );

    if (deletableQuotes.length === 0) {
      return res.status(400).json(formatResponse(400, 'No quotes can be deleted'));
    }

    const deletableIds = deletableQuotes.map(quote => quote.id);

    // Delete quotes in a transaction
    await prisma.$transaction(async (tx) => {
      await tx.quoteItem.deleteMany({
        where: { quoteId: { in: deletableIds } }
      });

      await tx.quote.deleteMany({
        where: { id: { in: deletableIds } }
      });
    });

    res.json(formatResponse(200, 'Quotes deleted successfully', {
      deletedCount: deletableIds.length,
      skippedCount: ids.length - deletableIds.length
    }));

  } catch (error) {
    console.error('Error deleting quotes:', error);
    res.status(500).json(formatResponse(500, 'Failed to delete quotes'));
  }
};

// Duplicate quote
const duplicateQuote = async (req, res) => {
  try {
    const { id } = req.params;

    const originalQuote = await prisma.quote.findUnique({
      where: { id },
      include: { items: true }
    });

    if (!originalQuote) {
      return res.status(404).json(formatResponse(404, 'Quote not found'));
    }

    // Generate new quote number
    const newQuoteNumber = await generateQuoteNumber();

    // Create duplicate quote
    const duplicatedQuote = await prisma.quote.create({
      data: {
        quoteNumber: newQuoteNumber,
        customerId: originalQuote.customerId,
        customerName: originalQuote.customerName,
        customerEmail: originalQuote.customerEmail,
        customerPhone: originalQuote.customerPhone,
        customerCompany: originalQuote.customerCompany,
        customerAddress: originalQuote.customerAddress,
        customerCity: originalQuote.customerCity,
        customerDistrict: originalQuote.customerDistrict,
        status: 'Draft', // Always set to draft for duplicates
        includeVat: originalQuote.includeVat,
        vatRate: originalQuote.vatRate,
        subtotal: originalQuote.subtotal,
        vatAmount: originalQuote.vatAmount,
        total: originalQuote.total,
        validUntil: originalQuote.validUntil,
        notes: originalQuote.notes,
        terms: originalQuote.terms,
        items: {
          create: originalQuote.items.map(item => ({
            productId: item.productId,
            productName: item.productName,
            size: item.size,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            totalPrice: item.totalPrice,
            description: item.description
          }))
        }
      },
      include: {
        items: true,
        customer: true
      }
    });

    res.status(201).json(formatResponse(201, 'Quote duplicated successfully', duplicatedQuote));

  } catch (error) {
    console.error('Error duplicating quote:', error);
    res.status(500).json(formatResponse(500, 'Failed to duplicate quote'));
  }
};

// Get quote statistics
const getQuoteStats = async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    const dateFilter = {};
    if (startDate || endDate) {
      dateFilter.createdAt = {};
      if (startDate) dateFilter.createdAt.gte = new Date(startDate);
      if (endDate) dateFilter.createdAt.lte = new Date(endDate);
    }

    const [
      totalQuotes,
      draftQuotes,
      sentQuotes,
      acceptedQuotes,
      rejectedQuotes,
      expiredQuotes,
      totalValue
    ] = await Promise.all([
      prisma.quote.count({ where: dateFilter }),
      prisma.quote.count({ where: { ...dateFilter, status: 'Draft' } }),
      prisma.quote.count({ where: { ...dateFilter, status: 'Sent' } }),
      prisma.quote.count({ where: { ...dateFilter, status: 'Accepted' } }),
      prisma.quote.count({ where: { ...dateFilter, status: 'Rejected' } }),
      prisma.quote.count({ where: { ...dateFilter, status: 'Expired' } }),
      prisma.quote.aggregate({
        where: dateFilter,
        _sum: { total: true }
      })
    ]);

    res.json(formatResponse(200, 'Quote statistics retrieved successfully', {
      totalQuotes,
      byStatus: {
        draft: draftQuotes,
        sent: sentQuotes,
        accepted: acceptedQuotes,
        rejected: rejectedQuotes,
        expired: expiredQuotes
      },
      totalValue: totalValue._sum.total || 0,
      conversionRate: totalQuotes > 0 ? ((acceptedQuotes / totalQuotes) * 100).toFixed(2) : 0
    }));

  } catch (error) {
    console.error('Error fetching quote statistics:', error);
    res.status(500).json(formatResponse(500, 'Failed to fetch quote statistics'));
  }
};

module.exports = {
  createQuote,
  getQuotes,
  getQuoteById,
  updateQuote,
  updateQuoteStatus,
  deleteQuote,
  deleteQuotes,
  duplicateQuote,
  getQuoteStats
};