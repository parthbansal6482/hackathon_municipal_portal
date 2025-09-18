const express = require('express');
const passport = require('passport');
const bcrypt = require('bcryptjs');
const { body, validationResult } = require('express-validator');
const rateLimit = require('express-rate-limit');
const crypto = require('crypto');

const { database } = require('../config/database');
const { authenticateToken, authRateLimit } = require('../middleware/auth');
const { generateTokenPair, verifyToken, generateEmailVerificationToken, generatePasswordResetToken } = require('../utils/jwt');
const { createAndEmitNotification } = require('../services/socketService');
const logger = require('../utils/logger');
const emailService = require('../services/emailService');

const router = express.Router();

// Rate limiting for auth endpoints
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // limit each IP to 5 requests per windowMs
  message: {
    success: false,
    message: 'Too many authentication attempts, please try again later.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Validation rules
const registerValidation = [
  body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
  body('firstName').trim().isLength({ min: 2 }).withMessage('First name is required'),
  body('lastName').trim().isLength({ min: 2 }).withMessage('Last name is required'),
  body('department').optional().trim().isLength({ min: 2 }),
];

const loginValidation = [
  body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('password').notEmpty().withMessage('Password is required'),
];

const forgotPasswordValidation = [
  body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
];

const resetPasswordValidation = [
  body('token').notEmpty().withMessage('Reset token is required'),
  body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
];

// @route   POST /api/auth/register
// @desc    Register a new user
// @access  Public (Admin only for staff registration)
router.post('/register', authLimiter, registerValidation, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array(),
      });
    }

    const { email, password, firstName, lastName, department, role = 'STAFF' } = req.body;

    // Check if user already exists
    const existingUser = await database.getClient().user.findUnique({
      where: { email },
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: 'User with this email already exists',
      });
    }

    // Hash password
    const saltRounds = 12;
    const hashedPassword = await bcrypt.hash(password, saltRounds);

    // Generate email verification token
    const emailVerifyToken = crypto.randomBytes(32).toString('hex');

    // Create user
    const user = await database.getClient().user.create({
      data: {
        email,
        password: hashedPassword,
        firstName,
        lastName,
        department,
        role,
        emailVerifyToken,
        status: 'PENDING', // Requires email verification
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        status: true,
        department: true,
        createdAt: true,
      },
    });

    // Send verification email
    try {
      await emailService.sendVerificationEmail(user.email, user.firstName, emailVerifyToken);
    } catch (emailError) {
      logger.logError(emailError, { context: 'send_verification_email', userId: user.id });
      // Don't fail registration if email fails
    }

    logger.logAuthentication(user.id, 'user_registered', true, {
      email: user.email,
      role: user.role,
    });

    res.status(201).json({
      success: true,
      message: 'User registered successfully. Please check your email for verification.',
      user,
    });
  } catch (error) {
    logger.logError(error, { context: 'user_registration' });
    res.status(500).json({
      success: false,
      message: 'Registration failed',
    });
  }
});

// @route   POST /api/auth/login
// @desc    Login user
// @access  Public
router.post('/login', authLimiter, loginValidation, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array(),
      });
    }

    const { email, password } = req.body;

    // Find user
    const user = await database.getClient().user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        password: true,
        firstName: true,
        lastName: true,
        role: true,
        status: true,
        department: true,
        profileImage: true,
        lastLoginAt: true,
        emailVerified: true,
      },
    });

    if (!user) {
      logger.logAuthentication(null, 'login_attempt', false, { email });
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials',
      });
    }

    // Check password
    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      logger.logAuthentication(user.id, 'login_attempt', false, { email });
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials',
      });
    }

    // Check user status
    if (user.status !== 'ACTIVE') {
      logger.logAuthentication(user.id, 'login_attempt', false, { 
        email, 
        status: user.status,
        reason: 'inactive_account' 
      });
      return res.status(401).json({
        success: false,
        message: 'Account is not active. Please contact administrator.',
      });
    }

    // Update last login
    await database.getClient().user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    // Generate tokens
    const tokens = generateTokenPair(user);

    // Remove password from response
    delete user.password;

    logger.logAuthentication(user.id, 'login_success', true, { email });

    res.json({
      success: true,
      message: 'Login successful',
      user,
      tokens,
    });
  } catch (error) {
    logger.logError(error, { context: 'user_login' });
    res.status(500).json({
      success: false,
      message: 'Login failed',
    });
  }
});

// @route   POST /api/auth/refresh
// @desc    Refresh access token
// @access  Public
router.post('/refresh', async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(401).json({
        success: false,
        message: 'Refresh token required',
      });
    }

    const decoded = verifyToken(refreshToken, process.env.JWT_REFRESH_SECRET);

    if (decoded.type !== 'refresh') {
      return res.status(401).json({
        success: false,
        message: 'Invalid refresh token',
      });
    }

    // Get user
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
        profileImage: true,
      },
    });

    if (!user || user.status !== 'ACTIVE') {
      return res.status(401).json({
        success: false,
        message: 'Invalid user or inactive account',
      });
    }

    // Generate new tokens
    const tokens = generateTokenPair(user);

    logger.logAuthentication(user.id, 'token_refreshed', true);

    res.json({
      success: true,
      message: 'Token refreshed successfully',
      user,
      tokens,
    });
  } catch (error) {
    logger.logError(error, { context: 'token_refresh' });
    res.status(401).json({
      success: false,
      message: 'Invalid refresh token',
    });
  }
});

