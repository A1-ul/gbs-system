"use strict";

const express = require("express");
const router = express.Router();
const controller = require("./sms.controller");
const { protect } = require('../../middleware/auth.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');
const { tenantStatusGuard, tenantIsolationGuard } = require('../../middleware/tenant.middleware');

const SMS_LOG_ROLES = [
  'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR',
  'SECRETARY', 'STAFF', 'HR', 'ACCOUNTANT', 'TEACHER',
  'CLINIC_DOCTOR', 'CLINIC_NURSE', 'DOCTOR', 'NURSE', 'CLINIC', 'DEVELOPER'
];

// Public status & onboarding/recovery OTP verification endpoints
router.get("/status", controller.getStatus);
router.get("/", controller.getStatus);
router.post("/send-otp", controller.sendOTP);
router.post("/verify-otp", controller.verifyOTP);

// Authenticated SMS dispatch, logs & personal inbox
router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);

router.post("/send", controller.sendSMS);
router.post("/send-school-sms", restrictTo(...SMS_LOG_ROLES), controller.sendSchoolSMS);
router.post("/direct-send", controller.sendDirectSMS);
router.post("/direct", controller.sendDirectSMS);
router.get("/direct-logs", restrictTo(...SMS_LOG_ROLES), controller.getLogs);
router.get("/logs", restrictTo(...SMS_LOG_ROLES), controller.getLogs);
router.get('/inbox', controller.getInbox);
router.patch('/inbox/:id/read', controller.markInboxRead);

module.exports = router;
