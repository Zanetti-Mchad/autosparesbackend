const prisma = require("../config/prisma");
const { adjustStoreStock } = require("../utils/storeStock");

const formatResponse = (statusCode, message, data = null) => ({
  status: { returnCode: statusCode, returnMessage: message },
  ...(data && { data })
});

// Generate custom order number: ORD/YY/MM/001
const generateOrderNumber = async () => {
  const now = new Date();
  const year = now.getFullYear().toString().slice(-2); // 25
  const month = (now.getMonth() + 1).toString().padStart(2, '0'); // 09
  const prefix = `ORD/${year}/${month}/`;
  
  // Find the last order for this month
  const lastOrder = await prisma.order.findFirst({
    where: {
      orderNumber: {
        startsWith: prefix
      }
    },
    orderBy: {
      orderNumber: 'desc'
    }
  });
  
  let nextNumber = 1;
  if (lastOrder) {
    const lastNumber = parseInt(lastOrder.orderNumber.split('/').pop());
    nextNumber = lastNumber + 1;
  }
  
  return `${prefix}${nextNumber.toString().padStart(3, '0')}`;
};

// Create a new order, decrement inventory quantities accordingly
const createOrder = async (req, res) => {
  try {
    const {
      customerId,
      customer,
      items,
      includeVat = false,
      vatRate = 0.18,
      status = 'Pending',
      source = 'order',
      discountAmount = 0,
      discountPercent = 0,
      payments = [],
      notes,
      paymentStatus,
      storeId,
    } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json(formatResponse(400, 'Order items are required'));
    }

    let resolvedStoreId = storeId || null;
    if (resolvedStoreId) {
      const store = await prisma.store.findUnique({ where: { id: resolvedStoreId } });
      if (!store) {
        return res.status(404).json(formatResponse(404, 'Store not found'));
      }
      if (!store.isActive) {
        return res.status(400).json(formatResponse(400, 'Selected store is inactive'));
      }
    }

    // Fetch inventory items referenced to get names and pricing
    const inventoryIds = items.map(i => i.inventoryId || i.productId);
    const inventories = await prisma.inventory.findMany({ where: { id: { in: inventoryIds } } });
    const invMap = new Map(inventories.map(i => [i.id, i]));

    // Compute totals
    let subtotal = 0;
    const preparedItems = items.map(i => {
      const invKey = i.inventoryId || i.productId;
      const inv = invMap.get(invKey);
      if (!inv) throw new Error(`Inventory not found: ${invKey}`);
      const quantity = parseInt(i.quantity, 10) || 0;
      if (quantity <= 0) throw new Error(`Invalid quantity for ${inv.name}`);
      if (quantity > inv.quantity) {
        throw new Error(`Insufficient stock for ${inv.name}. Available: ${inv.quantity}`);
      }
      const unitPrice = i.sellingPrice !== undefined && i.sellingPrice !== null && i.sellingPrice !== ''
        ? parseFloat(i.sellingPrice)
        : (i.price !== undefined && i.price !== null && i.price !== ''
          ? parseFloat(i.price)
          : (inv.price || 0));
      const totalPrice = quantity * unitPrice;
      subtotal += totalPrice;
      return {
        inventoryId: inv.id,
        productName: inv.name,
        size: i.size || inv.weightBand || null,
        quantity,
        unitPrice,
        totalPrice,
        costPrice: inv.costPrice ?? null,
      };
    });

    const discPct = parseFloat(discountPercent) || 0;
    const discAmt = parseFloat(discountAmount) || (subtotal * discPct) / 100;
    const afterDiscount = Math.max(0, subtotal - discAmt);
    const vatAmount = includeVat ? afterDiscount * (vatRate || 0) : 0;
    const total = afterDiscount + vatAmount;

    const paymentRows = Array.isArray(payments)
      ? payments
          .filter((p) => parseFloat(p.amount) > 0)
          .map((p) => ({
            amount: parseFloat(p.amount),
            method: p.method || 'Cash',
            notes: p.notes || null,
          }))
      : [];
    const paidTotal = paymentRows.reduce((s, p) => s + p.amount, 0);
    let finalPaymentStatus = paymentStatus || 'Pending';
    if (!paymentStatus) {
      if (paidTotal <= 0) finalPaymentStatus = 'Pending';
      else if (paidTotal + 0.01 >= total) finalPaymentStatus = 'Paid';
      else finalPaymentStatus = 'Partial';
    }

    const created = await prisma.$transaction(async (tx) => {
      // Generate order number
      const orderNumber = await generateOrderNumber();
      
      // Create order
      const order = await tx.order.create({
        data: {
          orderNumber,
          customerId: customerId || null,
          customerName: customer?.name || null,
          customerEmail: customer?.email || null,
          customerPhone: customer?.phone || null,
          shippingAddress: customer?.address || null,
          shippingCity: customer?.shippingCity || null,
          shippingDistrict: customer?.shippingDistrict || null,
          storeId: resolvedStoreId,
          status: source === 'pos' ? (status === 'Pending' ? 'Completed' : status) : status,
          paymentStatus: finalPaymentStatus,
          source: source || 'order',
          discountAmount: discAmt,
          discountPercent: discPct,
          includeVat: !!includeVat,
          vatRate: includeVat ? (vatRate || 0) : 0,
          subtotal,
          vatAmount,
          total,
          notes: notes || null,
        },
      });

      // Create order items
      await Promise.all(preparedItems.map(oi => tx.orderItem.create({ data: { ...oi, orderId: order.id } })));

      // Decrement inventory (+ per-store stock when store selected)
      for (const oi of preparedItems) {
        if (resolvedStoreId) {
          await adjustStoreStock(tx, {
            inventoryId: oi.inventoryId,
            storeId: resolvedStoreId,
            delta: -oi.quantity,
            productName: oi.productName,
          });
        }

        await tx.inventory.update({
          where: { id: oi.inventoryId },
          data: { quantity: { decrement: oi.quantity } },
        });

        await tx.stockMovement.create({
          data: {
            inventoryId: oi.inventoryId,
            storeId: resolvedStoreId,
            type: 'SALE',
            quantity: -oi.quantity,
            reference: order.orderNumber,
            notes: `Order ${order.orderNumber}`,
            userId: req.user?.id || null,
          },
        });
      }

      if (paymentRows.length) {
        await Promise.all(
          paymentRows.map((p) =>
            tx.payment.create({
              data: { orderId: order.id, amount: p.amount, method: p.method, notes: p.notes },
            })
          )
        );
      }

      // Credit sale: increase customer outstanding if underpaid and customer linked
      if (customerId && paidTotal < total) {
        await tx.customer.update({
          where: { id: customerId },
          data: { outstandingBalance: { increment: total - paidTotal } },
        });
      }

      return tx.order.findUnique({
        where: { id: order.id },
        include: { items: true, payments: true, customer: true, store: true },
      });
    });

    return res.status(201).json(formatResponse(201, 'Order created successfully', created));
  } catch (error) {
    console.error('Error creating order:', error);
    return res.status(500).json(formatResponse(500, 'Failed to create order', { error: error.message }));
  }
};

