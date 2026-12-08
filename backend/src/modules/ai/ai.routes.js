"use strict";

const express = require("express");
const router = express.Router();
const controller = require("./ai.controller");
const { protect } = require("../../middleware/auth.middleware");
const { restrictTo } = require("../../middleware/rbac.middleware");
const { tenantStatusGuard, tenantIsolationGuard } = require("../../middleware/tenant.middleware");
const { optionalProtect } = require("../../utils/resolveTenantId");

// 1. Status & Real-Time Central AI Voice Engine ("Hey GBS" - Option A)
router.get("/status", controller.getStatus);
router.get("/system-memory", optionalProtect, controller.getSystemMemory);
router.get("/systems-registry", optionalProtect, controller.getSystemsRegistry);
router.post("/assistant-query", optionalProtect, controller.queryVoiceAssistant);
router.post("/command", optionalProtect, controller.queryVoiceAssistant);

// All subsequent routes require authentication and tenant guard
router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);

// 2. Telemetry
router.get("/telemetry", controller.getTelemetry);

// 3. Academic Diagnostics (Blueprint Box 9)
router.post("/diagnostics/student/:studentId", restrictTo("SUPER_ADMIN", "ADMIN", "TEACHER", "DEVELOPER"), controller.diagnoseStudent);
router.post("/diagnose", restrictTo("SUPER_ADMIN", "ADMIN", "TEACHER", "DEVELOPER"), controller.diagnoseStudent);
router.get("/diagnostics/cohort", restrictTo("SUPER_ADMIN", "ADMIN", "TEACHER", "DEVELOPER"), controller.diagnoseCohort);

// 4. Adaptive AI Study Plans (Blueprint Box 9)
router.post("/study-plans", restrictTo("SUPER_ADMIN", "ADMIN", "TEACHER", "DEVELOPER", "STUDENT"), controller.generateStudyPlan);
router.get("/study-plans", controller.getStudyPlans);
router.get("/study-plans/:studentId", controller.getStudyPlans);

// 5. Early Learning Interventions (Blueprint Box 9)
router.post("/interventions", restrictTo("SUPER_ADMIN", "ADMIN", "TEACHER", "DEVELOPER"), controller.createIntervention);
router.get("/interventions", restrictTo("SUPER_ADMIN", "ADMIN", "TEACHER", "DEVELOPER"), controller.getInterventions);
router.patch("/interventions/:id", restrictTo("SUPER_ADMIN", "ADMIN", "TEACHER", "DEVELOPER"), controller.updateInterventionStatus);

// 6. AI Developer Assistant, Architecture Sentinel & Hey GBS Telemetry Monitor
router.post("/confirm-action", controller.confirmVoiceAction);
router.get("/voice-monitor", restrictTo("DEVELOPER"), controller.getVoiceMonitor);
router.post("/developer/diagnostics", restrictTo("SUPER_ADMIN", "ADMIN", "DEVELOPER"), controller.runSystemDiagnostics);
router.get("/developer/diagnostics", restrictTo("SUPER_ADMIN", "ADMIN", "DEVELOPER"), controller.getSystemDiagnosticsHistory);

module.exports = router;