// @route   POST /api/auth/logout
// @desc    Logout user
// @access  Private
router.post('/logout', authenticateToken, async (req, res) => {
  try {
    logger.logAuthentication(req.user.id, 'logout', true);
    
    res.json({
      success: true,
      message: 'Logout successful',
    });
  } catch (error) {
    logger.logError(error, { context: 'user_logout', userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Logout failed',
    });
  }
});

// @route   GET /api/auth/me
// @desc    Get current user
// @access  Private
router.get('/me', authenticateToken, async (req, res) => {
  try {
    const user = await database.getClient().user.findUnique({
      where: { id: req.user.id },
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
      user,
    });
  } catch (error) {
    logger.logError(error, { context: 'get_current_user', userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to get user information',
    });
  }
});

// @route   POST /api/auth/verify-email
// @desc    Verify email address
// @access  Public
router.post('/verify-email', async (req, res) => {
  try {
    const { token } = req.body;

    if (!token) {
      return res.status(400).json({
        success: false,
        message: 'Verification token required',
      });
    }

    const user = await database.getClient().user.findFirst({
      where: { emailVerifyToken: token },
    });

    if (!user) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired verification token',
      });
    }

    // Update user
    await database.getClient().user.update({
      where: { id: user.id },
      data: {
        emailVerified: true,
        emailVerifyToken: null,
        status: 'ACTIVE',
      },
    });

    logger.logAuthentication(user.id, 'email_verified', true);

    res.json({
      success: true,
      message: 'Email verified successfully',
    });
  } catch (error) {
    logger.logError(error, { context: 'email_verification' });
    res.status(500).json({
      success: false,
      message: 'Email verification failed',
    });
  }
});

// @route   POST /api/auth/forgot-password
// @desc    Send password reset email
// @access  Public
router.post('/forgot-password', authLimiter, forgotPasswordValidation, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array(),
      });
    }

    const { email } = req.body;

    const user = await database.getClient().user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
      },
    });

    if (!user) {
      // Don't reveal if email exists or not
      return res.json({
        success: true,
        message: 'If the email exists, a password reset link has been sent.',
      });
    }

    // Generate reset token
    const resetToken = crypto.randomBytes(32).toString('hex');
    const resetExpires = new Date(Date.now() + 3600000); // 1 hour

    await database.getClient().user.update({
      where: { id: user.id },
      data: {
        resetPasswordToken: resetToken,
        resetPasswordExpires: resetExpires,
      },
    });

    // Send reset email
    try {
      await emailService.sendPasswordResetEmail(user.email, user.firstName, resetToken);
    } catch (emailError) {
      logger.logError(emailError, { context: 'send_password_reset_email', userId: user.id });
      // Clear reset token if email fails
      await database.getClient().user.update({
        where: { id: user.id },
        data: {
          resetPasswordToken: null,
          resetPasswordExpires: null,
        },
      });
      throw new Error('Failed to send reset email');
    }

    logger.logAuthentication(user.id, 'password_reset_requested', true);

    res.json({
      success: true,
      message: 'If the email exists, a password reset link has been sent.',
    });
  } catch (error) {
    logger.logError(error, { context: 'forgot_password' });
    res.status(500).json({
      success: false,
      message: 'Failed to process password reset request',
    });
  }
});

// @route   POST /api/auth/reset-password
// @desc    Reset password with token
// @access  Public
router.post('/reset-password', authLimiter, resetPasswordValidation, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array(),
      });
    }

    const { token, password } = req.body;

    const user = await database.getClient().user.findFirst({
      where: {
        resetPasswordToken: token,
        resetPasswordExpires: {
          gt: new Date(),
        },
      },
    });

    if (!user) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired reset token',
      });
    }

    // Hash new password
    const saltRounds = 12;
    const hashedPassword = await bcrypt.hash(password, saltRounds);

    // Update user
    await database.getClient().user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        resetPasswordToken: null,
        resetPasswordExpires: null,
      },
    });

    logger.logAuthentication(user.id, 'password_reset', true);

    res.json({
      success: true,
      message: 'Password reset successfully',
    });
  } catch (error) {
    logger.logError(error, { context: 'reset_password' });
    res.status(500).json({
      success: false,
      message: 'Password reset failed',
    });
  }
});

// Google OAuth routes
router.get('/google', passport.authenticate('google', {
  scope: ['profile', 'email'],
}));

router.get('/google/callback',
  passport.authenticate('google', { failureRedirect: `${process.env.FRONTEND_URL}/login?error=oauth_failed` }),
  async (req, res) => {
    try {
      const tokens = generateTokenPair(req.user);
      
      // Redirect to frontend with tokens
      const redirectUrl = `${process.env.FRONTEND_URL}/auth/callback?token=${tokens.accessToken}&refresh=${tokens.refreshToken}`;
      res.redirect(redirectUrl);
    } catch (error) {
      logger.logError(error, { context: 'google_oauth_callback' });
      res.redirect(`${process.env.FRONTEND_URL}/login?error=oauth_failed`);
    }
  }
);

module.exports = router;