const listOrders = async (req, res) => {
  try {
    const { page = 1, limit = 50, status, source } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const where = {
      ...(status ? { status } : {}),
      ...(source ? { source } : {}),
    };
    const [orders, total, pipelineRows] = await Promise.all([
      prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: parseInt(limit),
        include: {
          items: {
            include: {
              inventory: {
                select: {
                  id: true,
                  name: true,
                  category: { select: { id: true, name: true } },
                }
              }
            }
          },
          payments: true,
          deliveries: true,
          customer: true,
          store: true,
        },
      }),
      prisma.order.count({ where }),
      prisma.order.groupBy({ by: ['status'], _count: { status: true } }),
    ]);

    const itemsWithBalances = orders.map(o => {
      const paidAmount = (o.payments || []).reduce((s, p) => s + (p.amount || 0), 0);
      const balance = (o.total || 0) - paidAmount;
      return { ...o, paidAmount, balance };
    });

    const pipeline = Object.fromEntries(pipelineRows.map((r) => [r.status, r._count.status]));

    return res.status(200).json(formatResponse(200, 'Orders retrieved successfully', {
      items: itemsWithBalances,
      orders: itemsWithBalances,
      pipeline,
      pagination: { total, page: parseInt(page), limit: parseInt(limit), totalPages: Math.ceil(total / limit) }
    }));
  } catch (error) {
    console.error('Error listing orders:', error);
    return res.status(500).json(formatResponse(500, 'Failed to list orders', { error: error.message }));
  }
};

