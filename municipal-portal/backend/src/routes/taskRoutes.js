const express = require('express');
const { body, validationResult } = require('express-validator');

const { authenticateToken, authorize } = require('../middleware/auth');
const { database } = require('../config/database');
const logger = require('../utils/logger');
const { emitToTask, emitToUser, createAndEmitNotification } = require('../services/socketService');

const router = express.Router();

// @route   GET /api/tasks
// @desc    Get all tasks (with pagination and filtering)
// @access  Private
router.get('/', authenticateToken, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const priority = req.query.priority;
    const status = req.query.status;
    const assignedTo = req.query.assignedTo;
    const reportId = req.query.reportId;
    const search = req.query.search;

    const skip = (page - 1) * limit;

    // Build where clause
    const where = {};

    // Role-based filtering
    if (req.user.role === 'STAFF') {
      where.assignedToId = req.user.id;
    }

    if (priority) where.priority = priority;
    if (status) where.status = status;
    if (assignedTo) where.assignedToId = assignedTo;
    if (reportId) where.reportId = reportId;
    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [tasks, total] = await Promise.all([
      database.getClient().task.findMany({
        where,
        skip,
        take: limit,
        include: {
          report: {
            select: {
              id: true,
              title: true,
              status: true,
              category: true,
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
          assignedTo: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              profileImage: true,
              department: true,
            },
          },
          _count: {
            select: {
              comments: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      database.getClient().task.count({ where }),
    ]);

    res.json({
      success: true,
      data: tasks,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    logger.logError(error, { context: 'get_tasks', userId: req.user?.id });
    res.status(500).json({
      success: false,
      message: 'Failed to fetch tasks',
    });
  }
});

// @route   GET /api/tasks/:id
// @desc    Get task by ID
// @access  Private
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const task = await database.getClient().task.findUnique({
      where: { id: req.params.id },
      include: {
        report: {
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
        },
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

    if (!task) {
      return res.status(404).json({
        success: false,
        message: 'Task not found',
      });
    }

    // Check access permissions
    if (req.user.role === 'STAFF' && task.assignedToId !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    res.json({
      success: true,
      data: task,
    });
  } catch (error) {
    logger.logError(error, { context: 'get_task_by_id', userId: req.user?.id, taskId: req.params.id });
    res.status(500).json({
      success: false,
      message: 'Failed to fetch task',
    });
  }
});

// @route   POST /api/tasks
// @desc    Create a new task
// @access  Private (Manager/Admin only)
router.post('/', authenticateToken, authorize('MANAGER', 'ADMIN'), [
  body('title').trim().isLength({ min: 5, max: 200 }).withMessage('Title must be between 5 and 200 characters'),
  body('description').trim().isLength({ min: 10 }).withMessage('Description must be at least 10 characters'),
  body('assignedToId').isUUID().withMessage('Valid assignee is required'),
  body('priority').optional().isIn(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).withMessage('Invalid priority'),
  body('dueDate').optional().isISO8601().withMessage('Invalid due date format'),
  body('reportId').optional().isUUID().withMessage('Invalid report ID'),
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
      assignedToId,
      priority = 'MEDIUM',
      dueDate,
      reportId,
      estimatedHours,
      attachments = [],
    } = req.body;

    // Verify assignee exists and is active
    const assignee = await database.getClient().user.findUnique({
      where: { id: assignedToId },
      select: { id: true, firstName: true, lastName: true, status: true },
    });

    if (!assignee || assignee.status !== 'ACTIVE') {
      return res.status(400).json({
        success: false,
        message: 'Invalid assignee',
      });
    }

    const task = await database.getClient().task.create({
      data: {
        title,
        description,
        assignedToId,
        priority,
        dueDate: dueDate ? new Date(dueDate) : null,
        reportId,
        estimatedHours,
        attachments,
        createdById: req.user.id,
      },
      include: {
        report: {
          select: {
            id: true,
            title: true,
            status: true,
            category: true,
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
    emitToTask(task.id, 'task_created', {
      task,
      action: 'created',
      userId: req.user.id,
    });

    // Notify assignee
    await createAndEmitNotification({
      type: 'TASK_ASSIGNED',
      title: 'New Task Assigned',
      message: `You have been assigned a new task: ${title}`,
      senderId: req.user.id,
      receiverId: assignedToId,
      metadata: {
        taskId: task.id,
        priority,
        dueDate,
      },
    });

    logger.logAuthentication(req.user.id, 'task_created', true, {
      taskId: task.id,
      assignedToId,
      priority,
    });

    res.status(201).json({
      success: true,
      message: 'Task created successfully',
      data: task,
    });
  } catch (error) {
    logger.logError(error, { context: 'create_task', userId: req.user?.id });
    res.status(500).json({
      success: false,
      message: 'Failed to create task',
    });
  }
});

module.exports = router;
