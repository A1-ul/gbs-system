"use strict";

const express = require("express");
const router = express.Router();
const controller = require("./loan-management.controller");
const { protect } = require("../../middleware/auth.middleware");
const { restrictTo } = require("../../middleware/rbac.middleware");
const { tenantStatusGuard, tenantIsolationGuard } = require("../../middleware/tenant.middleware");

const STAFF_AND_FINANCE_ROLES = [
  'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR',
  'ACCOUNTANT', 'HR', 'TEACHER', 'STAFF', 'SECRETARY',
  'CLINIC_DOCTOR', 'CLINIC_NURSE', 'DEVELOPER'
];

router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);
router.use(restrictTo(...STAFF_AND_FINANCE_ROLES));

router.get("/", controller.listApplications);
router.post("/apply", controller.submitApplication);
router.post("/credit-score", controller.evaluateCredit);
router.post("/repayment-schedule", controller.getSchedule);

module.exports = router;
