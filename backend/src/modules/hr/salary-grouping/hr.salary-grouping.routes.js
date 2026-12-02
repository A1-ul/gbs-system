"use strict";

const express = require("express");
const router = express.Router();
const controller = require("./hr.salary-grouping.controller");
const { protect } = require("../../../middleware/auth.middleware");
const { restrictTo } = require("../../../middleware/rbac.middleware");
const { tenantStatusGuard, tenantIsolationGuard } = require("../../../middleware/tenant.middleware");

const HR_FINANCE_ROLES = [
  'HR', 'ACCOUNTANT', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'DEVELOPER'
];

router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);
router.use(restrictTo(...HR_FINANCE_ROLES));

router.get("/qualification-levels", controller.getQualificationLevels);
router.get("/salary-grades", controller.getSalaryGrades);
router.post("/calculate", controller.calculateSalary);
router.post("/assign-profile", controller.assignProfile);

module.exports = router;
