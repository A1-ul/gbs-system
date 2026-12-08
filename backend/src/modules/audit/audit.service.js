const prisma = require('../../core/database/prisma.client');
const logger = require("../../utils/logger") || console;
const {
    isDeveloperCaller,
    nonDeveloperAuditWhere,
    filterLogsForCaller
} = require("../../utils/developerConfidentialityFilter");

async function getStatus() {
    try {
        return {
            module: "audit",
            status: "OPERATIONAL",
            uptime: process.uptime(),
            timestamp: new Date().toISOString()
        };
    } catch (error) {
        if (logger.error) logger.error("AUDIT_SERVICE_ERROR", { message: error.message });
        throw error;
    }
}

async function getAuditLogs(options = {}, callerUser = null, callerTenantId = null) {
    try {
        const take = Math.min(100, parseInt(options.limit, 10) || 50);
        const skip = Math.max(0, parseInt(options.offset, 10) || 0);
        const isDev = isDeveloperCaller(callerUser);
        const tid = parseInt(callerTenantId || callerUser?.tenantId || 1, 10) || 1;
        
        let logs = [];
        try {
            const rawLogs = await prisma.auditLog.findMany({
                where: isDev ? {} : nonDeveloperAuditWhere(tid),
                include: {
                    user: { select: { id: true, firstName: true, lastName: true, role: true } }
                },
                orderBy: { createdAt: 'desc' },
                take: isDev ? take : take + 100,
                skip
            });
            logs = filterLogsForCaller(rawLogs, callerUser).slice(0, take);
        } catch (dbErr) {
            console.warn("Prisma auditLog query fallback:", dbErr.message);
        }

        return logs;
    } catch (error) {
        if (logger.error) logger.error("AUDIT_LOGS_FETCH_ERROR", { message: error.message });
        throw error;
    }
}

module.exports = {
    getStatus,
    getAuditLogs
};

