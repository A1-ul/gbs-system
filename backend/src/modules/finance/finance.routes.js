'use strict';

const express = require('express');
const financeController = require('./finance.controller');
const { protect } = require('../../middleware/auth.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');
const { tenantStatusGuard, tenantIsolationGuard } = require('../../middleware/tenant.middleware');

const router = express.Router();

// 1. Status Check
router.get('/status', financeController.getStatus);

// All subsequent routes require authentication and tenant isolation
router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);

const BURSAR_OPS_ROLES = ['SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'ACCOUNTANT', 'DEVELOPER'];

// 2. Financial Telemetry & Key Ratios (Blueprint Box 15)
router.get('/telemetry', restrictTo(...BURSAR_OPS_ROLES), financeController.getFinancialTelemetry);

// 3. Fee Schedules & Institutional Tariffs (Blueprint Box 14)
router.get('/fee-structures', financeController.getFeeStructures);
router.post('/fee-structures', restrictTo(...BURSAR_OPS_ROLES), financeController.createFeeStructure);

// 4. Student Invoicing & Accounts Receivable (Blueprint Box 14)
router.get('/invoices', financeController.getInvoices);
router.post('/invoices', restrictTo(...BURSAR_OPS_ROLES), financeController.generateInvoice);
router.get('/invoices/:id', financeController.getInvoiceById);

// 5. Payments & Gateway Transactions (Blueprint Box 14 & 15)
// Direct Bursar settlement recording is strictly restricted to Bursar/Admin roles;
// Students & Parents settle fees via /api/v1/payments/initiate (verified payment gateway flow).
router.post('/payments', restrictTo(...BURSAR_OPS_ROLES), financeController.recordPayment);
router.get('/payments', financeController.getPayments);

// 6. Operating Expenses & Permanent Expense Archive
router.get('/expenses', restrictTo(...BURSAR_OPS_ROLES), financeController.getExpenses);
router.post('/expenses', restrictTo(...BURSAR_OPS_ROLES), financeController.createExpense);
router.get('/expenses/archived', restrictTo(...BURSAR_OPS_ROLES), financeController.getArchivedExpenses);
router.post('/expenses/:id/archive', restrictTo(...BURSAR_OPS_ROLES), financeController.archiveExpense);

// 7. HR Salary Grading & Loans
router.get('/salary-grades', restrictTo(...BURSAR_OPS_ROLES, 'HR'), financeController.getSalaryGrades);
router.post('/salary-grades', restrictTo(...BURSAR_OPS_ROLES, 'HR'), financeController.createSalaryGrade);
router.get('/salary-profiles', restrictTo(...BURSAR_OPS_ROLES, 'HR'), financeController.getEmployeeSalaryProfiles);
router.get('/loans', restrictTo(...BURSAR_OPS_ROLES, 'HR', 'TEACHER', 'STAFF', 'SECRETARY', 'CLINIC_DOCTOR', 'CLINIC_NURSE'), financeController.getLoanApplications);
router.post('/loans', restrictTo(...BURSAR_OPS_ROLES, 'HR', 'TEACHER', 'STAFF', 'SECRETARY', 'CLINIC_DOCTOR', 'CLINIC_NURSE'), financeController.createLoanApplication);

// 8. Class Fee Collection Matrix & Increments (Requirement 8)
router.get('/class-fee-matrix', restrictTo(...BURSAR_OPS_ROLES, 'SECRETARY'), financeController.getClassFeeMatrix);
router.post('/class-fee-increment', restrictTo(...BURSAR_OPS_ROLES), financeController.updateClassFeeIncrement);
router.put('/class-fee-increment', restrictTo(...BURSAR_OPS_ROLES), financeController.updateClassFeeIncrement);
router.post('/class-fee-matrix/apply-increment', restrictTo(...BURSAR_OPS_ROLES), financeController.updateClassFeeIncrement);

// 8b. Debtor Registry, Arrears Holds, Headmaster Procurements & Fiscal Year Archives (Cross-Device)
router.get('/debtors', restrictTo(...BURSAR_OPS_ROLES), financeController.getDebtors);
router.post('/debtors/:studentId/remind', restrictTo(...BURSAR_OPS_ROLES), financeController.sendDebtorReminder);
router.post('/debtors/:studentId/clear-hold', restrictTo(...BURSAR_OPS_ROLES), financeController.clearDebtorHold);

router.get('/procurements', restrictTo(...BURSAR_OPS_ROLES), financeController.getProcurements);
router.post('/procurements', restrictTo(...BURSAR_OPS_ROLES), financeController.createProcurement);

router.get('/fiscal-years', restrictTo(...BURSAR_OPS_ROLES), financeController.getFiscalYears);
router.post('/fiscal-years/wrap', restrictTo(...BURSAR_OPS_ROLES), financeController.wrapFiscalYear);
router.post('/fiscal-years/start-next', restrictTo(...BURSAR_OPS_ROLES), financeController.startNextFiscalYear);

// 9. Cross-Dashboard Alumni Endowment Gifts & Pledges (Alumni <-> Accountant Live Sync)
router.get('/alumni-gifts', restrictTo('ALUMNI', 'ACCOUNTANT', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'), financeController.getAlumniGifts);
router.post('/alumni-gifts', restrictTo('ALUMNI', 'ACCOUNTANT', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'), financeController.createAlumniGift);
router.patch('/alumni-gifts/:id', restrictTo('ACCOUNTANT', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'), financeController.updateAlumniGift);
router.delete('/alumni-gifts/:id', restrictTo('ACCOUNTANT', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'), financeController.deleteAlumniGift);

module.exports = router;