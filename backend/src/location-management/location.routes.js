"use strict";

const express = require("express");
const router = express.Router();
const locationTrackingService = require("./location-tracking.service");
const emergencyLocatorService = require("./emergency-locator.service");
const { protect } = require("../middleware/auth.middleware");
const { restrictTo } = require("../middleware/rbac.middleware");
const { tenantStatusGuard, tenantIsolationGuard } = require("../middleware/tenant.middleware");

const LOCATION_STAFF_ROLES = [
  'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL',
  'TEACHER', 'SECRETARY', 'STAFF', 'HR',
  'CLINIC_DOCTOR', 'CLINIC_NURSE', 'DEVELOPER'
];

router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);

router.get("/tenant-pins", restrictTo(...LOCATION_STAFF_ROLES), async (req, res, next) => {
  try {
    const locations = await locationTrackingService.getTenantLocations();
    return res.status(200).json({ success: true, locations });
  } catch (err) {
    return next(err);
  }
});

router.post("/student/update", async (req, res, next) => {
  try {
    const { tenantId, studentId, latitude, longitude, speed, batteryPct } = req.body || {};
    if (latitude === undefined || longitude === undefined) {
      return res.status(400).json({ success: false, status: "fail", message: "latitude and longitude are required." });
    }
    const scopedTid = String(req.user?.role || '').toUpperCase() === 'DEVELOPER' ? (tenantId || req.tenantId) : (req.tenantId || req.user?.tenantId || 1);
    const result = await locationTrackingService.updateStudentLocation(scopedTid, studentId || req.user?.id, latitude, longitude, speed, batteryPct);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

router.get("/emergency-search", restrictTo(...LOCATION_STAFF_ROLES), async (req, res, next) => {
  try {
    const { query } = req.query;
    const result = await emergencyLocatorService.searchStudentEmergencyLocation(query);
    return res.status(200).json({ success: true, result });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
