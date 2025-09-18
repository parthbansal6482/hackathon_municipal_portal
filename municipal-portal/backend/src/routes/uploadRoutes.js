const express = require('express');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const { v4: uuidv4 } = require('uuid');

const { authenticateToken } = require('../middleware/auth');
const { database } = require('../config/database');
const logger = require('../utils/logger');

const router = express.Router();

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Configure multer for memory storage
const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: {
    fileSize: parseInt(process.env.MAX_FILE_SIZE) || 10 * 1024 * 1024, // 10MB default
    files: 5, // Max 5 files per request
  },
  fileFilter: (req, file, cb) => {
    // Check file type
    const allowedTypes = /jpeg|jpg|png|gif|pdf|doc|docx|txt|zip|rar/;
    const extname = allowedTypes.test(file.originalname.toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);

    if (mimetype && extname) {
      return cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only images, PDFs, documents, and archives are allowed.'));
    }
  },
});

// @route   POST /api/upload/image
// @desc    Upload image files
// @access  Private
router.post('/image', authenticateToken, upload.array('images', 5), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No files uploaded',
      });
    }

    const uploadPromises = req.files.map(async (file) => {
      try {
        const uploadResult = await cloudinary.uploader.upload(
          `data:${file.mimetype};base64,${file.buffer.toString('base64')}`,
          {
            folder: 'municipal-portal/images',
            public_id: `${uuidv4()}`,
            resource_type: 'auto',
            transformation: [
              { quality: 'auto' },
              { fetch_format: 'auto' },
            ],
          }
        );

        // Save file info to database
        const fileUpload = await database.getClient().fileUpload.create({
          data: {
            filename: uploadResult.public_id,
            originalName: file.originalname,
            mimeType: file.mimetype,
            size: file.size,
            url: uploadResult.secure_url,
            publicId: uploadResult.public_id,
            uploadedBy: req.user.id,
            entityType: req.body.entityType || 'general',
            entityId: req.body.entityId,
          },
        });

        return {
          id: fileUpload.id,
          filename: fileUpload.filename,
          originalName: fileUpload.originalName,
          url: fileUpload.url,
          size: fileUpload.size,
          mimeType: fileUpload.mimeType,
        };
      } catch (uploadError) {
        logger.logError(uploadError, { 
          context: 'cloudinary_upload', 
          userId: req.user.id,
          fileName: file.originalname,
        });
        throw uploadError;
      }
    });

    const uploadResults = await Promise.all(uploadPromises);

    logger.logAuthentication(req.user.id, 'images_uploaded', true, {
      count: uploadResults.length,
      entityType: req.body.entityType,
      entityId: req.body.entityId,
    });

    res.json({
      success: true,
      message: 'Images uploaded successfully',
      data: uploadResults,
    });
  } catch (error) {
    logger.logError(error, { context: 'image_upload', userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to upload images',
    });
  }
});

// @route   POST /api/upload/document
// @desc    Upload document files
// @access  Private
router.post('/document', authenticateToken, upload.array('documents', 5), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No files uploaded',
      });
    }

    const uploadPromises = req.files.map(async (file) => {
      try {
        const uploadResult = await cloudinary.uploader.upload(
          `data:${file.mimetype};base64,${file.buffer.toString('base64')}`,
          {
            folder: 'municipal-portal/documents',
            public_id: `${uuidv4()}`,
            resource_type: 'raw',
          }
        );

        // Save file info to database
        const fileUpload = await database.getClient().fileUpload.create({
          data: {
            filename: uploadResult.public_id,
            originalName: file.originalname,
            mimeType: file.mimetype,
            size: file.size,
            url: uploadResult.secure_url,
            publicId: uploadResult.public_id,
            uploadedBy: req.user.id,
            entityType: req.body.entityType || 'general',
            entityId: req.body.entityId,
          },
        });

        return {
          id: fileUpload.id,
          filename: fileUpload.filename,
          originalName: fileUpload.originalName,
          url: fileUpload.url,
          size: fileUpload.size,
          mimeType: fileUpload.mimeType,
        };
      } catch (uploadError) {
        logger.logError(uploadError, { 
          context: 'document_upload', 
          userId: req.user.id,
          fileName: file.originalname,
        });
        throw uploadError;
      }
    });

    const uploadResults = await Promise.all(uploadPromises);

    logger.logAuthentication(req.user.id, 'documents_uploaded', true, {
      count: uploadResults.length,
      entityType: req.body.entityType,
      entityId: req.body.entityId,
    });

    res.json({
      success: true,
      message: 'Documents uploaded successfully',
      data: uploadResults,
    });
  } catch (error) {
    logger.logError(error, { context: 'document_upload', userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to upload documents',
    });
  }
});

// @route   DELETE /api/upload/:id
// @desc    Delete uploaded file
// @access  Private
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    const fileUpload = await database.getClient().fileUpload.findUnique({
      where: { id: req.params.id },
    });

    if (!fileUpload) {
      return res.status(404).json({
        success: false,
        message: 'File not found',
      });
    }

    // Check if user owns the file or is admin/manager
    if (fileUpload.uploadedBy !== req.user.id && !['ADMIN', 'MANAGER'].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    // Delete from Cloudinary
    if (fileUpload.publicId) {
      try {
        await cloudinary.uploader.destroy(fileUpload.publicId);
      } catch (cloudinaryError) {
        logger.logError(cloudinaryError, { 
          context: 'cloudinary_delete', 
          publicId: fileUpload.publicId,
        });
        // Continue with database deletion even if Cloudinary deletion fails
      }
    }

    // Delete from database
    await database.getClient().fileUpload.delete({
      where: { id: req.params.id },
    });

    logger.logAuthentication(req.user.id, 'file_deleted', true, {
      fileId: req.params.id,
      fileName: fileUpload.originalName,
    });

    res.json({
      success: true,
      message: 'File deleted successfully',
    });
  } catch (error) {
    logger.logError(error, { context: 'file_delete', userId: req.user.id, fileId: req.params.id });
    res.status(500).json({
      success: false,
      message: 'Failed to delete file',
    });
  }
});

// @route   GET /api/upload/files
// @desc    Get uploaded files for user or entity
// @access  Private
router.get('/files', authenticateToken, async (req, res) => {
  try {
    const { entityType, entityId, page = 1, limit = 20 } = req.query;
    const skip = (page - 1) * limit;

    const where = {
      uploadedBy: req.user.id, // Users can only see their own files
    };

    if (entityType) where.entityType = entityType;
    if (entityId) where.entityId = entityId;

    const [files, total] = await Promise.all([
      database.getClient().fileUpload.findMany({
        where,
        skip,
        take: parseInt(limit),
        orderBy: { createdAt: 'desc' },
      }),
      database.getClient().fileUpload.count({ where }),
    ]);

    res.json({
      success: true,
      data: files,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    logger.logError(error, { context: 'get_files', userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to fetch files',
    });
  }
});

module.exports = router;
