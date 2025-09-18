const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const JwtStrategy = require('passport-jwt').Strategy;
const ExtractJwt = require('passport-jwt').ExtractJwt;
const LocalStrategy = require('passport-local').Strategy;
const bcrypt = require('bcryptjs');

const { database } = require('./database');
const logger = require('../utils/logger');

// JWT Strategy
passport.use(new JwtStrategy({
  jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
  secretOrKey: process.env.JWT_SECRET,
}, async (payload, done) => {
  try {
    const user = await database.getClient().user.findUnique({
      where: { id: payload.userId },
      select: {
        id: true,
        email: true,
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

    if (user && user.status === 'ACTIVE') {
      return done(null, user);
    }

    return done(null, false);
  } catch (error) {
    logger.logError(error, { context: 'jwt_strategy' });
    return done(error, false);
  }
}));

// Local Strategy (for username/password login)
passport.use(new LocalStrategy({
  usernameField: 'email',
  passwordField: 'password',
}, async (email, password, done) => {
  try {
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
      return done(null, false, { message: 'Invalid credentials' });
    }

    if (user.status !== 'ACTIVE') {
      return done(null, false, { message: 'Account is not active' });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return done(null, false, { message: 'Invalid credentials' });
    }

    // Remove password from user object
    delete user.password;
    return done(null, user);
  } catch (error) {
    logger.logError(error, { context: 'local_strategy' });
    return done(error);
  }
}));

// Google OAuth Strategy
passport.use(new GoogleStrategy({
  clientID: process.env.GOOGLE_CLIENT_ID,
  clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  callbackURL: process.env.GOOGLE_CALLBACK_URL || '/api/auth/google/callback',
}, async (accessToken, refreshToken, profile, done) => {
  try {
    const { id, emails, name, photos } = profile;
    const email = emails[0].value;
    const firstName = name.givenName;
    const lastName = name.familyName;
    const profileImage = photos[0]?.value;

    // Check if user already exists with Google ID
    let user = await database.getClient().user.findUnique({
      where: { googleId: id },
      select: {
        id: true,
        email: true,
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

    if (user) {
      // Update last login and profile image if needed
      await database.getClient().user.update({
        where: { id: user.id },
        data: {
          lastLoginAt: new Date(),
          profileImage: profileImage || user.profileImage,
        },
      });

      user.profileImage = profileImage || user.profileImage;
      return done(null, user);
    }

    // Check if user exists with same email but different login method
    user = await database.getClient().user.findUnique({
      where: { email },
    });

    if (user) {
      // Link Google account to existing user
      await database.getClient().user.update({
        where: { id: user.id },
        data: {
          googleId: id,
          profileImage: profileImage || user.profileImage,
          emailVerified: true,
          status: 'ACTIVE',
        },
      });

      const updatedUser = await database.getClient().user.findUnique({
        where: { id: user.id },
        select: {
          id: true,
          email: true,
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

      return done(null, updatedUser);
    }

    // Create new user
    const newUser = await database.getClient().user.create({
      data: {
        googleId: id,
        email,
        firstName,
        lastName,
        profileImage,
        emailVerified: true,
        status: 'ACTIVE',
        role: 'STAFF', // Default role for OAuth users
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
        lastLoginAt: true,
        emailVerified: true,
      },
    });

    logger.logAuthentication(newUser.id, 'oauth_user_created', true, {
      provider: 'google',
      email: newUser.email,
    });

    return done(null, newUser);
  } catch (error) {
    logger.logError(error, { context: 'google_strategy', googleId: profile.id });
    return done(error);
  }
}));

// Serialize user for session
passport.serializeUser((user, done) => {
  done(null, user.id);
});

// Deserialize user from session
passport.deserializeUser(async (id, done) => {
  try {
    const user = await database.getClient().user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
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

    if (user && user.status === 'ACTIVE') {
      return done(null, user);
    }

    return done(null, false);
  } catch (error) {
    logger.logError(error, { context: 'deserialize_user', userId: id });
    return done(error);
  }
});

module.exports = passport;
