"use strict";

const express = require("express");
const router = express.Router();
const controller = require("./audit.controller");
const { protect } = require("../../middleware/auth.middleware");
const { restrictTo } = require("../../middleware/rbac.middleware");

router.get("/status", (req, res, next) => controller.getStatus(req, res, next));
router.get("/logs", protect, restrictTo("ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "DEVELOPER"), (req, res, next) => controller.getAuditLogs(req, res, next));
router.get("/", protect, restrictTo("ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "DEVELOPER"), (req, res, next) => controller.getAuditLogs(req, res, next));

module.exports = router;
