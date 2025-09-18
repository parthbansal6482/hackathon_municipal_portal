const jwt = require('jsonwebtoken');
const logger = require('./logger');

/**
 * Generate JWT access token
 * @param {Object} payload - User data to encode
 * @param {string} expiresIn - Token expiration time
 * @returns {string} JWT token
 */
const generateAccessToken = (payload, expiresIn = process.env.JWT_EXPIRE || '7d') => {
  try {
    const token = jwt.sign(
      {
        userId: payload.id,
        email: payload.email,
        role: payload.role,
        type: 'access',
      },
      process.env.JWT_SECRET,
      { expiresIn }
    );

    logger.logAuthentication(payload.id, 'token_generated', true, {
      type: 'access',
      expiresIn,
    });

    return token;
  } catch (error) {
    logger.logError(error, { action: 'generate_access_token', userId: payload.id });
    throw new Error('Failed to generate access token');
  }
};

/**
 * Generate JWT refresh token
 * @param {Object} payload - User data to encode
 * @param {string} expiresIn - Token expiration time
 * @returns {string} JWT refresh token
 */
const generateRefreshToken = (payload, expiresIn = process.env.JWT_REFRESH_EXPIRE || '30d') => {
  try {
    const token = jwt.sign(
      {
        userId: payload.id,
        email: payload.email,
        type: 'refresh',
      },
      process.env.JWT_REFRESH_SECRET,
      { expiresIn }
    );

    logger.logAuthentication(payload.id, 'refresh_token_generated', true, {
      expiresIn,
    });

    return token;
  } catch (error) {
    logger.logError(error, { action: 'generate_refresh_token', userId: payload.id });
    throw new Error('Failed to generate refresh token');
  }
};

/**
 * Generate email verification token
 * @param {Object} payload - User data to encode
 * @returns {string} JWT verification token
 */
const generateEmailVerificationToken = (payload) => {
  try {
    const token = jwt.sign(
      {
        userId: payload.id,
        email: payload.email,
        type: 'email_verification',
      },
      process.env.JWT_SECRET,
      { expiresIn: '24h' }
    );

    return token;
  } catch (error) {
    logger.logError(error, { action: 'generate_email_verification_token', userId: payload.id });
    throw new Error('Failed to generate email verification token');
  }
};

/**
 * Generate password reset token
 * @param {Object} payload - User data to encode
 * @returns {string} JWT reset token
 */
const generatePasswordResetToken = (payload) => {
  try {
    const token = jwt.sign(
      {
        userId: payload.id,
        email: payload.email,
        type: 'password_reset',
      },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    return token;
  } catch (error) {
    logger.logError(error, { action: 'generate_password_reset_token', userId: payload.id });
    throw new Error('Failed to generate password reset token');
  }
};

/**
 * Verify JWT token
 * @param {string} token - JWT token to verify
 * @param {string} secret - Secret key for verification
 * @returns {Object} Decoded token payload
 */
const verifyToken = (token, secret = process.env.JWT_SECRET) => {
  try {
    const decoded = jwt.verify(token, secret);
    return decoded;
  } catch (error) {
    logger.logAuthentication(null, 'token_verification_failed', false, {
      error: error.message,
      type: error.name,
    });
    throw error;
  }
};

/**
 * Decode JWT token without verification (for expired tokens)
 * @param {string} token - JWT token to decode
 * @returns {Object} Decoded token payload
 */
const decodeToken = (token) => {
  try {
    const decoded = jwt.decode(token);
    return decoded;
  } catch (error) {
    logger.logError(error, { action: 'decode_token' });
    throw new Error('Failed to decode token');
  }
};

/**
 * Generate token pair (access + refresh)
 * @param {Object} user - User object
 * @returns {Object} Token pair
 */
const generateTokenPair = (user) => {
  try {
    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken(user);

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: process.env.JWT_EXPIRE || '7d',
    };
  } catch (error) {
    logger.logError(error, { action: 'generate_token_pair', userId: user.id });
    throw new Error('Failed to generate token pair');
  }
};

/**
 * Check if token is expired
 * @param {string} token - JWT token
 * @returns {boolean} True if token is expired
 */
const isTokenExpired = (token) => {
  try {
    const decoded = decodeToken(token);
    if (!decoded || !decoded.exp) {
      return true;
    }
    
    const currentTime = Math.floor(Date.now() / 1000);
    return decoded.exp < currentTime;
  } catch (error) {
    return true;
  }
};

/**
 * Get token expiration time
 * @param {string} token - JWT token
 * @returns {Date|null} Expiration date or null if invalid
 */
const getTokenExpiration = (token) => {
  try {
    const decoded = decodeToken(token);
    if (!decoded || !decoded.exp) {
      return null;
    }
    
    return new Date(decoded.exp * 1000);
  } catch (error) {
    return null;
  }
};

module.exports = {
  generateAccessToken,
  generateRefreshToken,
  generateEmailVerificationToken,
  generatePasswordResetToken,
  verifyToken,
  decodeToken,
  generateTokenPair,
  isTokenExpired,
  getTokenExpiration,
};
