"use strict";

const express = require("express");
const router = express.Router();
const dataMigrationService = require("./data-migration.service");
const { protect } = require("../../middleware/auth.middleware");
const { restrictTo } = require("../../middleware/rbac.middleware");
const { tenantStatusGuard, tenantIsolationGuard } = require("../../middleware/tenant.middleware");

router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);
router.use(restrictTo('ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'DEVELOPER'));

router.post("/import", async (req, res, next) => {
  try {
    const { tenantId, entityType, fileBase64 } = req.body || {};
    if (!entityType || !fileBase64) {
      return res.status(400).json({ success: false, status: "fail", message: "entityType and fileBase64 are required." });
    }
    const scopedTid = String(req.user?.role || '').toUpperCase() === 'DEVELOPER' ? (tenantId || req.tenantId) : (req.tenantId || req.user?.tenantId || 1);
    const fileBuffer = Buffer.from(fileBase64, "base64");
    const result = await dataMigrationService.processMigrationJob(scopedTid, entityType, fileBuffer);
    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
});

router.post("/validate-mapping", async (req, res, next) => {
  try {
    const { mapping } = req.body || {};
    if (!mapping || typeof mapping !== "object") {
      return res.status(400).json({ success: false, status: "fail", message: "mapping object is required." });
    }
    const result = await dataMigrationService.validateFieldMapping(mapping);
    return res.status(200).json({ success: true, result });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
