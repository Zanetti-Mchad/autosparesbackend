const { body, param, query } = require('express-validator');
const { validationResult } = require('express-validator');

const inventoryValidationRules = {
  // Validation for getting inventory items
  getInventory: [
    query('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive integer').toInt(),
    query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100').toInt(),
    query('search').optional().trim().isLength({ max: 100 }).withMessage('Search query is too long'),
    query('category').optional().trim().isLength({ max: 50 }).withMessage('Invalid category ID'),
  ],

  // Validation for getting a single inventory item
  getInventoryItem: [
    param('id').isString().notEmpty().withMessage('Inventory ID is required')
  ],

  // Validation for creating an inventory item
  createInventoryItem: [
    body('name')
      .trim()
      .notEmpty().withMessage('Name is required')
      .isLength({ max: 255 }).withMessage('Name cannot be longer than 255 characters'),
    
    body('description')
      .optional()
      .isLength({ max: 1000 }).withMessage('Description cannot be longer than 1000 characters'),
    
    body('price')
      .isFloat({ min: 0 }).withMessage('Price must be a positive number')
      .toFloat(),
    
    body('quantity')
      .optional()
      .isInt({ min: 0 }).withMessage('Quantity must be a non-negative integer')
      .toInt(),
    
    body('stock')
      .optional()
      .isInt({ min: 0 }).withMessage('Stock must be a non-negative integer')
      .toInt(),
    
    body('category')
      .optional()
      .trim()
      .isLength({ max: 100 }).withMessage('Category name cannot be longer than 100 characters'),
    
    body('categoryId')
      .optional()
      .isString().withMessage('Category ID must be a string')
      .notEmpty().withMessage('Category ID cannot be empty'),
    
    body('size')
      .optional()
      .trim()
      .isLength({ max: 50 }).withMessage('Size cannot be longer than 50 characters'),
      
    body('photo')
      .optional()
      .isString().withMessage('Photo must be a string')
  ],

  // Validation for updating an inventory item
  updateInventoryItem: [
    param('id').isString().notEmpty().withMessage('Inventory ID is required'),
    
    body('name')
      .optional()
      .trim()
      .notEmpty().withMessage('Name cannot be empty')
      .isLength({ max: 255 }).withMessage('Name cannot be longer than 255 characters'),
    
    body('description')
      .optional()
      .isLength({ max: 1000 }).withMessage('Description cannot be longer than 1000 characters'),
    
    body('price')
      .optional()
      .isFloat({ min: 0 }).withMessage('Price must be a positive number')
      .toFloat(),
    
    body('quantity')
      .optional()
      .isInt({ min: 0 }).withMessage('Quantity must be a non-negative integer')
      .toInt(),
    
    body('categoryId')
      .optional()
      .isString().withMessage('Category ID must be a string')
      .notEmpty().withMessage('Category ID cannot be empty'),
      
    body('photo')
      .optional()
      .isString().withMessage('Photo must be a string'),
      
    body('isActive')
      .optional()
      .isBoolean().withMessage('isActive must be a boolean')
      .toBoolean()
  ],

  // Validation for deleting an inventory item
  deleteInventoryItem: [
    param('id').isString().notEmpty().withMessage('Inventory ID is required'),
  ],

  // Validation for restocking inventory
  restockInventory: [
    body('inventoryId')
      .isString().withMessage('Inventory ID is required')
      .notEmpty().withMessage('Inventory ID cannot be empty'),

    body('userId')
      .isString().withMessage('User ID is required')
      .notEmpty().withMessage('User ID cannot be empty'),

    // Either single entry fields OR batches[]
    body('batches')
      .optional()
      .isArray({ min: 1 }).withMessage('Batches must be a non-empty array'),
    body('batches.*.quantity')
      .optional()
      .isInt().withMessage('Batch quantity must be an integer')
      .toInt(),
    body('batches.*.unitCost')
      .optional()
      .isFloat({ min: 0 }).withMessage('Batch unit cost must be a positive number')
      .toFloat(),
    body('batches.*.supplier')
      .optional()
      .trim()
      .isLength({ max: 255 }).withMessage('Supplier name cannot be longer than 255 characters'),
    body('batches.*.notes')
      .optional()
      .trim()
      .isLength({ max: 2000 }).withMessage('Notes cannot be longer than 2000 characters'),
    body('batches.*.restockDate')
      .optional()
      .isISO8601().withMessage('restockDate must be a valid ISO date'),

    // Single-entry fallback fields (optional when batches provided)
    body('quantity')
      .optional()
      .isInt().withMessage('Quantity must be an integer')
      .toInt(),
    body('unitCost')
      .optional()
      .isFloat({ min: 0 }).withMessage('Unit cost must be a positive number')
      .toFloat(),
    body('supplier')
      .optional()
      .trim()
      .isLength({ max: 255 }).withMessage('Supplier name cannot be longer than 255 characters'),
    body('notes')
      .optional()
      .trim()
      .isLength({ max: 2000 }).withMessage('Notes cannot be longer than 2000 characters'),
  ],

  // Validation for getting categories
  getCategories: [
    query('isActive')
      .optional()
      .isIn(['true', 'false'])
      .withMessage('isActive must be either "true" or "false"'),
  ],

  // Validation for creating a category
  createCategory: [
    body('name')
      .trim()
      .notEmpty().withMessage('Name is required')
      .isLength({ max: 100 }).withMessage('Name cannot be longer than 100 characters'),
  ],

  // Validation for updating a category
  updateCategory: [
    param('id').isString().notEmpty().withMessage('Category ID is required'),
    
    body('name')
      .optional()
      .trim()
      .notEmpty().withMessage('Name cannot be empty')
      .isLength({ max: 100 }).withMessage('Name cannot be longer than 100 characters'),
    
    body('isActive')
      .optional()
      .isBoolean().withMessage('isActive must be a boolean'),
  ],

  // Validation for deleting a category
  deleteCategory: [
    param('id').isString().notEmpty().withMessage('Category ID is required'),
  ],
};

const validateRequest = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      status: {
        returnCode: 400,
        returnMessage: 'Validation failed',
        errors: errors.array()
      }
    });
  }
  next();
};

module.exports = {
  inventoryValidationRules,
  validateRequest
};
