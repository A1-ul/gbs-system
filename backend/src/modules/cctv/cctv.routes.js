const express = require('express');
const router = express.Router();
const cctvController = require('./cctv.controller');
const { protect } = require('../../middleware/auth.middleware');
const { tenantStatusGuard, tenantIsolationGuard } = require('../../middleware/tenant.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');

const CCTV_VIEW_ROLES = ['ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'STAFF', 'HR', 'SECRETARY', 'DEVELOPER'];
const CCTV_MANAGE_ROLES = ['ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'STAFF', 'DEVELOPER'];

router.use(protect, tenantStatusGuard, tenantIsolationGuard);

router.get('/streams', restrictTo(...CCTV_VIEW_ROLES), cctvController.getStreams);
router.post('/streams', restrictTo(...CCTV_MANAGE_ROLES), cctvController.createStream);
router.get('/streams/:id', restrictTo(...CCTV_VIEW_ROLES), cctvController.getStreamById);
router.patch('/streams/:id/status', restrictTo(...CCTV_MANAGE_ROLES), cctvController.updateStreamStatus);

router.get('/events', restrictTo(...CCTV_VIEW_ROLES), cctvController.getGateEvents);
router.post('/events', restrictTo(...CCTV_MANAGE_ROLES), cctvController.recordGateEvent);
router.patch('/events/:id/flag', restrictTo(...CCTV_MANAGE_ROLES), cctvController.toggleFlagEvent);

router.get('/stats', restrictTo(...CCTV_VIEW_ROLES), cctvController.getStats);

// Auto-Recorded CCTV Footage Vault (Save / Play / Download / Delete)
router.get('/recordings', restrictTo(...CCTV_VIEW_ROLES), cctvController.getRecordings);
router.post('/recordings', restrictTo(...CCTV_MANAGE_ROLES), cctvController.saveRecording);
router.get('/recordings/:id/media', restrictTo(...CCTV_VIEW_ROLES), cctvController.streamRecordingMedia);
router.delete('/recordings/:id', restrictTo(...CCTV_MANAGE_ROLES), cctvController.deleteRecording);

module.exports = router;