const getOrder = async (req, res) => {
  try {
    const { id } = req.params;
    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        items: {
          include: {
            inventory: {
              select: {
                id: true,
                name: true,
                category: { select: { id: true, name: true } },
              }
            }
          }
        },
        payments: true,
        customer: true,
        store: true,
      }
    });
    if (!order) return res.status(404).json(formatResponse(404, 'Order not found'));
    const paidAmount = (order.payments || []).reduce((s, p) => s + (p.amount || 0), 0);
    const balance = (order.total || 0) - paidAmount;
    return res.status(200).json(formatResponse(200, 'Order retrieved successfully', { ...order, paidAmount, balance }));
  } catch (error) {
    console.error('Error getting order:', error);
    return res.status(500).json(formatResponse(500, 'Failed to get order', { error: error.message }));
  }
};

const createPayment = async (req, res) => {
  try {
    const { orderId, amount, method, notes, paidAt } = req.body;
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) return res.status(404).json(formatResponse(404, 'Order not found'));
    const payment = await prisma.payment.create({
      data: {
        orderId,
        amount: parseFloat(amount),
        method: method || null,
        notes: notes || null,
        paidAt: paidAt ? new Date(paidAt) : undefined,
      }
    });
    return res.status(201).json(formatResponse(201, 'Payment recorded', payment));
  } catch (error) {
    console.error('Error creating payment:', error);
    return res.status(500).json(formatResponse(500, 'Failed to record payment', { error: error.message }));
  }
};

const listPayments = async (req, res) => {
  try {
    const { orderId } = req.params;
    const payments = await prisma.payment.findMany({ where: { orderId }, orderBy: { paidAt: 'desc' } });
    return res.status(200).json(formatResponse(200, 'Payments retrieved', payments));
  } catch (error) {
    console.error('Error listing payments:', error);
    return res.status(500).json(formatResponse(500, 'Failed to fetch payments', { error: error.message }));
  }
};

/** Map pipeline order status → DeliveryStatus enum */
const ORDER_TO_DELIVERY_STATUS = {
  Packed: 'Pending',
  'Out for delivery': 'OutForDelivery',
  Delivered: 'Delivered',
  Cancelled: 'Cancelled',
};

const nextDeliveryNumber = async (tx) => {
  const now = new Date();
  const y = now.getFullYear().toString().slice(-2);
  const m = (now.getMonth() + 1).toString().padStart(2, '0');
  const prefix = `DEL/${y}/${m}/`;
  const last = await tx.delivery.findFirst({
    where: { deliveryNumber: { startsWith: prefix } },
    orderBy: { deliveryNumber: 'desc' },
  });
  let next = 1;
  if (last) next = parseInt(last.deliveryNumber.split('/').pop(), 10) + 1;
  return `${prefix}${next.toString().padStart(3, '0')}`;
};

/**
 * When an order moves to Packed / Out for delivery / Delivered / Cancelled,
 * ensure a linked Delivery note exists and stays in sync (so Deliveries page matches pipeline).
 */
const syncDeliveryForOrder = async (tx, order, status, userId) => {
  const deliveryStatus = ORDER_TO_DELIVERY_STATUS[status];
  if (!deliveryStatus) return null;

  const address =
    [order.shippingAddress, order.shippingCity, order.shippingDistrict]
      .filter(Boolean)
      .join(', ') || null;

  const existing = await tx.delivery.findFirst({
    where: { orderId: order.id },
    orderBy: { createdAt: 'desc' },
  });

  if (existing) {
    return tx.delivery.update({
      where: { id: existing.id },
      data: {
        status: deliveryStatus,
        ...(deliveryStatus === 'Delivered' ? { deliveredAt: new Date() } : {}),
        customerName: existing.customerName || order.customerName || null,
        customerPhone: existing.customerPhone || order.customerPhone || null,
        deliveryAddress: existing.deliveryAddress || address,
      },
      include: { order: { include: { items: true } } },
    });
  }

  const deliveryNumber = await nextDeliveryNumber(tx);
  return tx.delivery.create({
    data: {
      deliveryNumber,
      orderId: order.id,
      customerName: order.customerName || null,
      customerPhone: order.customerPhone || null,
      deliveryAddress: address,
      status: deliveryStatus,
      ...(deliveryStatus === 'Delivered' ? { deliveredAt: new Date() } : {}),
      notes: order.notes ? `From order pipeline: ${order.notes}` : 'Created from order pipeline',
      userId: userId || null,
    },
    include: { order: { include: { items: true } } },
  });
};

const updateOrderStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const ALLOWED = [
      'Pending',
      'Preparing',
      'Packed',
      'Out for delivery',
      'Delivered',
      'Cancelled',
      'Completed',
    ];
    if (!status || !ALLOWED.includes(status)) {
      return res.status(400).json(formatResponse(400, `Status must be one of: ${ALLOWED.join(', ')}`));
    }

    const order = await prisma.order.findUnique({ where: { id } });
    if (!order) {
      return res.status(404).json(formatResponse(404, 'Order not found'));
    }

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.order.update({ where: { id }, data: { status } });
      const delivery = await syncDeliveryForOrder(tx, order, status, req.user?.id);
      return { updated, delivery };
    });

    return res.status(200).json(
      formatResponse(200, 'Order status updated', {
        ...result.updated,
        delivery: result.delivery || undefined,
      })
    );
  } catch (error) {
    console.error('Error updating order status:', error);
    return res.status(500).json(formatResponse(500, 'Failed to update status', { error: error.message }));
  }
};

const updateOrderPayment = async (req, res) => {
  try {
    const { id } = req.params;
    const { paymentStatus } = req.body;
    const updated = await prisma.order.update({ where: { id }, data: { paymentStatus } });
    return res.status(200).json(formatResponse(200, 'Order payment updated', updated));
  } catch (error) {
    console.error('Error updating order payment:', error);
    return res.status(500).json(formatResponse(500, 'Failed to update payment', { error: error.message }));
  }
};

const deleteOrder = async (req, res) => {
  try {
    const { id } = req.params;
    
    // Check if order exists
    const order = await prisma.order.findUnique({ where: { id } });
    if (!order) {
      return res.status(404).json(formatResponse(404, 'Order not found'));
    }

    // Delete order (this will cascade delete orderItems and payments due to Prisma relations)
    await prisma.order.delete({ where: { id } });
    
    return res.status(200).json(formatResponse(200, 'Order deleted successfully'));
  } catch (error) {
    console.error('Error deleting order:', error);
    return res.status(500).json(formatResponse(500, 'Failed to delete order', { error: error.message }));
  }
};

