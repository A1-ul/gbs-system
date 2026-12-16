"use strict";

const service = require("./ai.service");
const systemMemoryAssistant = require("./systemMemoryAssistant.service");
const centralIntelligenceEngine = require("./centralIntelligenceEngine.service");
const { AppError } = require("../../middleware/error.middleware");
const prisma = require("../../core/database/prisma.client");
const logger = require("../../utils/logger") || console;

function resolveScopedTenantId(req) {
    const isDev = String(req.user?.role || "").toUpperCase() === "DEVELOPER";
    const authTid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
    const reqTidRaw = req.query?.tenantId ?? req.body?.tenantId ?? req.headers?.["x-tenant-id"];
    if (!isDev && reqTidRaw !== undefined && reqTidRaw !== null && String(reqTidRaw).trim() !== "") {
        const parsed = parseInt(reqTidRaw, 10);
        if (!Number.isInteger(parsed) || parsed <= 0) {
            throw new AppError("Invalid tenantId.", 400);
        }
        if (parsed !== authTid) {
            throw new AppError("Cross-tenant AI analytics access is strictly forbidden.", 403);
        }
    }
    if (isDev && reqTidRaw !== undefined && reqTidRaw !== null && String(reqTidRaw).trim() !== "") {
        return parseInt(reqTidRaw, 10) || authTid;
    }
    return authTid;
}

async function resolveStudentSelfNumericId(req, tenantId) {
    const rawId = Number(req.user?.id);
    if (Number.isInteger(rawId) && rawId > 0) return rawId;
    const email = String(req.user?.email || "").trim().toLowerCase();
    if (!email) return null;
    try {
        const dbU = await prisma.user.findFirst({
            where: { tenantId: parseInt(tenantId, 10) || 1, email },
            select: { id: true }
        });
        return dbU?.id || null;
    } catch {
        return null;
    }
}

/**
 * AI Controller (Blueprint Box 9 & 10)
 */

