const prisma = require("../config/prisma");
const bcrypt = require('bcryptjs');

// Helper function to format response
const formatResponse = (statusCode, message, data = null) => ({
  status: {
    returnCode: statusCode,
    returnMessage: message
  },
  ...(data && { data })
});

// Create User
const addNewUser = async (req, res) => {
  try {
    const {
      firstName,
      lastName,
      email,
      phone,
      role = 'user',
      password = 'temporary123', // Default password that user will change on first login
      staff_photo
    } = req.body;

    // Validate required fields
    if (!firstName || !email) {
      return res.status(400).json(
        formatResponse(400, 'First name and email are required fields')
      );
    }

    // Check if user already exists
    const existingUser = await prisma.user.findUnique({
      where: { email }
    });

    if (existingUser) {
      return res.status(400).json(
        formatResponse(400, 'A user with this email already exists')
      );
    }

    // Hash the password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create new user
    const newUser = await prisma.user.create({
      data: {
        firstName,
        lastName: lastName || null,
        email,
        phone: phone || null,
        role,
        photo: staff_photo || null,
        password: hashedPassword,
        isActive: true
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        role: true,
        photo: true,
        isActive: true,
        createdAt: true
      }
    });

    return res.status(201).json(
      formatResponse(201, 'User created successfully', newUser)
    );

  } catch (error) {
    console.error('Error creating user:', error);
    return res.status(500).json(
      formatResponse(500, 'Internal server error', { error: error.message })
    );
  }
};

// Get All Users
const getAllUsers = async (req, res) => {
  try {
    const { page = 1, limit = 10, search = '' } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const whereClause = search ? {
      OR: [
        { firstName: { contains: search } },
        { lastName: { contains: search } },
        { email: { contains: search } }
      ]
    } : {};

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where: whereClause,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          role: true,
          photo: true,
          isActive: true,
          lastLogin: true,
          createdAt: true
        },
        skip,
        take: parseInt(limit),
        orderBy: { createdAt: 'desc' }
      }),
      prisma.user.count({ where: whereClause })
    ]);

    return res.status(200).json(
      formatResponse(200, 'Users retrieved successfully', {
        users,
        pagination: {
          total,
          page: parseInt(page),
          limit: parseInt(limit),
          totalPages: Math.ceil(total / limit)
        }
      })
    );

  } catch (error) {
    console.error('Error fetching users:', error);
    return res.status(500).json(
      formatResponse(500, 'Internal server error', { error: error.message })
    );
  }
};

// Get User by ID
const getUserById = async (req, res) => {
  try {
    const { id } = req.params;

    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        role: true,
        photo: true,
        isActive: true,
        lastLogin: true,
        createdAt: true,
        updatedAt: true
      }
    });

    if (!user) {
      return res.status(404).json(
        formatResponse(404, 'User not found')
      );
    }

    return res.status(200).json(
      formatResponse(200, 'User retrieved successfully', user)
    );

  } catch (error) {
    console.error('Error fetching user:', error);
    return res.status(500).json(
      formatResponse(500, 'Internal server error', { error: error.message })
    );
  }
};

// Update User
const updateUser = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      firstName,
      lastName,
      email,
      phone,
      role,
      isActive,
      staff_photo,
      photo,
    } = req.body;

    // Check if user exists
    const existingUser = await prisma.user.findUnique({
      where: { id }
    });

    if (!existingUser) {
      return res.status(404).json(
        formatResponse(404, 'User not found')
      );
    }

    // Check if email is being updated and if it's already taken
    if (email && email !== existingUser.email) {
      const emailExists = await prisma.user.findUnique({
        where: { email }
      });

      if (emailExists) {
        return res.status(400).json(
          formatResponse(400, 'Email already in use')
        );
      }
    }

    const nextPhone =
      phone === undefined ? undefined : phone === null || String(phone).trim() === '' ? null : String(phone).trim();

    if (nextPhone && nextPhone !== existingUser.phone) {
      const phoneExists = await prisma.user.findFirst({
        where: { phone: nextPhone, id: { not: id } },
      });
      if (phoneExists) {
        return res.status(400).json(formatResponse(400, 'Phone already in use'));
      }
    }

    const photoValue = staff_photo !== undefined ? staff_photo : photo;

    const updatedUser = await prisma.user.update({
      where: { id },
      data: {
        ...(firstName && { firstName }),
        ...(lastName !== undefined && { lastName }),
        ...(email && { email }),
        ...(nextPhone !== undefined && { phone: nextPhone }),
        ...(role && { role }),
        ...(photoValue !== undefined && { photo: photoValue }),
        ...(isActive !== undefined && { isActive })
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        role: true,
        photo: true,
        isActive: true,
        lastLogin: true,
        createdAt: true,
        updatedAt: true
      }
    });

    return res.status(200).json(
      formatResponse(200, 'User updated successfully', updatedUser)
    );

  } catch (error) {
    console.error('Error updating user:', error);
    return res.status(500).json(
      formatResponse(500, 'Internal server error', { error: error.message })
    );
  }
};

