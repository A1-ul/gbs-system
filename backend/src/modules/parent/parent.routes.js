'use strict';

const express = require('express');
const router = express.Router();
const controller = require('./parent.controller');
const { protect } = require('../../middleware/auth.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');
const { tenantStatusGuard, tenantIsolationGuard } = require('../../middleware/tenant.middleware');

router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);

// 1. Parent viewing their own children
router.get('/my-children', controller.getMyChildren);
router.get('/children', controller.getMyChildren);

// 2. Parent viewing specific child's overview (attendance, online classes, homework)
router.get('/children/:studentId/overview', controller.getChildOverview);

const EMERGENCY_SEARCH_ROLES = [
  'SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR',
  'TEACHER', 'SECRETARY', 'CLINIC_DOCTOR', 'CLINIC_NURSE',
  'STAFF', 'HR', 'DEVELOPER'
];

const PARENT_SELF_OPS_ROLES = [
  'PARENT', 'SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'
];
const ACADEMIC_RELEASE_ROLES = [
  'SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'TEACHER', 'SECRETARY', 'DEVELOPER'
];

// 3. Authorized School Emergency Locator search by phone number (strictly blocked for Student/Alumni/Parent)
router.get('/emergency-search', restrictTo(...EMERGENCY_SEARCH_ROLES), controller.searchEmergencyContact);
router.post('/emergency-search', restrictTo(...EMERGENCY_SEARCH_ROLES), controller.searchEmergencyContact);
router.get('/search', restrictTo(...EMERGENCY_SEARCH_ROLES), controller.searchEmergencyContact);
router.post('/search', restrictTo(...EMERGENCY_SEARCH_ROLES), controller.searchEmergencyContact);
router.get('/live-location', restrictTo(...PARENT_SELF_OPS_ROLES), controller.getMyLiveLocation);
router.post('/live-location', restrictTo(...PARENT_SELF_OPS_ROLES), controller.updateLiveLocation);

// 3b. Cross-device Parent Operations (Transcripts, Archived Meetings, Campus Security Alerts)
router.get('/transcript-requests', restrictTo('PARENT', ...ACADEMIC_RELEASE_ROLES), controller.getTranscriptRequests);
router.post('/transcript-requests', restrictTo(...PARENT_SELF_OPS_ROLES), controller.createTranscriptRequest);
router.patch('/transcript-requests/:id/release', restrictTo(...ACADEMIC_RELEASE_ROLES), controller.releaseTranscriptRequest);

router.get('/archived-meetings', restrictTo(...PARENT_SELF_OPS_ROLES), controller.getArchivedMeetings);
router.post('/archived-meetings/:meetingId/archive', restrictTo(...PARENT_SELF_OPS_ROLES), controller.archiveMeeting);
router.delete('/archived-meetings/:meetingId', restrictTo(...PARENT_SELF_OPS_ROLES), controller.restoreArchivedMeeting);

router.get('/emergency-alerts', restrictTo('PARENT', ...EMERGENCY_SEARCH_ROLES), controller.getEmergencyAlerts);
router.post('/emergency-alert', restrictTo(...PARENT_SELF_OPS_ROLES), controller.dispatchEmergencyAlert);

// 4. Admin managing parent-student links
router.get('/links', restrictTo('SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'SECRETARY', 'DEVELOPER'), controller.getAllParentLinks);
router.post('/link', restrictTo('SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'SECRETARY', 'DEVELOPER'), controller.linkParentStudent);

module.exports = router;