// Update an order: optionally replace items, adjust inventory, recalc totals
const updateOrder = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      customerId,
      customer,
      includeVat,
      vatRate,
      status,
      paymentStatus,
      items
    } = req.body;

    // Load existing order with items
    const existing = await prisma.order.findUnique({
      where: { id },
      include: { items: true }
    });
    if (!existing) return res.status(404).json(formatResponse(404, 'Order not found'));

    const updatedOrder = await prisma.$transaction(async (tx) => {
      let subtotal = existing.subtotal || 0;
      let nextVatRate = typeof vatRate === 'number' ? vatRate : existing.vatRate || 0;
      let nextIncludeVat = typeof includeVat === 'boolean' ? includeVat : existing.includeVat;

      // If items provided, we replace all existing items and adjust stock
      if (Array.isArray(items)) {
        // Revert stock from old items
        if (existing.items && existing.items.length > 0) {
          await Promise.all(existing.items.map(oi => tx.inventory.update({
            where: { id: oi.inventoryId },
            data: { quantity: { increment: oi.quantity } }
          })));
          // Remove old items
          await tx.orderItem.deleteMany({ where: { orderId: id } });
        }

        if (items.length === 0) {
          subtotal = 0;
        } else {
          const inventoryIds = items.map(i => i.inventoryId || i.productId);
          const inventories = await tx.inventory.findMany({ where: { id: { in: inventoryIds } } });
          const invMap = new Map(inventories.map(i => [i.id, i]));

          subtotal = 0;
          const preparedItems = items.map(i => {
            const invKey = i.inventoryId || i.productId;
            const inv = invMap.get(invKey);
            if (!inv) throw new Error(`Inventory not found: ${invKey}`);
            const quantity = parseInt(i.quantity, 10) || 0;
            const unitPrice = i.sellingPrice !== undefined && i.sellingPrice !== null && i.sellingPrice !== ''
              ? parseFloat(i.sellingPrice)
              : (inv.price || 0);
            const totalPrice = quantity * unitPrice;
            subtotal += totalPrice;
            return {
              inventoryId: inv.id,
              productName: inv.name,
              size: i.size || null,
              quantity,
              unitPrice,
              totalPrice,
              costPrice: inv.costPrice ?? null,
            };
          });

          // Create new items
          await Promise.all(preparedItems.map(oi => tx.orderItem.create({ data: { ...oi, orderId: id } })));
          // Decrement stock for new items
          await Promise.all(preparedItems.map(oi => tx.inventory.update({
            where: { id: oi.inventoryId },
            data: { quantity: { decrement: oi.quantity } }
          })));
        }
      } else {
        // If no items provided, recalculate totals from existing items
        const currentItems = await tx.orderItem.findMany({ where: { orderId: id } });
        subtotal = currentItems.reduce((sum, item) => sum + (item.totalPrice || 0), 0);
      }

      const vatAmount = nextIncludeVat ? subtotal * (nextVatRate || 0) : 0;
      const total = subtotal + vatAmount;

      const data = {
        // Customer fields
        customerId: typeof customerId !== 'undefined' ? (customerId || null) : undefined,
        customerName: customer?.name ?? undefined,
        customerEmail: customer?.email ?? undefined,
        customerPhone: customer?.phone ?? undefined,
        shippingAddress: customer?.address ?? undefined,
        shippingCity: customer?.shippingCity ?? undefined,
        shippingDistrict: customer?.shippingDistrict ?? undefined,
        // Status fields
        status: typeof status === 'string' ? status : undefined,
        paymentStatus: typeof paymentStatus === 'string' ? paymentStatus : undefined,
        // Totals
        includeVat: typeof nextIncludeVat === 'boolean' ? nextIncludeVat : undefined,
        vatRate: typeof nextVatRate === 'number' ? nextVatRate : undefined,
        subtotal,
        vatAmount,
        total
      };

      const updated = await tx.order.update({ where: { id }, data });
      return updated;
    });

    return res.status(200).json(formatResponse(200, 'Order updated successfully', updatedOrder));
  } catch (error) {
    console.error('Error updating order:', error);
    return res.status(500).json(formatResponse(500, 'Failed to update order', { error: error.message }));
  }
};

