const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const { database } = require('../config/database');
const logger = require('../utils/logger');

let io = null;

/**
 * Initialize Socket.IO server
 * @param {Object} server - HTTP server instance
 * @returns {Object} Socket.IO instance
 */
const initializeSocketIO = (server) => {
  io = new Server(server, {
    cors: {
      origin: process.env.WS_CORS_ORIGIN || process.env.CORS_ORIGIN || 'http://localhost:3000',
      methods: ['GET', 'POST'],
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  // Authentication middleware for Socket.IO
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token || socket.handshake.headers.authorization?.split(' ')[1];
      
      if (!token) {
        return next(new Error('Authentication token required'));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      
      // Get user from database
      const user = await database.getClient().user.findUnique({
        where: { id: decoded.userId },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          status: true,
          department: true,
        },
      });

      if (!user || user.status !== 'ACTIVE') {
        return next(new Error('Invalid user or inactive account'));
      }

      socket.user = user;
      next();
    } catch (error) {
      logger.logError(error, { context: 'socket_authentication' });
      next(new Error('Authentication failed'));
    }
  });

  // Connection handling
  io.on('connection', (socket) => {
    logger.info('User connected via WebSocket', {
      userId: socket.user.id,
      socketId: socket.id,
      userRole: socket.user.role,
    });

    // Join user-specific room
    socket.join(`user:${socket.user.id}`);

    // Join department room if user has a department
    if (socket.user.department) {
      socket.join(`department:${socket.user.department}`);
    }

    // Join role-based rooms
    socket.join(`role:${socket.user.role}`);

    // Handle report updates
    socket.on('join_report', (reportId) => {
      socket.join(`report:${reportId}`);
      logger.debug('User joined report room', {
        userId: socket.user.id,
        reportId,
      });
    });

    socket.on('leave_report', (reportId) => {
      socket.leave(`report:${reportId}`);
      logger.debug('User left report room', {
        userId: socket.user.id,
        reportId,
      });
    });

    // Handle task updates
    socket.on('join_task', (taskId) => {
      socket.join(`task:${taskId}`);
      logger.debug('User joined task room', {
        userId: socket.user.id,
        taskId,
      });
    });

    socket.on('leave_task', (taskId) => {
      socket.leave(`task:${taskId}`);
      logger.debug('User left task room', {
        userId: socket.user.id,
        taskId,
      });
    });

    // Handle typing indicators
    socket.on('typing_start', (data) => {
      socket.to(data.room).emit('user_typing', {
        userId: socket.user.id,
        userName: `${socket.user.firstName} ${socket.user.lastName}`,
        room: data.room,
      });
    });

    socket.on('typing_stop', (data) => {
      socket.to(data.room).emit('user_stopped_typing', {
        userId: socket.user.id,
        room: data.room,
      });
    });

    // Handle disconnection
    socket.on('disconnect', (reason) => {
      logger.info('User disconnected from WebSocket', {
        userId: socket.user.id,
        socketId: socket.id,
        reason,
      });
    });

    // Handle errors
    socket.on('error', (error) => {
      logger.logError(error, {
        context: 'socket_error',
        userId: socket.user.id,
        socketId: socket.id,
      });
    });
  });

  return io;
};

/**
 * Emit notification to specific user
 * @param {string} userId - User ID
 * @param {string} event - Event name
 * @param {Object} data - Event data
 */
const emitToUser = (userId, event, data) => {
  if (!io) return;
  
  io.to(`user:${userId}`).emit(event, {
    ...data,
    timestamp: new Date().toISOString(),
  });

  logger.debug('Emitted to user', {
    userId,
    event,
    dataKeys: Object.keys(data),
  });
};

/**
 * Emit notification to department
 * @param {string} department - Department name
 * @param {string} event - Event name
 * @param {Object} data - Event data
 */
const emitToDepartment = (department, event, data) => {
  if (!io) return;
  
  io.to(`department:${department}`).emit(event, {
    ...data,
    timestamp: new Date().toISOString(),
  });

  logger.debug('Emitted to department', {
    department,
    event,
    dataKeys: Object.keys(data),
  });
};

/**
 * Emit notification to role
 * @param {string} role - User role
 * @param {string} event - Event name
 * @param {Object} data - Event data
 */
const emitToRole = (role, event, data) => {
  if (!io) return;
  
  io.to(`role:${role}`).emit(event, {
    ...data,
    timestamp: new Date().toISOString(),
  });

  logger.debug('Emitted to role', {
    role,
    event,
    dataKeys: Object.keys(data),
  });
};

/**
 * Emit notification to report room
 * @param {string} reportId - Report ID
 * @param {string} event - Event name
 * @param {Object} data - Event data
 */
const emitToReport = (reportId, event, data) => {
  if (!io) return;
  
  io.to(`report:${reportId}`).emit(event, {
    ...data,
    timestamp: new Date().toISOString(),
  });

  logger.debug('Emitted to report room', {
    reportId,
    event,
    dataKeys: Object.keys(data),
  });
};

/**
 * Emit notification to task room
 * @param {string} taskId - Task ID
 * @param {string} event - Event name
 * @param {Object} data - Event data
 */
const emitToTask = (taskId, event, data) => {
  if (!io) return;
  
  io.to(`task:${taskId}`).emit(event, {
    ...data,
    timestamp: new Date().toISOString(),
  });

  logger.debug('Emitted to task room', {
    taskId,
    event,
    dataKeys: Object.keys(data),
  });
};

/**
 * Broadcast notification to all connected users
 * @param {string} event - Event name
 * @param {Object} data - Event data
 */
const broadcast = (event, data) => {
  if (!io) return;
  
  io.emit(event, {
    ...data,
    timestamp: new Date().toISOString(),
  });

  logger.debug('Broadcasted to all users', {
    event,
    dataKeys: Object.keys(data),
  });
};

/**
 * Get connected users count
 * @returns {number} Number of connected users
 */
const getConnectedUsersCount = () => {
  if (!io) return 0;
  return io.engine.clientsCount;
};

/**
 * Get connected users by role
 * @param {string} role - User role
 * @returns {number} Number of connected users with the role
 */
const getConnectedUsersByRole = (role) => {
  if (!io) return 0;
  
  const sockets = io.sockets.sockets;
  let count = 0;
  
  sockets.forEach((socket) => {
    if (socket.user && socket.user.role === role) {
      count++;
    }
  });
  
  return count;
};

/**
 * Create notification in database and emit via socket
 * @param {Object} notificationData - Notification data
 */
const createAndEmitNotification = async (notificationData) => {
  try {
    const { database } = require('../config/database');
    
    // Create notification in database
    const notification = await database.getClient().notification.create({
      data: notificationData,
      include: {
        sender: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            profileImage: true,
          },
        },
        receiver: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            profileImage: true,
          },
        },
      },
    });

    // Emit notification to user
    emitToUser(notification.receiverId, 'new_notification', {
      notification,
    });

    logger.info('Notification created and emitted', {
      notificationId: notification.id,
      receiverId: notification.receiverId,
      type: notification.type,
    });

    return notification;
  } catch (error) {
    logger.logError(error, { context: 'create_and_emit_notification' });
    throw error;
  }
};

module.exports = {
  initializeSocketIO,
  emitToUser,
  emitToDepartment,
  emitToRole,
  emitToReport,
  emitToTask,
  broadcast,
  getConnectedUsersCount,
  getConnectedUsersByRole,
  createAndEmitNotification,
};
