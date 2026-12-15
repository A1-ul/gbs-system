'use strict';

const express = require('express');
const router = express.Router();
const positionsController = require('./positions.controller');
const { protect } = require('../../middleware/auth.middleware');
const { tenantStatusGuard, tenantIsolationGuard } = require('../../middleware/tenant.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');

const HEADMASTER_CHANCELLOR_ROLES = ['ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'];

router.use(protect, tenantStatusGuard, tenantIsolationGuard);

// Catalog & Authenticated User's Own Active Position Office
router.get('/catalog', positionsController.getCatalog);
router.get('/my-office', positionsController.getMyOffice);

// Assignable Staff Directory (Headmaster / Chancellor only)
router.get('/assignable-staff', restrictTo(...HEADMASTER_CHANCELLOR_ROLES), positionsController.listAssignableStaff);

// Position Directives & Official Reports
router.get('/work-logs', positionsController.listWorkLogs);
router.post('/work-logs', positionsController.createWorkLog);
router.patch('/work-logs/:id/review', positionsController.reviewWorkLog);

// Revoke appointment (must sit before /:id)
router.delete('/assignments/:assignmentId', restrictTo(...HEADMASTER_CHANCELLOR_ROLES), positionsController.revokeAssignment);

// Institutional Positions CRUD & Appointments
router.get('/', positionsController.listPositions);
router.post('/', restrictTo(...HEADMASTER_CHANCELLOR_ROLES), positionsController.createPosition);
router.put('/:id', restrictTo(...HEADMASTER_CHANCELLOR_ROLES), positionsController.updatePosition);
router.patch('/:id', restrictTo(...HEADMASTER_CHANCELLOR_ROLES), positionsController.updatePosition);
router.delete('/:id', restrictTo(...HEADMASTER_CHANCELLOR_ROLES), positionsController.deletePosition);
router.post('/:id/appoint', restrictTo(...HEADMASTER_CHANCELLOR_ROLES), positionsController.appointHolder);

module.exports = router;
