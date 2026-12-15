'use strict';

const express = require('express');
const router = express.Router();
const controller = require('./attendance.controller');
const { protect } = require('../../middleware/auth.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');
const { tenantStatusGuard, tenantIsolationGuard } = require('../../middleware/tenant.middleware');

// Public / Health status
router.get('/status', controller.getStatus);

// Authenticated & Tenant Protected routes
router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);

const LEADERSHIP_ROLES = ['SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'];

// 1. Analytics & Trends
router.get(
  '/analytics',
  restrictTo(...LEADERSHIP_ROLES, 'TEACHER'),
  controller.getAttendanceAnalytics
);

// 2. Class Roster for Attendance Marking
router.get(
  '/classes/:classId/roster',
  restrictTo(...LEADERSHIP_ROLES, 'TEACHER'),
  controller.getClassRoster
);

// 3. Mark Batch Attendance (Teachers, Admins)
router.post(
  '/mark',
  restrictTo(...LEADERSHIP_ROLES, 'TEACHER'),
  controller.markBatchAttendance
);
router.post(
  '/single',
  restrictTo(...LEADERSHIP_ROLES, 'TEACHER'),
  controller.markSingleAttendance
);
router.post(
  '/batch',
  restrictTo(...LEADERSHIP_ROLES, 'TEACHER'),
  controller.markBatchAttendance
);

// 4. Retrieve Class Attendance Records & Metrics
router.get(
  '/classes/:classId',
  restrictTo(...LEADERSHIP_ROLES, 'TEACHER'),
  controller.getClassAttendance
);

// 5. Retrieve Student Personal Attendance History
router.get(
  '/students/:studentId',
  controller.getStudentAttendance
);

// 6. Weekly Attendance Report Submission & Headmaster Cross-Checking
router.get(
  '/weekly-reports',
  restrictTo(...LEADERSHIP_ROLES, 'TEACHER'),
  controller.getWeeklyReports
);

router.post(
  '/weekly-reports/submit',
  restrictTo(...LEADERSHIP_ROLES, 'TEACHER'),
  controller.submitWeeklyReport
);

router.patch(
  '/weekly-reports/:reportId/cross-check',
  restrictTo(...LEADERSHIP_ROLES),
  controller.crossCheckWeeklyReport
);

// 7. Staff Clock-In / Clock-Out Attendance (Including Clinic Doctors & Nurses)
router.use('/staff', require('./staffAttendance.routes'));

module.exports = router;

