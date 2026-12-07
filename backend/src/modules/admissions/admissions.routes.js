'use strict';

const express = require('express');
const router = express.Router();
const controller = require('./admissions.controller');
const { protect } = require('../../middleware/auth.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');
const { tenantStatusGuard, tenantIsolationGuard } = require('../../middleware/tenant.middleware');
const { optionalProtect } = require('../../utils/resolveTenantId');

// 1. Public or Prospective Inquiry Endpoints (Unauthenticated families OR Authenticated users)
router.get('/status', controller.getStatus);
router.post('/inquiry', optionalProtect, controller.createInquiry);
router.post('/', optionalProtect, controller.createInquiry);

// All operational & read routes require authentication and tenant isolation
router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);

const ADMISSIONS_VIEW_ROLES = [
  'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR',
  'SECRETARY', 'STAFF', 'HR', 'ACCOUNTANT', 'DEVELOPER'
];
const ADMISSIONS_LIST_AND_SELF_ROLES = [...ADMISSIONS_VIEW_ROLES, 'PARENT'];
const ADMISSIONS_MANAGE_ROLES = [
  'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR',
  'SECRETARY', 'STAFF', 'DEVELOPER'
];
const ADMISSIONS_DECISION_ROLES = [
  'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'
];

// 2. Applications Pipeline Query & Analytics
router.get('/analytics', restrictTo(...ADMISSIONS_VIEW_ROLES), controller.getAnalytics);
router.get('/', restrictTo(...ADMISSIONS_LIST_AND_SELF_ROLES), controller.getApplications);

router.post('/batch-delete', restrictTo(...ADMISSIONS_DECISION_ROLES), controller.batchDeleteApplications);

// 3. Application Lifecycle Actions
router.route('/:id')
  .get(restrictTo(...ADMISSIONS_LIST_AND_SELF_ROLES), controller.getApplicationById)
  .patch(restrictTo(...ADMISSIONS_MANAGE_ROLES), controller.updateApplication)
  .put(restrictTo(...ADMISSIONS_MANAGE_ROLES), controller.updateApplication);

router.post('/:id/apply', restrictTo(...ADMISSIONS_MANAGE_ROLES), controller.submitApplication);
router.post('/:id/documents', restrictTo(...ADMISSIONS_MANAGE_ROLES), controller.uploadDocument);
router.patch('/documents/:documentId/verify', restrictTo(...ADMISSIONS_MANAGE_ROLES), controller.verifyDocument);
router.post('/:id/schedule-interview', restrictTo(...ADMISSIONS_MANAGE_ROLES), controller.scheduleInterview);
router.post('/:id/approve', restrictTo(...ADMISSIONS_DECISION_ROLES), controller.approveApplication);
router.post('/:id/reject', restrictTo(...ADMISSIONS_DECISION_ROLES), controller.rejectApplication);
router.delete('/:id', restrictTo(...ADMISSIONS_DECISION_ROLES), controller.deleteApplication);

module.exports = router;