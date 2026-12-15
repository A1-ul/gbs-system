"use strict";

const express = require("express");
const router = express.Router();
const controller = require("./audit.controller");
const { protect } = require("../../middleware/auth.middleware");
const { restrictTo } = require("../../middleware/rbac.middleware");
const { tenantStatusGuard, tenantIsolationGuard } = require("../../middleware/tenant.middleware");

const AUDIT_ROLES = ["ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "DEVELOPER"];

router.get("/status", (req, res, next) => controller.getStatus(req, res, next));
router.get("/logs", protect, tenantStatusGuard, tenantIsolationGuard, restrictTo(...AUDIT_ROLES), (req, res, next) => controller.getAuditLogs(req, res, next));
router.get("/", protect, tenantStatusGuard, tenantIsolationGuard, restrictTo(...AUDIT_ROLES), (req, res, next) => controller.getAuditLogs(req, res, next));

module.exports = router;
