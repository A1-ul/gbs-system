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

const ACADEMIC_AI_STAFF_ROLES = ["SUPER_ADMIN", "ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "TEACHER", "DEVELOPER"];

// 3. Academic Diagnostics (Blueprint Box 9)
router.post("/diagnostics/student/:studentId", restrictTo(...ACADEMIC_AI_STAFF_ROLES), controller.diagnoseStudent);
router.post("/diagnose", restrictTo(...ACADEMIC_AI_STAFF_ROLES), controller.diagnoseStudent);
router.get("/diagnostics/cohort", restrictTo(...ACADEMIC_AI_STAFF_ROLES), controller.diagnoseCohort);

// 4. Adaptive AI Study Plans (Blueprint Box 9)
router.post("/study-plans", restrictTo(...ACADEMIC_AI_STAFF_ROLES, "STUDENT"), controller.generateStudyPlan);
router.get("/study-plans", restrictTo(...ACADEMIC_AI_STAFF_ROLES, "STUDENT"), controller.getStudyPlans);
router.get("/study-plans/:studentId", restrictTo(...ACADEMIC_AI_STAFF_ROLES, "STUDENT"), controller.getStudyPlans);

// 5. Early Learning Interventions (Blueprint Box 9)
router.post("/interventions", restrictTo(...ACADEMIC_AI_STAFF_ROLES), controller.createIntervention);
router.get("/interventions", restrictTo(...ACADEMIC_AI_STAFF_ROLES), controller.getInterventions);
router.patch("/interventions/:id", restrictTo(...ACADEMIC_AI_STAFF_ROLES), controller.updateInterventionStatus);

// 6. AI Developer Assistant, Architecture Sentinel & Hey GBS Telemetry Monitor
router.post("/confirm-action", controller.confirmVoiceAction);
router.get("/voice-monitor", restrictTo("DEVELOPER"), controller.getVoiceMonitor);
router.post("/developer/diagnostics", restrictTo("DEVELOPER"), controller.runSystemDiagnostics);
router.get("/developer/diagnostics", restrictTo("DEVELOPER"), controller.getSystemDiagnosticsHistory);

module.exports = router;