// Dashboard statistics
const getDashboardStats = async (req, res) => {
  try {
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    
    // Get current month data
    const currentMonthStart = new Date(currentYear, currentMonth, 1);
    const currentMonthEnd = new Date(currentYear, currentMonth + 1, 0, 23, 59, 59);
    
    // Get previous month data
    const prevMonthStart = new Date(currentYear, currentMonth - 1, 1);
    const prevMonthEnd = new Date(currentYear, currentMonth, 0, 23, 59, 59);
    
    // Current month orders
    const currentOrders = await prisma.order.findMany({
      where: {
        createdAt: {
          gte: currentMonthStart,
          lte: currentMonthEnd
        }
      },
      include: {
        items: true,
        payments: true
      }
    });
    
    // Previous month orders
    const prevOrders = await prisma.order.findMany({
      where: {
        createdAt: {
          gte: prevMonthStart,
          lte: prevMonthEnd
        }
      },
      include: {
        items: true,
        payments: true
      }
    });
    
    // Calculate current month stats
    const currentRevenue = currentOrders.reduce((sum, order) => sum + (order.total || 0), 0);
    const currentOrderCount = currentOrders.length;
    
    // Calculate previous month stats
    const prevRevenue = prevOrders.reduce((sum, order) => sum + (order.total || 0), 0);
    const prevOrderCount = prevOrders.length;
    
    // Calculate growth percentages
    const revenueChange = prevRevenue > 0 ? ((currentRevenue - prevRevenue) / prevRevenue) * 100 : 0;
    const ordersChange = prevOrderCount > 0 ? ((currentOrderCount - prevOrderCount) / prevOrderCount) * 100 : 0;
    
    // Get total counts
    const totalOrders = await prisma.order.count();
    const totalProducts = await prisma.inventory.count();
    const totalCustomers = await prisma.customer.count();
    
    // Get recent orders (last 5)
    const recentOrders = await prisma.order.findMany({
      take: 5,
      orderBy: { createdAt: 'desc' },
      include: {
        items: {
          include: {
            inventory: {
              include: {
                category: true
              }
            }
          }
        },
        payments: true
      }
    });
    
    // Get top products by quantity sold (from ALL order items, not just current month)
    const topProducts = await prisma.orderItem.groupBy({
      by: ['inventoryId'],
      _sum: { totalPrice: true, quantity: true },
      orderBy: { _sum: { quantity: 'desc' } },
      take: 5
    });
    
    // Get product details for top products
    const topProductsWithDetails = await Promise.all(
      topProducts.map(async (item) => {
        const inventory = await prisma.inventory.findUnique({
          where: { id: item.inventoryId },
          include: { category: true }
        });
        return {
          id: inventory?.id,
          name: inventory?.name,
          category: inventory?.category?.name,
          totalRevenue: item._sum.totalPrice || 0,
          totalSold: item._sum.quantity || 0
        };
      })
    );
    
    // Get stock alerts (low stock items) - using raw query for comparison
    const stockAlerts = await prisma.inventory.findMany({
      where: {
        isActive: true,
        minStock: { not: null },
        quantity: { lte: prisma.inventory.fields.minStock }
      },
      include: { category: { select: { name: true } } },
      orderBy: { quantity: 'asc' },
      take: 5
    });
    
    // Get sales data for last 7 days
    const salesData = [];
    for (let i = 6; i >= 0; i--) {
      const date = new Date();
      date.setDate(date.getDate() - i);
      const dayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate());
      const dayEnd = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59);
      
      const dayOrders = await prisma.order.findMany({
        where: {
          createdAt: {
            gte: dayStart,
            lte: dayEnd
          }
        }
      });
      
      const dayRevenue = dayOrders.reduce((sum, order) => sum + (order.total || 0), 0);
      
      salesData.push({
        date: date.toLocaleDateString('en-US', { weekday: 'short' }),
        sales: dayRevenue
      });
    }
    
    const stats = {
      totalRevenue: currentRevenue,
      totalOrders: totalOrders,
      totalProducts: totalProducts,
      totalCustomers: totalCustomers,
      revenueChange: Math.round(revenueChange * 100) / 100,
      ordersChange: Math.round(ordersChange * 100) / 100,
      productsChange: 0, // Would need historical product data
      customersChange: 0, // Would need historical customer data
      recentOrders: recentOrders.map(order => ({
        id: order.id,
        orderNumber: order.orderNumber,
        customer: order.customerName,
        email: order.customerEmail || '',
        phone: order.customerPhone || '',
        total: order.total,
        status: order.status,
        paymentStatus: order.paymentStatus,
        date: order.createdAt,
        items: order.items.map(item => ({
          id: item.id,
          product: item.productName,
          category: item.inventory?.category?.name,
          quantity: item.quantity,
          price: item.unitPrice,
          total: item.totalPrice
        }))
      })),
      topProducts: topProductsWithDetails,
      stockAlerts: stockAlerts.map(item => ({
        id: item.id,
        name: item.name,
        category: item.category?.name,
        quantity: item.quantity,
        minQuantity: item.minStock,
        sellingPrice: item.price
      })),
      salesChartData: salesData
    };
    
    return res.status(200).json(formatResponse(200, 'Dashboard stats retrieved', stats));
  } catch (error) {
    console.error('Error fetching dashboard stats:', error);
    return res.status(500).json(formatResponse(500, 'Failed to fetch dashboard stats', { error: error.message }));
  }
};

module.exports = { createOrder, listOrders, getOrder, updateOrderStatus, updateOrderPayment, createPayment, listPayments, deleteOrder, getDashboardStats, updateOrder };