// Delete User
const deleteUser = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if user exists
    const existingUser = await prisma.user.findUnique({
      where: { id }
    });

    if (!existingUser) {
      return res.status(404).json(
        formatResponse(404, 'User not found')
      );
    }

    // Prevent deleting your own account
    if (req.user && req.user.id === id) {
      return res.status(400).json(
        formatResponse(400, 'You cannot delete your own account')
      );
    }

    await prisma.user.delete({
      where: { id }
    });

    return res.status(200).json(
      formatResponse(200, 'User deleted successfully')
    );

  } catch (error) {
    console.error('Error deleting user:', error);
    return res.status(500).json(
      formatResponse(500, 'Internal server error', { error: error.message })
    );
  }
};

// Get User Statistics
const getUserStatistics = async (req, res) => {
  try {
    // Get total user count
    const totalUsers = await prisma.user.count();
    
    // Get active/inactive counts
    const activeUsers = await prisma.user.count({
      where: { isActive: true }
    });

    // Get users by role
    const usersByRole = await prisma.user.groupBy({
      by: ['role'],
      _count: {
        role: true
      },
      orderBy: {
        _count: {
          role: 'desc'
        }
      }
    });

    // Get new users this month
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);
    
    const newUsersThisMonth = await prisma.user.count({
      where: {
        createdAt: {
          gte: startOfMonth
        }
      }
    });

    // Get last 6 months user growth
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
    
    const monthlyGrowth = await prisma.$queryRaw`
      SELECT 
        DATE_TRUNC('month', "createdAt") as month,
        COUNT(*) as count
      FROM "User"
      WHERE "createdAt" >= ${sixMonthsAgo}
      GROUP BY DATE_TRUNC('month', "createdAt")
      ORDER BY month ASC
    `;

    return res.status(200).json(
      formatResponse(200, 'Statistics retrieved successfully', {
        totalUsers,
        activeUsers,
        inactiveUsers: totalUsers - activeUsers,
        usersByRole: usersByRole.map(item => ({
          role: item.role,
          count: item._count.role
        })),
        newUsersThisMonth,
        monthlyGrowth: monthlyGrowth.map(item => ({
          month: item.month.toISOString().split('T')[0],
          count: Number(item.count)
        }))
      })
    );

  } catch (error) {
    console.error('Error fetching user statistics:', error);
    return res.status(500).json(
      formatResponse(500, 'Internal server error', { error: error.message })
    );
  }
};

// Toggle User Status
const toggleUserStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;

    if (typeof isActive !== 'boolean') {
      return res.status(400).json(
        formatResponse(400, 'isActive must be a boolean')
      );
    }

    // Check if user exists
    const existingUser = await prisma.user.findUnique({
      where: { id }
    });

    if (!existingUser) {
      return res.status(404).json(
        formatResponse(404, 'User not found')
      );
    }

    // Prevent deactivating your own account
    if (req.user && req.user.id === id && !isActive) {
      return res.status(400).json(
        formatResponse(400, 'You cannot deactivate your own account')
      );
    }

    const updatedUser = await prisma.user.update({
      where: { id },
      data: { isActive },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        role: true,
        photo: true,
        isActive: true
      }
    });

    return res.status(200).json(
      formatResponse(200, `User ${isActive ? 'activated' : 'deactivated'} successfully`, updatedUser)
    );

  } catch (error) {
    console.error('Error toggling user status:', error);
    return res.status(500).json(
      formatResponse(500, 'Internal server error', { error: error.message })
    );
  }
};

module.exports = {
  // CRUD Operations
  addNewUser,  // CREATE
  getAllUsers, // READ (all)
  getUserById, // READ (single)
  updateUser,  // UPDATE
  deleteUser,  // DELETE
  toggleUserStatus, // Additional utility
  getUserStatistics // Statistics
};
