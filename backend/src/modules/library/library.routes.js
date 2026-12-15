'use strict';

const express = require('express');
const router = express.Router();
const controller = require('./library.controller');
const { protect } = require('../../middleware/auth.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');
const { tenantStatusGuard, tenantIsolationGuard } = require('../../middleware/tenant.middleware');

const LIBRARY_OPERATOR_ROLES = [
  'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR',
  'TEACHER', 'STAFF', 'SECRETARY', 'HR', 'DEVELOPER'
];

const LIBRARY_BORROWER_ROLES = [...LIBRARY_OPERATOR_ROLES, 'STUDENT'];

router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);

// Telemetry & stats
router.get('/stats', controller.getStats);

// Student / User Self-Service Own Loans
router.get('/my-loans', controller.getMyLoans);

// Loan lifecycle (Staff/Teachers/Leadership process any checkout/return; Students may borrow/return ONLY their own loans)
router.get('/loans', restrictTo(...LIBRARY_OPERATOR_ROLES), controller.getLoans);
router.post('/borrow', restrictTo(...LIBRARY_BORROWER_ROLES), controller.borrow);
router.post('/return', restrictTo(...LIBRARY_BORROWER_ROLES), controller.returnBook);
router.post('/return/:loanId', restrictTo(...LIBRARY_BORROWER_ROLES), controller.returnBook);

// Book Catalog (All authenticated school roles can browse; only operators can add/edit/delete)
router.get('/', controller.getAll);
router.get('/books', controller.getAll);
router.get('/:id', controller.getById);
router.post('/', restrictTo(...LIBRARY_OPERATOR_ROLES), controller.create);
router.post('/books', restrictTo(...LIBRARY_OPERATOR_ROLES), controller.create);
router.put('/:id', restrictTo(...LIBRARY_OPERATOR_ROLES), controller.update);
router.delete('/:id', restrictTo(...LIBRARY_OPERATOR_ROLES), controller.remove);

module.exports = router;