const express = require('express');

const { authenticateToken, authorize } = require('../middleware/auth');
const { database } = require('../config/database');
const logger = require('../utils/logger');

const router = express.Router();

// @route   GET /api/analytics/dashboard
// @desc    Get dashboard analytics
// @access  Private (Manager/Admin only)
router.get('/dashboard', authenticateToken, authorize('MANAGER', 'ADMIN'), async (req, res) => {
  try {
    const { period = '30d' } = req.query;
    
    // Calculate date range
    const now = new Date();
    let startDate = new Date();
    
    switch (period) {
      case '7d':
        startDate.setDate(now.getDate() - 7);
        break;
      case '30d':
        startDate.setDate(now.getDate() - 30);
        break;
      case '90d':
        startDate.setDate(now.getDate() - 90);
        break;
      case '1y':
        startDate.setFullYear(now.getFullYear() - 1);
        break;
      default:
        startDate.setDate(now.getDate() - 30);
    }

    // Get report statistics
    const [
      totalReports,
      reportsByStatus,
      reportsByCategory,
      reportsByPriority,
      reportsOverTime,
      avgResolutionTime,
    ] = await Promise.all([
      // Total reports
      database.getClient().report.count({
        where: {
          submittedAt: { gte: startDate },
        },
      }),
      
      // Reports by status
      database.getClient().report.groupBy({
        by: ['status'],
        where: {
          submittedAt: { gte: startDate },
        },
        _count: { status: true },
      }),
      
      // Reports by category
      database.getClient().report.groupBy({
        by: ['category'],
        where: {
          submittedAt: { gte: startDate },
        },
        _count: { category: true },
      }),
      
      // Reports by priority
      database.getClient().report.groupBy({
        by: ['priority'],
        where: {
          submittedAt: { gte: startDate },
        },
        _count: { priority: true },
      }),
      
      // Reports over time (daily)
      database.getClient().$queryRaw`
        SELECT DATE(submitted_at) as date, COUNT(*) as count
        FROM reports 
        WHERE submitted_at >= ${startDate}
        GROUP BY DATE(submitted_at)
        ORDER BY date ASC
      `,
      
      // Average resolution time
      database.getClient().$queryRaw`
        SELECT AVG(EXTRACT(EPOCH FROM (resolved_at - submitted_at))/3600) as avg_hours
        FROM reports 
        WHERE resolved_at IS NOT NULL 
        AND submitted_at >= ${startDate}
      `,
    ]);

    // Get task statistics
    const [
      totalTasks,
      tasksByStatus,
      tasksByPriority,
      overdueTasks,
    ] = await Promise.all([
      database.getClient().task.count({
        where: {
          createdAt: { gte: startDate },
        },
      }),
      
      database.getClient().task.groupBy({
        by: ['status'],
        where: {
          createdAt: { gte: startDate },
        },
        _count: { status: true },
      }),
      
      database.getClient().task.groupBy({
        by: ['priority'],
        where: {
          createdAt: { gte: startDate },
        },
        _count: { priority: true },
      }),
      
      database.getClient().task.count({
        where: {
          status: { in: ['PENDING', 'IN_PROGRESS'] },
          dueDate: { lt: now },
        },
      }),
    ]);

    // Get user statistics
    const [
      totalUsers,
      activeUsers,
      usersByRole,
      usersByDepartment,
    ] = await Promise.all([
      database.getClient().user.count(),
      
      database.getClient().user.count({
        where: {
          status: 'ACTIVE',
          lastLoginAt: { gte: startDate },
        },
      }),
      
      database.getClient().user.groupBy({
        by: ['role'],
        _count: { role: true },
      }),
      
      database.getClient().user.groupBy({
        by: ['department'],
        where: {
          department: { not: null },
        },
        _count: { department: true },
      }),
    ]);

    res.json({
      success: true,
      data: {
        period,
        dateRange: {
          start: startDate,
          end: now,
        },
        reports: {
          total: totalReports,
          byStatus: reportsByStatus,
          byCategory: reportsByCategory,
          byPriority: reportsByPriority,
          overTime: reportsOverTime,
          avgResolutionTimeHours: avgResolutionTime[0]?.avg_hours || 0,
        },
        tasks: {
          total: totalTasks,
          byStatus: tasksByStatus,
          byPriority: tasksByPriority,
          overdue: overdueTasks,
        },
        users: {
          total: totalUsers,
          active: activeUsers,
          byRole: usersByRole,
          byDepartment: usersByDepartment,
        },
      },
    });
  } catch (error) {
    logger.logError(error, { context: 'dashboard_analytics', userId: req.user?.id });
    res.status(500).json({
      success: false,
      message: 'Failed to fetch dashboard analytics',
    });
  }
});

