const express = require('express');
const { body, validationResult } = require('express-validator');

const { authenticateToken, authorize, optionalAuth } = require('../middleware/auth');
const { database } = require('../config/database');
const logger = require('../utils/logger');
const { emitToReport, emitToUser, createAndEmitNotification } = require('../services/socketService');

const router = express.Router();

// @route   GET /api/reports
// @desc    Get all reports (with pagination and filtering)
// @access  Private
router.get('/', authenticateToken, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const category = req.query.category;
    const priority = req.query.priority;
    const status = req.query.status;
    const department = req.query.department;
    const search = req.query.search;
    const assignedTo = req.query.assignedTo;

    const skip = (page - 1) * limit;

    // Build where clause
    const where = {};

    // Role-based filtering
    if (req.user.role === 'STAFF' && !req.user.department) {
      where.assignedToId = req.user.id;
    } else if (req.user.role === 'STAFF' && req.user.department) {
      where.assignedTo = {
        department: req.user.department,
      };
    }

    if (category) where.category = category;
    if (priority) where.priority = priority;
    if (status) where.status = status;
    if (assignedTo) where.assignedToId = assignedTo;
    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
        { location: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [reports, total] = await Promise.all([
      database.getClient().report.findMany({
        where,
        skip,
        take: limit,
        include: {
          createdBy: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              profileImage: true,
            },
          },
          assignedTo: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              profileImage: true,
              department: true,
            },
          },
          tasks: {
            select: {
              id: true,
              title: true,
              status: true,
              priority: true,
              dueDate: true,
            },
          },
          _count: {
            select: {
              comments: true,
              tasks: true,
            },
          },
        },
        orderBy: { submittedAt: 'desc' },
      }),
      database.getClient().report.count({ where }),
    ]);

    res.json({
      success: true,
      data: reports,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    logger.logError(error, { context: 'get_reports', userId: req.user?.id });
    res.status(500).json({
      success: false,
      message: 'Failed to fetch reports',
    });
  }
});

// @route   GET /api/reports/:id
// @desc    Get report by ID
// @access  Private
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const report = await database.getClient().report.findUnique({
      where: { id: req.params.id },
      include: {
        createdBy: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            profileImage: true,
          },
        },
        assignedTo: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            profileImage: true,
            department: true,
          },
        },
        tasks: {
          include: {
            assignedTo: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                profileImage: true,
              },
            },
            createdBy: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                profileImage: true,
              },
            },
          },
        },
        comments: {
          include: {
            author: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                profileImage: true,
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!report) {
      return res.status(404).json({
        success: false,
        message: 'Report not found',
      });
    }

    // Check access permissions
    if (req.user.role === 'STAFF' && report.assignedToId !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    res.json({
      success: true,
      data: report,
    });
  } catch (error) {
    logger.logError(error, { context: 'get_report_by_id', userId: req.user?.id, reportId: req.params.id });
    res.status(500).json({
      success: false,
      message: 'Failed to fetch report',
    });
  }
});

// @route   POST /api/reports
// @desc    Create a new report
// @access  Private
router.post('/', authenticateToken, [
  body('title').trim().isLength({ min: 5, max: 200 }).withMessage('Title must be between 5 and 200 characters'),
  body('description').trim().isLength({ min: 10 }).withMessage('Description must be at least 10 characters'),
  body('category').isIn(['INFRASTRUCTURE', 'ENVIRONMENT', 'SAFETY', 'TRANSPORTATION', 'HOUSING', 'UTILITIES', 'HEALTH', 'EDUCATION', 'OTHER']).withMessage('Invalid category'),
  body('priority').optional().isIn(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).withMessage('Invalid priority'),
  body('location').trim().isLength({ min: 5 }).withMessage('Location is required'),
  body('latitude').optional().isFloat({ min: -90, max: 90 }).withMessage('Invalid latitude'),
  body('longitude').optional().isFloat({ min: -180, max: 180 }).withMessage('Invalid longitude'),
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array(),
      });
    }

    const {
      title,
      description,
      category,
      priority = 'MEDIUM',
      location,
      latitude,
      longitude,
      images = [],
      tags = [],
      citizenName,
      citizenEmail,
      citizenPhone,
    } = req.body;

    const report = await database.getClient().report.create({
      data: {
        title,
        description,
        category,
        priority,
        location,
        latitude,
        longitude,
        images,
        tags,
        citizenName,
        citizenEmail,
        citizenPhone,
        createdById: req.user.id,
      },
      include: {
        createdBy: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            profileImage: true,
          },
        },
        assignedTo: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            profileImage: true,
            department: true,
          },
        },
      },
    });

    // Emit real-time update
    emitToReport(report.id, 'report_created', {
      report,
      action: 'created',
      userId: req.user.id,
    });

    // Notify managers and admins
    const managers = await database.getClient().user.findMany({
      where: {
        role: { in: ['MANAGER', 'ADMIN'] },
        status: 'ACTIVE',
      },
      select: { id: true },
    });

    for (const manager of managers) {
      await createAndEmitNotification({
        type: 'REPORT_ASSIGNED',
        title: 'New Report Created',
        message: `A new ${category.toLowerCase()} report has been created: ${title}`,
        senderId: req.user.id,
        receiverId: manager.id,
        metadata: {
          reportId: report.id,
          category,
          priority,
        },
      });
    }

    logger.logAuthentication(req.user.id, 'report_created', true, {
      reportId: report.id,
      category,
      priority,
    });

    res.status(201).json({
      success: true,
      message: 'Report created successfully',
      data: report,
    });
  } catch (error) {
    logger.logError(error, { context: 'create_report', userId: req.user?.id });
    res.status(500).json({
      success: false,
      message: 'Failed to create report',
    });
  }
});

module.exports = router;
