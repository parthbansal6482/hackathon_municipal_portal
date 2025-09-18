const express = require('express');
const { body, validationResult } = require('express-validator');

const { authenticateToken, authorize, authorizeResourceAccess } = require('../middleware/auth');
const { database } = require('../config/database');
const logger = require('../utils/logger');

const router = express.Router();

// @route   GET /api/users
// @desc    Get all users (with pagination and filtering)
// @access  Private (Admin/Manager only)
router.get('/', authenticateToken, authorize('ADMIN', 'MANAGER'), async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const role = req.query.role;
    const department = req.query.department;
    const status = req.query.status;
    const search = req.query.search;

    const skip = (page - 1) * limit;

    // Build where clause
    const where = {};
    if (role) where.role = role;
    if (department) where.department = department;
    if (status) where.status = status;
    if (search) {
      where.OR = [
        { firstName: { contains: search, mode: 'insensitive' } },
        { lastName: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [users, total] = await Promise.all([
      database.getClient().user.findMany({
        where,
        skip,
        take: limit,
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          status: true,
          department: true,
          profileImage: true,
          phoneNumber: true,
          lastLoginAt: true,
          emailVerified: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      database.getClient().user.count({ where }),
    ]);

    res.json({
      success: true,
      data: users,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    logger.logError(error, { context: 'get_users', userId: req.user?.id });
    res.status(500).json({
      success: false,
      message: 'Failed to fetch users',
    });
  }
});

// @route   GET /api/users/:id
// @desc    Get user by ID
// @access  Private
router.get('/:id', authenticateToken, authorizeResourceAccess('id'), async (req, res) => {
  try {
    const user = await database.getClient().user.findUnique({
      where: { id: req.params.id },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        status: true,
        department: true,
        profileImage: true,
        phoneNumber: true,
        lastLoginAt: true,
        emailVerified: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    res.json({
      success: true,
      data: user,
    });
  } catch (error) {
    logger.logError(error, { context: 'get_user_by_id', userId: req.user?.id, targetUserId: req.params.id });
    res.status(500).json({
      success: false,
      message: 'Failed to fetch user',
    });
  }
});

// @route   PUT /api/users/:id
// @desc    Update user
// @access  Private
router.put('/:id', authenticateToken, authorizeResourceAccess('id'), async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array(),
      });
    }

    const { firstName, lastName, department, phoneNumber } = req.body;

    const user = await database.getClient().user.update({
      where: { id: req.params.id },
      data: {
        firstName,
        lastName,
        department,
        phoneNumber,
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        status: true,
        department: true,
        profileImage: true,
        phoneNumber: true,
        lastLoginAt: true,
        emailVerified: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    res.json({
      success: true,
      message: 'User updated successfully',
      data: user,
    });
  } catch (error) {
    logger.logError(error, { context: 'update_user', userId: req.user?.id, targetUserId: req.params.id });
    res.status(500).json({
      success: false,
      message: 'Failed to update user',
    });
  }
});

module.exports = router;