// @route   GET /api/analytics/reports
// @desc    Get detailed report analytics
// @access  Private (Manager/Admin only)
router.get('/reports', authenticateToken, authorize('MANAGER', 'ADMIN'), async (req, res) => {
  try {
    const { period = '30d', groupBy = 'category' } = req.query;
    
    // Calculate date range
    const now = new Date();
    let startDate = new Date();
    
    switch (period) {
      case '7d':
        startDate.setDate(now.getDate() - 7);
        break;
      case '30d':
        startDate.setDate(now.getDate() - 30);
        break;
      case '90d':
        startDate.setDate(now.getDate() - 90);
        break;
      case '1y':
        startDate.setFullYear(now.getFullYear() - 1);
        break;
      default:
        startDate.setDate(now.getDate() - 30);
    }

    const reports = await database.getClient().report.findMany({
      where: {
        submittedAt: { gte: startDate },
      },
      include: {
        assignedTo: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            department: true,
          },
        },
        createdBy: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
          },
        },
        _count: {
          select: {
            tasks: true,
            comments: true,
          },
        },
      },
    });

    res.json({
      success: true,
      data: {
        period,
        dateRange: {
          start: startDate,
          end: now,
        },
        reports,
      },
    });
  } catch (error) {
    logger.logError(error, { context: 'report_analytics', userId: req.user?.id });
    res.status(500).json({
      success: false,
      message: 'Failed to fetch report analytics',
    });
  }
});

// @route   GET /api/analytics/performance
// @desc    Get performance metrics
// @access  Private (Manager/Admin only)
router.get('/performance', authenticateToken, authorize('MANAGER', 'ADMIN'), async (req, res) => {
  try {
    const { period = '30d' } = req.query;
    
    // Calculate date range
    const now = new Date();
    let startDate = new Date();
    
    switch (period) {
      case '7d':
        startDate.setDate(now.getDate() - 7);
        break;
      case '30d':
        startDate.setDate(now.getDate() - 30);
        break;
      case '90d':
        startDate.setDate(now.getDate() - 90);
        break;
      case '1y':
        startDate.setFullYear(now.getFullYear() - 1);
        break;
      default:
        startDate.setDate(now.getDate() - 30);
    }

    // Performance metrics
    const [
      resolutionMetrics,
      userPerformance,
      departmentPerformance,
    ] = await Promise.all([
      // Resolution time metrics
      database.getClient().$queryRaw`
        SELECT 
          AVG(EXTRACT(EPOCH FROM (resolved_at - submitted_at))/3600) as avg_resolution_hours,
          MIN(EXTRACT(EPOCH FROM (resolved_at - submitted_at))/3600) as min_resolution_hours,
          MAX(EXTRACT(EPOCH FROM (resolved_at - submitted_at))/3600) as max_resolution_hours,
          PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (resolved_at - submitted_at))/3600) as median_resolution_hours
        FROM reports 
        WHERE resolved_at IS NOT NULL 
        AND submitted_at >= ${startDate}
      `,
      
      // User performance
      database.getClient().$queryRaw`
        SELECT 
          u.id,
          u.first_name,
          u.last_name,
          u.department,
          COUNT(r.id) as total_reports,
          COUNT(CASE WHEN r.status = 'RESOLVED' THEN 1 END) as resolved_reports,
          AVG(CASE WHEN r.resolved_at IS NOT NULL THEN EXTRACT(EPOCH FROM (r.resolved_at - r.submitted_at))/3600 END) as avg_resolution_hours
        FROM users u
        LEFT JOIN reports r ON u.id = r.assigned_to_id
        WHERE r.submitted_at >= ${startDate} OR r.submitted_at IS NULL
        GROUP BY u.id, u.first_name, u.last_name, u.department
        HAVING COUNT(r.id) > 0
        ORDER BY resolved_reports DESC
      `,
      
      // Department performance
      database.getClient().$queryRaw`
        SELECT 
          u.department,
          COUNT(r.id) as total_reports,
          COUNT(CASE WHEN r.status = 'RESOLVED' THEN 1 END) as resolved_reports,
          AVG(CASE WHEN r.resolved_at IS NOT NULL THEN EXTRACT(EPOCH FROM (r.resolved_at - r.submitted_at))/3600 END) as avg_resolution_hours
        FROM users u
        LEFT JOIN reports r ON u.id = r.assigned_to_id
        WHERE (r.submitted_at >= ${startDate} OR r.submitted_at IS NULL)
        AND u.department IS NOT NULL
        GROUP BY u.department
        HAVING COUNT(r.id) > 0
        ORDER BY resolved_reports DESC
      `,
    ]);

    res.json({
      success: true,
      data: {
        period,
        dateRange: {
          start: startDate,
          end: now,
        },
        resolutionMetrics: resolutionMetrics[0] || {},
        userPerformance,
        departmentPerformance,
      },
    });
  } catch (error) {
    logger.logError(error, { context: 'performance_analytics', userId: req.user?.id });
    res.status(500).json({
      success: false,
      message: 'Failed to fetch performance analytics',
    });
  }
});

module.exports = router;