async function getStatus(req, res, next) {
    try {
        const data = await service.getStatus();
        return res.status(200).json({
            success: true,
            data,
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        if (logger.error) logger.error("AI_CONTROLLER_ERROR", { message: error.message });
        return next(error);
    }
}

async function diagnoseStudent(req, res, next) {
    try {
        const tenantId = resolveScopedTenantId(req);
        const studentId = req.params.studentId || req.body.studentId;
        const evaluatedById = String(req.user?.role || "").toUpperCase() === "DEVELOPER" ? null : (req.user?.id || null);

        if (!studentId) {
            return res.status(400).json({
                success: false,
                message: "studentId is required for diagnostic evaluation."
            });
        }

        const report = await service.diagnoseStudent(tenantId, studentId, evaluatedById);
        return res.status(201).json({
            success: true,
            message: "Student academic diagnostic evaluation completed successfully.",
            data: report
        });
    } catch (error) {
        if (logger.error) logger.error("AI_DIAGNOSE_STUDENT_ERROR", { message: error.message });
        return next(error);
    }
}

async function diagnoseCohort(req, res, next) {
    try {
        const tenantId = resolveScopedTenantId(req);
        const classId = req.query.classId || req.params.classId || null;

        const cohortData = await service.diagnoseCohort(tenantId, classId);
        return res.status(200).json({
            success: true,
            data: cohortData
        });
    } catch (error) {
        if (logger.error) logger.error("AI_DIAGNOSE_COHORT_ERROR", { message: error.message });
        return next(error);
    }
}

async function generateStudyPlan(req, res, next) {
    try {
        const tenantId = resolveScopedTenantId(req);
        const roleUpper = String(req.user?.role || "").toUpperCase();
        let studentId = req.body.studentId || req.params.studentId;
        const generatedById = roleUpper === "DEVELOPER" ? null : (req.user?.id || null);

        if (roleUpper === "STUDENT") {
            const selfId = await resolveStudentSelfNumericId(req, tenantId);
            if (studentId !== undefined && studentId !== null && String(studentId).trim() !== "") {
                if (!/^\d+$/.test(String(studentId).trim())) {
                    return res.status(400).json({ success: false, message: "studentId must be a valid positive integer." });
                }
                if (selfId && Number(studentId) !== selfId) {
                    return res.status(403).json({ success: false, message: "Students may only generate study plans for their own account." });
                }
            }
            studentId = selfId || studentId;
        }

        if (!studentId) {
            return res.status(400).json({
                success: false,
                message: "studentId is required to generate an adaptive study plan."
            });
        }

        const studyPlan = await service.generateStudyPlan(tenantId, studentId, req.body, generatedById);
        return res.status(201).json({
            success: true,
            message: "Adaptive study plan generated successfully.",
            data: studyPlan
        });
    } catch (error) {
        if (logger.error) logger.error("AI_GENERATE_STUDY_PLAN_ERROR", { message: error.message });
        return next(error);
    }
}

async function getStudyPlans(req, res, next) {
    try {
        const tenantId = resolveScopedTenantId(req);
        const roleUpper = String(req.user?.role || "").toUpperCase();
        let studentId = req.params.studentId || req.query.studentId || null;

        if (roleUpper === "STUDENT") {
            const selfId = await resolveStudentSelfNumericId(req, tenantId);
            if (studentId !== null && String(studentId).trim() !== "") {
                if (!/^\d+$/.test(String(studentId).trim())) {
                    return res.status(400).json({ success: false, message: "studentId must be a valid positive integer." });
                }
                if (selfId && Number(studentId) !== selfId) {
                    return res.status(403).json({ success: false, message: "Students may only view their own AI study plans." });
                }
            }
            studentId = selfId || -1;
        }

        const plans = await service.getStudyPlans(tenantId, studentId);
        return res.status(200).json({
            success: true,
            count: plans.length,
            data: plans
        });
    } catch (error) {
        if (logger.error) logger.error("AI_GET_STUDY_PLANS_ERROR", { message: error.message });
        return next(error);
    }
}

async function createIntervention(req, res, next) {
    try {
        const tenantId = resolveScopedTenantId(req);
        const createdById = String(req.user?.role || "").toUpperCase() === "DEVELOPER" ? null : (req.user?.id || null);

        if (!req.body.studentId) {
            return res.status(400).json({
                success: false,
                message: "studentId is required to create an intervention alert."
            });
        }

        const intervention = await service.createIntervention(tenantId, req.body, createdById);
        return res.status(201).json({
            success: true,
            message: "Learning intervention alert created successfully.",
            data: intervention
        });
    } catch (error) {
        if (logger.error) logger.error("AI_CREATE_INTERVENTION_ERROR", { message: error.message });
        return next(error);
    }
}

async function getInterventions(req, res, next) {
    try {
        const tenantId = resolveScopedTenantId(req);
        const filters = {
            status: req.query.status,
            severity: req.query.severity,
            studentId: req.query.studentId
        };

        const list = await service.getInterventions(tenantId, filters);
        return res.status(200).json({
            success: true,
            count: list.length,
            data: list
        });
    } catch (error) {
        if (logger.error) logger.error("AI_GET_INTERVENTIONS_ERROR", { message: error.message });
        return next(error);
    }
}

async function updateInterventionStatus(req, res, next) {
    try {
        const tenantId = resolveScopedTenantId(req);
        const { id } = req.params;
        const { status, actionNotes } = req.body;
        const updatedById = String(req.user?.role || "").toUpperCase() === "DEVELOPER" ? null : (req.user?.id || null);

        if (!status) {
            return res.status(400).json({
                success: false,
                message: "status is required (OPEN, IN_PROGRESS, RESOLVED, DISMISSED)."
            });
        }

        const updated = await service.updateInterventionStatus(tenantId, id, status, actionNotes, updatedById);
        return res.status(200).json({
            success: true,
            message: `Intervention ${id} updated to ${status}.`,
            data: updated
        });
    } catch (error) {
        if (logger.error) logger.error("AI_UPDATE_INTERVENTION_ERROR", { message: error.message });
        return next(error);
    }
}

async function runSystemDiagnostics(req, res, next) {
    try {
        const tenantId = req.body?.tenantId ? parseInt(req.body.tenantId, 10) || null : null;
        const scanType = req.body?.scanType || "FULL_ARCHITECTURE";
        const executedById = String(req.user?.role || "").toUpperCase() === "DEVELOPER" ? null : (req.user?.id || null);

        const scan = await service.runSystemDiagnostics(tenantId, scanType, executedById);
        return res.status(201).json({
            success: true,
            message: "AI Developer Architecture & System Diagnostics completed successfully.",
            data: scan
        });
    } catch (error) {
        if (logger.error) logger.error("AI_RUN_SYSTEM_DIAGNOSTICS_ERROR", { message: error.message });
        return next(error);
    }
}

async function getSystemDiagnosticsHistory(req, res, next) {
    try {
        const limit = req.query.limit || 10;
        const history = await service.getSystemDiagnosticsHistory(limit);
        return res.status(200).json({
            success: true,
            count: history.length,
            data: history
        });
    } catch (error) {
        if (logger.error) logger.error("AI_GET_DIAGNOSTICS_HISTORY_ERROR", { message: error.message });
        return next(error);
    }
}

async function getTelemetry(req, res, next) {
    try {
        const tenantId = resolveScopedTenantId(req);
        const telemetry = await service.getTelemetry(tenantId);
        return res.status(200).json({
            success: true,
            data: telemetry
        });
    } catch (error) {
        if (logger.error) logger.error("AI_GET_TELEMETRY_ERROR", { message: error.message });
        return next(error);
    }
}

async function getSystemMemory(req, res, next) {
    try {
        const catalog = systemMemoryAssistant.getSystemMemoryCatalog(req);
        return res.status(200).json({ status: "success", data: catalog });
    } catch (error) {
        return next(error);
    }
}

async function getSystemsRegistry(req, res, next) {
    try {
        const registry = centralIntelligenceEngine.getUniversalSystemsRegistry();
        return res.status(200).json({ status: "success", data: registry });
    } catch (error) {
        return next(error);
    }
}

async function queryVoiceAssistant(req, res, next) {
    try {
        const query = req.body?.query || req.body?.question || req.body?.prompt || req.query?.q || "";
        const result = await centralIntelligenceEngine.processVoiceCommand(req, {
            ...(req.body || {}),
            query
        });
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function confirmVoiceAction(req, res, next) {
    try {
        const result = await centralIntelligenceEngine.confirmVoiceAction(req, req.body || {});
        if (result.status === "VALIDATION_ERROR") {
            return res.status(400).json({ status: "fail", message: result.spokenResponse, data: result });
        }
        if (result.status === "PERMISSION_DENIED") {
            return res.status(403).json({ status: "fail", message: result.spokenResponse, data: result });
        }
        if (result.status === "FAILED") {
            return res.status(404).json({ status: "fail", message: result.spokenResponse, data: result });
        }
        return res.status(200).json({ status: "success", data: result });
    } catch (error) {
        return next(error);
    }
}

async function getVoiceMonitor(req, res, next) {
    try {
        const data = await centralIntelligenceEngine.getDeveloperVoiceMonitor();
        return res.status(200).json({ status: "success", data });
    } catch (error) {
        return next(error);
    }
}

module.exports = {
    getStatus,
    getSystemMemory,
    getSystemsRegistry,
    queryVoiceAssistant,
    confirmVoiceAction,
    getVoiceMonitor,
    diagnoseStudent,
    diagnoseCohort,
    generateStudyPlan,
    getStudyPlans,
    createIntervention,
    getInterventions,
    updateInterventionStatus,
    runSystemDiagnostics,
    getSystemDiagnosticsHistory,
    getTelemetry
};
