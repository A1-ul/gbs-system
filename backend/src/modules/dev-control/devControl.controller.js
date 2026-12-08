'use strict';

const jwt = require('jsonwebtoken');
const envConfig = require('../../core/config/env.config');
const devControlService = require('./devControl.service');
const prisma = require('../../core/database/prisma.client');

// 1. Master Developer Login & Session Initialization
// Enforces 2-Stage Developer Security Policy:
//  - Attempt #1 wrong -> 401 WARNING_1_OF_2 (1 attempt remaining; login remains enabled)
//  - Attempt #2 wrong -> 423 LOCKED_30_MINUTES (Developer Login disabled for 30 minutes)
//  - When 30 minutes end -> automatically re-enables; next wrong attempt -> 423 LOCKED_24_HOURS + 24-hour automatic Gmail ban
//  - Entering the exact authorized Developer Gmail & Password ALWAYS unlocks & authenticates (200 OK)
const devLogin = async (req, res, next) => {
  try {
    const { username, email, password, pinCode, capturedPhoto } = req.body || {};
    const cleanEmail = String(username || email || '').trim().toLowerCase();
    const cleanPassword = String(password || '').trim();
    const clientIp = String(req.headers['x-forwarded-for'] || req.ip || '127.0.0.1').split(',')[0].trim();

    if ((!cleanEmail || !cleanPassword) && !pinCode) {
      return res.status(400).json({
        success: false,
        status: 'fail',
        code: 'DEV_CREDENTIALS_REQUIRED',
        message: 'Please enter both your Developer Gmail and Security Password.'
      });
    }

    // Verify Developer Master Credentials strictly (must match authorized Gmail & Password, or valid biometric PIN)
    const authorizedEmail = String(process.env.DEVELOPER_EMAIL || 'gabosei48@gmail.com').trim().toLowerCase();
    const authorizedPassword = String(process.env.DEVELOPER_PASSWORD || '0543294615Gab').trim();
    const isMasterCredential = Boolean(
      cleanEmail &&
      cleanPassword &&
      cleanEmail === authorizedEmail &&
      cleanPassword === authorizedPassword
    );

    let securityLevel = 'LEVEL_5_DEVELOPER_ROOT';
    let pinValid = false;
    if (!isMasterCredential && pinCode && (!cleanEmail || cleanEmail === authorizedEmail)) {
      try {
        const pinVerification = await devControlService.verifyDevPin(pinCode);
        securityLevel = pinVerification.securityLevel;
        pinValid = true;
      } catch {
        pinValid = false;
      }
    }

    // 1a. Enforce 24-Hour Automatic Gmail Ban on any non-authorized banned Gmail BEFORE granting access
    if (!isMasterCredential && !pinValid && cleanEmail) {
      const banCheck = devControlService.isEmailBannedFromDeveloperPortal(cleanEmail);
      if (banCheck.banned && !banCheck.isAuthorizedDeveloperEmail) {
        const lockState = devControlService.getDeveloperLoginSecurityStatus(cleanEmail);
        if (banCheck.remainingSeconds > 0) {
          res.set('Retry-After', String(banCheck.remainingSeconds));
        }
        return res.status(403).json({
          success: false,
          status: 'fail',
          code: 'DEVELOPER_GMAIL_BANNED_24H',
          gmailBanned: true,
          bannedEmail: banCheck.email,
          bannedAt: banCheck.bannedAt,
          bannedUntil: banCheck.bannedUntil,
          remainingSeconds: banCheck.remainingSeconds,
          loginLocked: lockState.loginLocked,
          lockStage: lockState.lockStage,
          lockUntil: lockState.lockUntil,
          canUnlockWithAuthorizedCredentials: true,
          message: `Access Denied: The Gmail address "${banCheck.email}" has been automatically banned from the Developer Dashboard for 24 hours due to repeated unauthorized login attempts.`,
          data: lockState
        });
      }
    }

    // 1b. Check live time-evaluated Developer Login lockout (auto-unlocks when 30m or 24h expires)
    const lockState = devControlService.getDeveloperLoginSecurityStatus(cleanEmail);
    if (lockState.loginLocked && !isMasterCredential && !pinValid) {
      const failOutcome = await devControlService.recordDeveloperFailedLoginAttempt({
        attemptedEmail: cleanEmail || 'anonymous@unknown',
        capturedPhoto: capturedPhoto || null,
        location: req.body?.location || null,
        sourceIp: clientIp,
        userAgent: req.headers['user-agent'] || ''
      });
      if (failOutcome.remainingSeconds > 0) {
        res.set('Retry-After', String(failOutcome.remainingSeconds));
      }
      return res.status(423).json({
        success: false,
        status: 'locked',
        code: failOutcome.code,
        loginLocked: true,
        lockStage: failOutcome.lockStage,
        failedAttempts: failOutcome.failedAttempts,
        maxAttemptsBeforeLock: failOutcome.maxAttemptsBeforeLock,
        remainingAttempts: 0,
        lockedAt: failOutcome.lockedAt,
        lockUntil: failOutcome.lockUntil,
        lockDurationMinutes: failOutcome.lockDurationMinutes,
        remainingSeconds: failOutcome.remainingSeconds,
        gmailBanned: failOutcome.gmailBanned,
        bannedEmail: failOutcome.bannedEmail,
        bannedUntil: failOutcome.bannedUntil,
        canUnlockWithAuthorizedCredentials: true,
        lockEventId: failOutcome.lockEventId,
        locationSummary: failOutcome.event?.locationSummary || null,
        message: failOutcome.message,
        data: lockState
      });
    }

    // 1c. Invalid credentials while login page is open -> 2-attempt (30m) -> repeat post-30m (24h + Gmail ban)
    if (!isMasterCredential && !pinValid) {
      const failRes = await devControlService.recordDeveloperFailedLoginAttempt({
        attemptedEmail: cleanEmail || 'anonymous@unknown',
        capturedPhoto: capturedPhoto || null,
        location: req.body?.location || null,
        sourceIp: clientIp,
        userAgent: req.headers['user-agent'] || ''
      });
      if (failRes.remainingSeconds > 0) {
        res.set('Retry-After', String(failRes.remainingSeconds));
      }
      return res.status(failRes.httpStatus).json({
        success: false,
        status: failRes.loginLocked ? 'locked' : 'fail',
        code: failRes.code,
        loginLocked: failRes.loginLocked,
        lockStage: failRes.lockStage,
        failedAttempts: failRes.failedAttempts,
        maxAttemptsBeforeLock: failRes.maxAttemptsBeforeLock,
        remainingAttempts: failRes.remainingAttempts,
        escalateTo24HoursOnNextFailure: failRes.escalateTo24HoursOnNextFailure,
        lockedAt: failRes.lockedAt,
        lockUntil: failRes.lockUntil,
        lockDurationMinutes: failRes.lockDurationMinutes,
        remainingSeconds: failRes.remainingSeconds,
        gmailBanned: failRes.gmailBanned,
        bannedEmail: failRes.bannedEmail,
        bannedUntil: failRes.bannedUntil,
        canUnlockWithAuthorizedCredentials: true,
        lockEventId: failRes.lockEventId,
        locationSummary: failRes.event?.locationSummary || null,
        message: failRes.message
      });
    }

    // 1d. Authorized Developer credentials verified -> clear any active warning/30m/24h lock immediately
    devControlService.clearDeveloperLoginLockOnSuccess(authorizedEmail);

    const token = jwt.sign(
      {
        role: 'DEVELOPER',
        email: authorizedEmail,
        devId: 'DEV-GBS-MASTER',
        pinVerified: true,
        securityLevel
      },
      envConfig.jwt.secret,
      { expiresIn: '24h' }
    );
    const refreshToken = jwt.sign(
      {
        id: 1,
        role: 'DEVELOPER',
        email: authorizedEmail
      },
      envConfig.jwt.refreshSecret,
      { expiresIn: '30d' }
    );

    // Record login audit event
    await prisma.auditLog.create({
      data: {
        tenantId: 1,
        userId: null,
        module: 'DEV_CONTROL',
        action: 'DEVELOPER_LOGIN_AUTHENTICATED',
        details: `Developer session initialized for '${authorizedEmail}' with Level 5 root clearance`,
        ipAddress: clientIp
      }
    }).catch(() => { });

    res.status(200).json({
      success: true,
      status: 'success',
      code: 'DEVELOPER_LOGIN_VERIFIED',
      loginLocked: false,
      lockStage: 'NONE',
      token,
      refreshToken,
      developer: {
        id: 'DEV-GBS-ROOT',
        email: authorizedEmail,
        username: authorizedEmail,
        fullName: 'Gabriel Osei',
        securityClearance: 'LEVEL_5_DEVELOPER_ROOT',
        pinVerified: true
      }
    });
  } catch (error) {
    next(error);
  }
};

// 2. PIN Verification
const verifyPin = async (req, res, next) => {
  try {
    const result = await devControlService.verifyDevPin(req.body.pinCode);
    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// 3. Live System Telemetry
const getMetrics = async (req, res, next) => {
  try {
    const metrics = await devControlService.getSystemMetrics();
    res.status(200).json({
      status: 'success',
      data: metrics,
      metrics
    });
  } catch (error) {
    next(error);
  }
};

// 4. Developer Tenant Registration Console (Actual DB Counts)
const getTenantConsole = async (req, res, next) => {
  try {
    const counts = await devControlService.getTenantRegistrationConsole();
    res.status(200).json({
      status: 'success',
      data: counts
    });
  } catch (error) {
    next(error);
  }
};

// 5. Enterprise Countdown Engine
const getCountdowns = async (req, res, next) => {
  try {
    const countdowns = await devControlService.getTenantCountdowns();
    res.status(200).json({
      status: 'success',
      results: countdowns.length,
      data: { countdowns }
    });
  } catch (error) {
    next(error);
  }
};

// 6. Developer Tenant Command Center Actions
const tenantAction = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { action, ...params } = req.body;
    const result = await devControlService.developerTenantAction(id, action, params, req.user);
    res.status(200).json({
      status: 'success',
      data: { tenant: result }
    });
  } catch (error) {
    next(error);
  }
};

// 7. System Lock / Unlock
const toggleLock = async (req, res, next) => {
  try {
    const lock = await devControlService.toggleSystemLock(req.body.tenantId, req.body);
    res.status(200).json({
      status: 'success',
      data: { systemLock: lock }
    });
  } catch (error) {
    next(error);
  }
};

// 8. Trigger Encrypted System Backup
const triggerBackup = async (req, res, next) => {
  try {
    const backup = await devControlService.triggerSystemBackup(req.body.backupType, req.body.reason);
    res.status(201).json({
      status: 'success',
      data: { backup }
    });
  } catch (error) {
    next(error);
  }
};

// 9. Query System Backups (Real PostgreSQL rows + real disk snapshots — zero hardcoded mock backups)
const getBackups = async (req, res, next) => {
  try {
    const { listDatabaseBackups } = require('../../core/database/persistentStore');
    let dbBackups = [];
    let dbFailed = false;
    try {
      dbBackups = await prisma.systemBackup.findMany({
        orderBy: { createdAt: 'desc' },
        take: 50
      });
    } catch (dbErr) {
      dbFailed = true;
      console.warn('System backups DB lookup notice:', dbErr.message);
    }

    const diskBackups = (listDatabaseBackups() || []).map((f, idx) => ({
      id: `disk_${idx + 1}_${f.fileName}`,
      filename: f.fileName,
      fileSizeMb: Number(((f.fileSizeKb || 0) / 1024).toFixed(3)),
      backupType: 'SNAPSHOT_FILE',
      isEncrypted: false,
      storagePath: f.filePath || f.fileName,
      status: 'COMPLETED',
      createdAt: f.createdAt || f.timestamp || new Date().toISOString()
    }));

    if (dbFailed && diskBackups.length === 0) {
      return res.status(503).json({
        success: false,
        status: 'error',
        code: 'SYSTEM_DATABASE_UNAVAILABLE',
        message: 'Unable to retrieve system backups from PostgreSQL and no local snapshot files exist.'
      });
    }

    const merged = dbBackups.length > 0 ? dbBackups : diskBackups;
    return res.status(200).json({
      status: 'success',
      results: merged.length,
      data: { backups: merged }
    });
  } catch (error) {
    return next(error);
  }
};

// 10. Subscription Expiry & Auto-Lock Process
const autoLockProcess = async (req, res, next) => {
  try {
    const result = await devControlService.executeAutoLockAndBackup(req.body?.tenantId, req.body || {});
    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// 11. Remote Service Management
const serviceAction = async (req, res, next) => {
  try {
    const result = await devControlService.executeServiceAction(req.body.action, req.user);
    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// 12. Facial Liveness & Biometric Verification (Blueprint Box 11, Step 1b & 2b)
const facialVerify = async (req, res, next) => {
  try {
    const result = await devControlService.verifyFacialLiveness(req.body, req.ip);
    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// 13. System Infrastructure Alerts (Blueprint Box 9 & 10)
const getAlerts = async (req, res, next) => {
  try {
    const alerts = await devControlService.getSystemAlerts(req.query);
    res.status(200).json({
      status: 'success',
      results: alerts.length,
      data: { alerts }
    });
  } catch (error) {
    next(error);
  }
};

const createAlert = async (req, res, next) => {
  try {
    const alert = await devControlService.createSystemAlert(req.body);
    res.status(201).json({
      status: 'success',
      data: { alert }
    });
  } catch (error) {
    next(error);
  }
};

const resolveAlert = async (req, res, next) => {
  try {
    const alert = await devControlService.resolveSystemAlert(req.params.id);
    res.status(200).json({
      status: 'success',
      message: 'System alert resolved.',
      data: { alert }
    });
  } catch (error) {
    next(error);
  }
};

// 14. System Audit Logs & Diagnostics
const getLogs = async (req, res, next) => {
  try {
    const logs = await devControlService.getSystemLogs(req.query.limit);
    res.status(200).json({
      status: 'success',
      results: logs.length,
      data: { logs }
    });
  } catch (error) {
    next(error);
  }
};

// 15. Deployment History & Release Control
const getDeployments = async (req, res, next) => {
  try {
    const deployments = await devControlService.getDeployments();
    res.status(200).json({
      status: 'success',
      results: deployments.length,
      data: { deployments }
    });
  } catch (error) {
    next(error);
  }
};

const createDeployment = async (req, res, next) => {
  try {
    const deployment = await devControlService.recordDeploymentRelease(req.body || {});
    res.status(201).json({
      status: 'success',
      message: `Release ${deployment.version} recorded in deployment history.`,
      data: { deployment }
    });
  } catch (error) {
    next(error);
  }
};

const rollbackDeployment = async (req, res, next) => {
  try {
    const result = await devControlService.triggerDeploymentRollback(
      req.body?.version || req.body?.targetVersion,
      req.body?.reason
    );
    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// 16. Licensing & Subscription Controls
const getLicenses = async (req, res, next) => {
  try {
    const licenses = await devControlService.getLicenses();
    res.status(200).json({
      status: 'success',
      results: licenses.length,
      data: { licenses }
    });
  } catch (error) {
    next(error);
  }
};

const issueLicense = async (req, res, next) => {
  try {
    const license = await devControlService.issueLicense(req.body);
    res.status(201).json({
      status: 'success',
      message: 'Enterprise license issued.',
      data: { license }
    });
  } catch (error) {
    next(error);
  }
};

// 17. Delete System Backup & Batch Deletion (Honest 400/404/200 status codes — never mask failed deletes)
const deleteBackup = async (req, res, next) => {
  try {
    const numId = parseInt(req.params.id, 10);
    if (!Number.isInteger(numId) || numId <= 0) {
      return res.status(400).json({ success: false, status: 'fail', message: 'Valid numeric backup ID is required.' });
    }
    const existing = await prisma.systemBackup.findUnique({ where: { id: numId } });
    if (!existing) {
      return res.status(404).json({ success: false, status: 'fail', message: `Backup #${numId} was not found.` });
    }
    await prisma.systemBackup.delete({ where: { id: numId } });
    return res.status(200).json({ status: 'success', message: `Backup #${numId} deleted successfully.` });
  } catch (error) {
    return next(error);
  }
};

const batchDeleteBackups = async (req, res, next) => {
  try {
    const { ids } = req.body || {};
    const validIds = Array.isArray(ids) ? ids.map((id) => parseInt(id, 10)).filter((n) => Number.isInteger(n) && n > 0) : [];
    if (validIds.length === 0) {
      return res.status(400).json({ success: false, status: 'fail', message: 'At least one valid numeric backup ID is required.' });
    }
    const result = await prisma.systemBackup.deleteMany({
      where: { id: { in: validIds } }
    });
    if (!result.count) {
      return res.status(404).json({ success: false, status: 'fail', message: 'None of the specified backup records were found.' });
    }
    return res.status(200).json({ status: 'success', message: `${result.count} backup(s) deleted successfully.`, data: { deletedCount: result.count } });
  } catch (error) {
    return next(error);
  }
};

// 18. Delete System Alert & Batch Operations
const deleteAlert = async (req, res, next) => {
  try {
    const numId = parseInt(req.params.id, 10);
    if (!Number.isInteger(numId) || numId <= 0) {
      return res.status(400).json({ success: false, status: 'fail', message: 'Valid numeric alert ID is required.' });
    }
    const existing = await prisma.systemAlert.findUnique({ where: { id: numId } });
    if (!existing) {
      return res.status(404).json({ success: false, status: 'fail', message: `Alert #${numId} was not found.` });
    }
    await prisma.systemAlert.delete({ where: { id: numId } });
    return res.status(200).json({ status: 'success', message: `Alert #${numId} deleted successfully.` });
  } catch (error) {
    return next(error);
  }
};

const batchResolveAlerts = async (req, res, next) => {
  try {
    const { ids } = req.body || {};
    const validIds = Array.isArray(ids) ? ids.map((id) => parseInt(id, 10)).filter((n) => Number.isInteger(n) && n > 0) : [];
    if (validIds.length === 0) {
      return res.status(400).json({ success: false, status: 'fail', message: 'At least one valid numeric alert ID is required.' });
    }
    const result = await prisma.systemAlert.updateMany({
      where: { id: { in: validIds } },
      data: { isResolved: true }
    });
    if (!result.count) {
      return res.status(404).json({ success: false, status: 'fail', message: 'None of the specified alerts were found.' });
    }
    return res.status(200).json({ status: 'success', message: `${result.count} alert(s) resolved successfully.`, data: { updatedCount: result.count } });
  } catch (error) {
    return next(error);
  }
};

const batchDeleteAlerts = async (req, res, next) => {
  try {
    const { ids } = req.body || {};
    const validIds = Array.isArray(ids) ? ids.map((id) => parseInt(id, 10)).filter((n) => Number.isInteger(n) && n > 0) : [];
    if (validIds.length === 0) {
      return res.status(400).json({ success: false, status: 'fail', message: 'At least one valid numeric alert ID is required.' });
    }
    const result = await prisma.systemAlert.deleteMany({
      where: { id: { in: validIds } }
    });
    if (!result.count) {
      return res.status(404).json({ success: false, status: 'fail', message: 'None of the specified alerts were found.' });
    }
    return res.status(200).json({ status: 'success', message: `${result.count} alert(s) deleted successfully.`, data: { deletedCount: result.count } });
  } catch (error) {
    return next(error);
  }
};

const initiateTenantOnboard = async (req, res, next) => {
  try {
    const result = await devControlService.initiateTenantOnboard(req.body);
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};

const verifyTenantOnboard = async (req, res, next) => {
  try {
    const result = await devControlService.verifyAndProvisionTenant(req.body);
    res.status(201).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};

const getOnboardedTenants = async (req, res, next) => {
  try {
    const tenants = await devControlService.getOnboardedTenants();
    res.status(200).json({ status: 'success', results: tenants.length, data: { tenants } });
  } catch (error) {
    next(error);
  }
};

const locateTenantByHeadmaster = async (req, res, next) => {
  try {
    const phone = req.query.phone || req.query.query || req.query.contact;
    const locationData = await devControlService.locateTenantByHeadmaster(phone);
    res.status(200).json({ status: 'success', data: locationData });
  } catch (error) {
    next(error);
  }
};

// 17. Get Tenant Subscription Status (Direct Query for Headmaster & Admin Portal)
const getTenantSubscription = async (req, res, next) => {
  try {
    const { idOrCode } = req.params;
    const actorRole = String(req.user?.role || '').toUpperCase();
    const subInfo = await devControlService.getTenantSubscription(idOrCode);
    if (actorRole !== 'DEVELOPER') {
      const actorTid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
      const actorCode = String(req.user?.tenant?.code || req.user?.tenantCode || '').trim().toLowerCase();
      const actorName = String(req.user?.tenant?.name || req.user?.schoolName || '').trim().toLowerCase();
      const paramClean = String(idOrCode || '').trim().toLowerCase();
      const subTid = parseInt(subInfo?.tenantId || subInfo?.id || 0, 10) || 0;
      const subCode = String(subInfo?.tenantCode || subInfo?.code || '').trim().toLowerCase();
      const isOwnTenant =
        (subTid > 0 && subTid === actorTid) ||
        (paramClean === String(actorTid)) ||
        (actorCode && (paramClean === actorCode || subCode === actorCode)) ||
        (actorName && paramClean === actorName);
      if (!isOwnTenant) {
        return res.status(403).json({
          status: 'fail',
          message: 'Access denied: you may only view subscription details for your own school.'
        });
      }
    }
    res.status(200).json({
      status: 'success',
      data: subInfo
    });
  } catch (error) {
    next(error);
  }
};

// 18. Developer Onboarding Review & Approvals
const getPendingOnboardings = async (req, res, next) => {
  try {
    const list = await devControlService.getPendingInstitutionApplications();
    res.status(200).json({
      status: 'success',
      results: list.length,
      data: { applications: list }
    });
  } catch (error) {
    next(error);
  }
};

const approveOnboarding = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { developerNotes, applicationData } = req.body || {};
    const result = await devControlService.verifyAndApproveInstitution(id, developerNotes, applicationData);
    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
};

const rejectOnboarding = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { reason, applicationData } = req.body || {};
    const result = await devControlService.rejectInstitutionRegistration(id, reason, applicationData);
    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// 19. Direct Developer SMS to Headmaster
const sendHeadmasterSms = async (req, res, next) => {
  try {
    const result = await devControlService.sendDeveloperSmsToHeadmaster(req.body);
    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// 20. Delete Tenant & Batch Delete Tenants
const deleteTenant = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await devControlService.deleteTenantById(id, req.user);
    res.status(200).json({
      status: 'success',
      message: `Tenant #${id} deleted successfully.`,
      data: { tenant: result }
    });
  } catch (error) {
    next(error);
  }
};

const batchDeleteTenants = async (req, res, next) => {
  try {
    const { ids } = req.body || {};
    const results = await devControlService.batchDeleteTenants(Array.isArray(ids) ? ids : [], req.user);
    res.status(200).json({
      status: 'success',
      message: `${results.length} tenant(s) deleted successfully.`,
      data: { deleted: results }
    });
  } catch (error) {
    next(error);
  }
};

const getDeletedTenantArchives = async (req, res, next) => {
  try {
    const archives = await devControlService.getDeletedTenantArchives();
    res.status(200).json({
      status: 'success',
      results: archives.length,
      data: { archives }
    });
  } catch (error) {
    next(error);
  }
};

const restoreDeletedTenant = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await devControlService.restoreDeletedTenant(id, req.user);
    res.status(200).json({
      status: 'success',
      message: `Tenant #${id} restored and reactivated successfully.`,
      data: { tenant: result }
    });
  } catch (error) {
    next(error);
  }
};

const purgeArchivedTenant = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await devControlService.purgeArchivedTenant(id, req.user);
    res.status(200).json({
      status: 'success',
      message: `Tenant #${id} permanently purged.`,
      data: { tenant: result }
    });
  } catch (error) {
    next(error);
  }
};

// 21. Archive & Delete Deployments
const archiveDeployment = async (req, res, next) => {
  try {
    const { id } = req.params;
    const isArchived = req.body?.isArchived !== undefined ? Boolean(req.body.isArchived) : true;
    const result = await devControlService.archiveDeployment(id, isArchived);
    res.status(200).json({
      status: 'success',
      message: `Deployment #${id} ${isArchived ? 'archived' : 'unarchived'} successfully.`,
      data: { deployment: result }
    });
  } catch (error) {
    next(error);
  }
};

const batchArchiveDeployments = async (req, res, next) => {
  try {
    const { ids, isArchived = true } = req.body || {};
    const results = await devControlService.batchArchiveDeployments(Array.isArray(ids) ? ids : [], Boolean(isArchived));
    res.status(200).json({
      status: 'success',
      message: `${results.length} deployment(s) ${isArchived ? 'archived' : 'unarchived'} successfully.`,
      data: { deployments: results }
    });
  } catch (error) {
    next(error);
  }
};

const deleteDeployment = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await devControlService.deleteDeployment(id);
    res.status(200).json({
      status: 'success',
      message: `Deployment #${id} deleted successfully.`,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

const batchDeleteDeployments = async (req, res, next) => {
  try {
    const { ids } = req.body || {};
    const result = await devControlService.batchDeleteDeployments(Array.isArray(ids) ? ids : []);
    res.status(200).json({
      status: 'success',
      message: `${result.deletedCount} deployment(s) deleted successfully.`,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// 22. Archive & Delete Developer & Security Audit Logs
const archiveAuditLog = async (req, res, next) => {
  try {
    const { id } = req.params;
    const isArchived = req.body?.isArchived !== undefined ? Boolean(req.body.isArchived) : true;
    const result = await devControlService.archiveAuditLog(id, isArchived);
    res.status(200).json({
      status: 'success',
      message: `Audit log #${id} ${isArchived ? 'archived' : 'unarchived'} successfully.`,
      data: { log: result }
    });
  } catch (error) {
    next(error);
  }
};

const batchArchiveAuditLogs = async (req, res, next) => {
  try {
    const { ids, isArchived = true } = req.body || {};
    const results = await devControlService.batchArchiveAuditLogs(Array.isArray(ids) ? ids : [], Boolean(isArchived));
    res.status(200).json({
      status: 'success',
      message: `${results.length} audit log(s) ${isArchived ? 'archived' : 'unarchived'} successfully.`,
      data: { logs: results }
    });
  } catch (error) {
    next(error);
  }
};

const deleteAuditLog = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await devControlService.deleteAuditLog(id);
    res.status(200).json({
      status: 'success',
      message: `Audit log #${id} deleted successfully.`,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

const batchDeleteAuditLogs = async (req, res, next) => {
  try {
    const { ids } = req.body || {};
    const result = await devControlService.batchDeleteAuditLogs(Array.isArray(ids) ? ids : []);
    res.status(200).json({
      status: 'success',
      message: `${result.deletedCount} audit log(s) deleted successfully.`,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

const deleteLicense = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await devControlService.deleteLicense(id);
    res.status(200).json({
      status: 'success',
      message: `Enterprise license ${id} permanently deleted.`,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

const batchDeleteLicenses = async (req, res, next) => {
  try {
    const { ids } = req.body || {};
    const result = await devControlService.batchDeleteLicenses(Array.isArray(ids) ? ids : []);
    res.status(200).json({
      status: 'success',
      message: `${result.deletedCount} enterprise license(s) permanently deleted.`,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

const deleteSubscriptionControl = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await devControlService.deleteSubscriptionControl(id);
    res.status(200).json({
      status: 'success',
      message: `Subscription control record ${id} permanently deleted.`,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

const getHeadmasterMessages = async (req, res, next) => {
  try {
    const callerRole = String(req.user?.role || '').toUpperCase();
    const isDev = callerRole === 'DEVELOPER';
    let scopedTenantCode = isDev ? (req.query?.tenantCode || null) : (req.user?.tenantCode || req.query?.tenantCode || null);
    if (!isDev && !scopedTenantCode && req.tenantId) {
      try {
        const t = await prisma.tenant.findUnique({ where: { id: Number(req.tenantId) }, select: { code: true } });
        if (t?.code) scopedTenantCode = t.code;
      } catch { }
    }
    const messages = await devControlService.getHeadmasterMessages(scopedTenantCode);
    res.status(200).json({
      status: 'success',
      results: messages.length,
      data: { messages }
    });
  } catch (error) {
    next(error);
  }
};

const createHeadmasterMessage = async (req, res, next) => {
  try {
    const callerRole = String(req.user?.role || '').toUpperCase();
    const isDev = callerRole === 'DEVELOPER';
    const body = { ...(req.body || {}) };
    if (!isDev) {
      // Strictly prevent any Headmaster from spoofing DEVELOPER or targeting another school's tenantCode
      let ownCode = req.user?.tenantCode || null;
      if (!ownCode && req.tenantId) {
        try {
          const t = await prisma.tenant.findUnique({ where: { id: Number(req.tenantId) }, select: { code: true, name: true } });
          if (t?.code) ownCode = t.code;
          if (t?.name && !body.institutionName) body.institutionName = t.name;
        } catch { }
      }
      if (!ownCode) {
        return res.status(403).json({
          status: 'fail',
          message: 'Access denied: unable to verify institutional tenant scope for this directive.'
        });
      }
      body.tenantCode = ownCode;
      body.sender = 'HEADMASTER';
      body.senderRole = callerRole;
      body.senderName = `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() || req.user?.email || 'School Headmaster';
      body.headmasterEmail = String(req.user?.email || body.headmasterEmail || '').trim().toLowerCase();
    } else {
      body.sender = 'DEVELOPER';
      body.senderRole = 'DEVELOPER';
      body.senderName = body.senderName || 'Gabriel Osei (Chief System Engineer)';
    }
    const message = await devControlService.createHeadmasterMessage(body);
    res.status(201).json({
      status: 'success',
      message: `Official directive dispatched to Headmaster ${message.headmasterName}.`,
      data: { message }
    });
  } catch (error) {
    next(error);
  }
};

const replyToHeadmasterMessage = async (req, res, next) => {
  try {
    const { threadId } = req.params;
    const callerRole = String(req.user?.role || '').toUpperCase();
    const isDev = callerRole === 'DEVELOPER';
    const body = { ...(req.body || {}) };

    // Verify target thread exists and enforce strict tenant ownership for non-Developer callers
    const existingThreads = await devControlService.getHeadmasterMessages(null);
    const targetThread = existingThreads.find(
      (m) => String(m.id) === String(threadId) || String(m.threadId) === String(threadId)
    );
    if (!targetThread) {
      return res.status(404).json({
        status: 'fail',
        message: `Directive thread '${threadId}' was not found.`
      });
    }
    if (!isDev) {
      let ownCode = req.user?.tenantCode || null;
      if (!ownCode && req.tenantId) {
        try {
          const t = await prisma.tenant.findUnique({ where: { id: Number(req.tenantId) }, select: { code: true } });
          if (t?.code) ownCode = t.code;
        } catch { }
      }
      if (
        !ownCode ||
        (targetThread.tenantCode && String(targetThread.tenantCode).toUpperCase() !== String(ownCode).toUpperCase())
      ) {
        return res.status(403).json({
          status: 'fail',
          message: 'Access denied: you may only reply to directives belonging to your own school.'
        });
      }
      body.sender = 'HEADMASTER';
      body.senderRole = callerRole;
      body.senderName = `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() || req.user?.email || 'School Headmaster';
    } else {
      body.sender = 'DEVELOPER';
      body.senderRole = 'DEVELOPER';
      body.senderName = body.senderName || 'Gabriel Osei (Chief System Engineer)';
    }

    const result = await devControlService.replyToHeadmasterMessage(threadId, body);
    res.status(201).json({
      status: 'success',
      message: `Reply transmitted in directive thread ${threadId}.`,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

const deleteHeadmasterMessageThread = async (req, res, next) => {
  try {
    const { threadId } = req.params;
    const result = await devControlService.deleteHeadmasterMessageThread(threadId);
    res.status(200).json({
      status: 'success',
      message: `Headmaster message thread ${threadId} permanently deleted.`,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

const deleteHeadmasterMessageReply = async (req, res, next) => {
  try {
    const { threadId, replyId } = req.params;
    const result = await devControlService.deleteHeadmasterMessageReply(threadId, replyId);
    res.status(200).json({
      status: 'success',
      message: `Headmaster intrusion reply ${replyId} permanently deleted.`,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

const deleteIntrusionViolation = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await devControlService.deleteIntrusionViolation(id);
    res.status(200).json({
      status: 'success',
      message: `Intrusion violation record ${id} permanently deleted.`,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// Developer Security Lockdown, Intruder Camera Snapshot Vault, 24-Hour Gmail Ban & Re-Enable
const getSecurityLoginStatus = async (req, res, next) => {
  try {
    const emailQuery = req.query?.email ? String(req.query.email).trim().toLowerCase() : null;
    const statusData = devControlService.getDeveloperLoginSecurityStatus(emailQuery);
    res.status(200).json({
      success: true,
      status: 'success',
      data: statusData
    });
  } catch (error) {
    next(error);
  }
};

const reportIntrusionAndLock = async (req, res, next) => {
  try {
    const clientIp = String(req.headers['x-forwarded-for'] || req.ip || '127.0.0.1').split(',')[0].trim();
    const payload = {
      ...(req.body || {}),
      evidenceOnly: Boolean(req.body?.evidenceOnly),
      sourceIp: (req.body && req.body.sourceIp) || clientIp,
      userAgent: (req.body && req.body.userAgent) || req.headers['user-agent'] || ''
    };
    const result = await devControlService.recordDeveloperIntrusionAndLock(payload);
    res.status(201).json({
      success: true,
      status: result.loginLocked ? 'locked' : 'recorded',
      code: result.code || (result.loginLocked ? 'DEV_LOGIN_DISABLED' : 'DEV_INTRUSION_EVIDENCE_LOGGED'),
      message: result.message || (result.loginLocked
        ? 'Developer Login has been disabled due to unauthorized login attempts.'
        : 'Security evidence logged to Developer Intrusion Sentinel.'),
      data: result
    });
  } catch (error) {
    next(error);
  }
};

const getBannedDeveloperGmails = async (req, res, next) => {
  try {
    const data = devControlService.getBannedDeveloperGmails();
    res.status(200).json({
      success: true,
      status: 'success',
      code: 'DEV_BANNED_GMAILS_FETCHED',
      data
    });
  } catch (error) {
    next(error);
  }
};

const unbanDeveloperGmail = async (req, res, next) => {
  try {
    const email = decodeURIComponent(String(req.params?.email || '')).trim().toLowerCase();
    const data = await devControlService.unbanDeveloperGmail(email, req.user || {});
    res.status(200).json({
      success: true,
      status: 'success',
      code: 'DEV_GMAIL_BAN_LIFTED',
      message: `24-hour Developer access ban lifted for "${data.email}".`,
      data
    });
  } catch (error) {
    next(error);
  }
};

const resetDeveloperLockout = async (req, res, next) => {
  try {
    const data = await devControlService.resetDeveloperLoginLockout(req.user || {});
    res.status(200).json({
      success: true,
      status: 'success',
      code: 'DEV_LOCKOUT_RESET',
      message: 'Developer Login lockout timer and failed attempt counters have been reset.',
      data
    });
  } catch (error) {
    next(error);
  }
};

const getIntrusionEvents = async (req, res, next) => {
  try {
    const result = devControlService.getDeveloperIntrusionEvents();
    const isLite = req.query?.lite === '1' || req.query?.lite === 'true';
    const data = isLite && result && Array.isArray(result.events)
      ? {
          ...result,
          liteMode: true,
          events: result.events.map((ev) => {
            const { capturedPhoto, intruderPhoto, snapshot, ...rest } = ev || {};
            return {
              ...rest,
              hasPhoto: Boolean(capturedPhoto || intruderPhoto || snapshot)
            };
          })
        }
      : result;
    res.status(200).json({
      status: 'success',
      data
    });
  } catch (error) {
    next(error);
  }
};

const sendIntrusionToHeadmaster = async (req, res, next) => {
  try {
    const { eventId } = req.params;
    const alert = await devControlService.sendIntrusionPhotoToHeadmaster(eventId, req.body || {}, req.user || {});
    res.status(200).json({
      success: true,
      status: 'success',
      code: 'INTRUSION_PHOTO_FORWARDED_TO_HEADMASTER',
      message: `Intrusion Sentinel photo transmitted directly to the Headmaster of ${alert.institutionName}.`,
      data: { alert }
    });
  } catch (error) {
    next(error);
  }
};

const getHeadmasterIntrusionAlerts = async (req, res, next) => {
  try {
    const data = devControlService.getHeadmasterIntrusionAlerts(req);
    res.status(200).json({
      success: true,
      status: 'success',
      code: 'HEADMASTER_INTRUSION_ALERTS_FETCHED',
      data
    });
  } catch (error) {
    next(error);
  }
};

const acknowledgeHeadmasterIntrusionAlert = async (req, res, next) => {
  try {
    const { alertId } = req.params;
    const alert = devControlService.acknowledgeHeadmasterIntrusionAlert(alertId, req.body || {}, req);
    res.status(200).json({
      success: true,
      status: 'success',
      code: 'HEADMASTER_INTRUSION_ALERT_ACKNOWLEDGED',
      message: alert.identifiedPersonName
        ? `Intruder identified as "${alert.identifiedPersonName}" and reported back to System Developer.`
        : 'Intrusion alert acknowledged and logged.',
      data: { alert }
    });
  } catch (error) {
    next(error);
  }
};

const reEnableDeveloperLogin = async (req, res, next) => {
  try {
    const { email, username, password, capturedPhoto, location } = req.body || {};
    const clientIp = String(req.headers['x-forwarded-for'] || req.ip || '127.0.0.1').split(',')[0].trim();
    const unlocked = await devControlService.reEnableDeveloperAccess({
      email: email || username,
      password,
      sourceIp: clientIp,
      userAgent: req.headers['user-agent'] || '',
      capturedPhoto: capturedPhoto || null,
      location: location || null
    });

    const token = jwt.sign(
      {
        role: 'DEVELOPER',
        email: unlocked.developerEmail,
        devId: 'DEV-GBS-MASTER',
        pinVerified: true,
        securityLevel: 'LEVEL_5_DEVELOPER_ROOT'
      },
      envConfig.jwt.secret,
      { expiresIn: '24h' }
    );
    const refreshToken = jwt.sign(
      {
        id: 1,
        role: 'DEVELOPER',
        email: unlocked.developerEmail
      },
      envConfig.jwt.refreshSecret,
      { expiresIn: '30d' }
    );

    res.status(200).json({
      success: true,
      status: 'success',
      code: 'DEVELOPER_ACCESS_REENABLED',
      loginLocked: false,
      lockStage: 'NONE',
      message: 'Developer portal access verified and re-enabled.',
      token,
      refreshToken,
      developer: {
        id: 'DEV-GBS-ROOT',
        email: unlocked.developerEmail,
        username: unlocked.developerEmail,
        fullName: 'Gabriel Osei',
        securityClearance: 'LEVEL_5_DEVELOPER_ROOT',
        pinVerified: true
      },
      data: unlocked
    });
  } catch (error) {
    if (error && error.securityPayload) {
      const sp = error.securityPayload;
      if (sp.remainingSeconds > 0) {
        res.set('Retry-After', String(sp.remainingSeconds));
      }
      return res.status(error.statusCode || 403).json({
        success: false,
        status: 'fail',
        code: sp.code || 'DEV_REENABLE_INVALID_CREDENTIALS_GMAIL_BANNED',
        loginLocked: sp.loginLocked,
        lockStage: sp.lockStage,
        lockedAt: sp.lockedAt,
        lockUntil: sp.lockUntil,
        lockDurationMinutes: sp.lockDurationMinutes,
        remainingSeconds: sp.remainingSeconds,
        gmailBanned: sp.gmailBanned,
        bannedEmail: sp.bannedEmail,
        bannedUntil: sp.bannedUntil,
        lockEventId: sp.lockEventId,
        message: sp.message
      });
    }
    next(error);
  }
};

// Developer Multi-Country Subscription Currency & Ghana Cedis (GH₵) Summary
const getCountrySubscriptions = async (req, res, next) => {
  try {
    const summary = await devControlService.getDeveloperCountrySubscriptionsSummary();
    res.status(200).json({
      status: 'success',
      data: summary
    });
  } catch (error) {
    next(error);
  }
};

// Live All-Tenants Student Growth & Exact Billing Ledger (Developer Only)
const getTenantsBillingLedger = async (req, res, next) => {
  try {
    const ledger = await devControlService.getTenantsBillingLedger();
    res.status(200).json({
      status: 'success',
      results: (ledger.tenants || []).length,
      data: ledger
    });
  } catch (error) {
    next(error);
  }
};

// Active Student-Based Pricing Policy (Readable across onboarding & institutional dashboards)
const getLiveStudentPricingPolicy = async (req, res, next) => {
  try {
    const policy = devControlService.getLiveStudentPricingPolicy();
    res.status(200).json({
      status: 'success',
      data: { policy }
    });
  } catch (error) {
    next(error);
  }
};

// Developer Broadcast Policy Update & Student-Based Pricing Increment to All Tenant Admins
const broadcastPolicyUpdate = async (req, res, next) => {
  try {
    const result = await devControlService.broadcastPolicyUpdateToTenantAdmins(req.body || {}, req.user);
    res.status(201).json({
      status: 'success',
      message: `Policy update '${result.broadcast.title}' broadcast to ${result.broadcast.recipientCount} tenant admin(s).`,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// List Policy Broadcasts (Developer: global with acknowledgment matrix; Tenant Admin: strictly own tenant)
const getPolicyBroadcasts = async (req, res, next) => {
  try {
    const callerRole = String(req.user?.role || '').toUpperCase();
    const isDeveloper = callerRole === 'DEVELOPER';
    let tenantCode = req.user?.tenantCode || null;
    const tenantId = req.tenantId || req.user?.tenantId || null;

    if (!isDeveloper && !tenantCode && tenantId) {
      try {
        const t = await prisma.tenant.findUnique({ where: { id: Number(tenantId) }, select: { code: true } });
        if (t?.code) tenantCode = t.code;
      } catch { }
    }

    const broadcasts = await devControlService.getPolicyBroadcasts({ isDeveloper, tenantId, tenantCode });
    res.status(200).json({
      status: 'success',
      results: broadcasts.length,
      data: { broadcasts }
    });
  } catch (error) {
    next(error);
  }
};

// Tenant Admin formal acknowledgment of Developer policy update / pricing increment
const acknowledgePolicyBroadcast = async (req, res, next) => {
  try {
    const { broadcastId } = req.params;
    const callerRole = String(req.user?.role || '').toUpperCase();
    const isDeveloper = callerRole === 'DEVELOPER';
    let tenantCode = req.user?.tenantCode || null;
    const tenantId = req.tenantId || req.user?.tenantId || null;

    if (!isDeveloper && !tenantCode && tenantId) {
      try {
        const t = await prisma.tenant.findUnique({ where: { id: Number(tenantId) }, select: { code: true } });
        if (t?.code) tenantCode = t.code;
      } catch { }
    }

    const actorName = `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() || req.user?.email || 'Tenant Admin';
    const result = await devControlService.acknowledgePolicyBroadcast(broadcastId, {
      isDeveloper,
      tenantId,
      tenantCode,
      actorName,
      actorEmail: req.user?.email || ''
    });

    res.status(200).json({
      status: 'success',
      message: 'Policy update formally acknowledged.',
      data: result
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  devLogin,
  verifyPin,
  getMetrics,
  getTenantConsole,
  getCountdowns,
  tenantAction,
  deleteTenant,
  batchDeleteTenants,
  toggleLock,
  triggerBackup,
  getBackups,
  deleteBackup,
  batchDeleteBackups,
  autoLockProcess,
  serviceAction,
  facialVerify,
  getAlerts,
  createAlert,
  resolveAlert,
  deleteAlert,
  batchResolveAlerts,
  batchDeleteAlerts,
  getLogs,
  archiveAuditLog,
  batchArchiveAuditLogs,
  deleteAuditLog,
  batchDeleteAuditLogs,
  getDeployments,
  createDeployment,
  archiveDeployment,
  batchArchiveDeployments,
  deleteDeployment,
  batchDeleteDeployments,
  rollbackDeployment,
  getLicenses,
  issueLicense,
  deleteLicense,
  batchDeleteLicenses,
  deleteSubscriptionControl,
  getHeadmasterMessages,
  createHeadmasterMessage,
  replyToHeadmasterMessage,
  deleteHeadmasterMessageThread,
  deleteHeadmasterMessageReply,
  deleteIntrusionViolation,
  getSecurityLoginStatus,
  reportIntrusionAndLock,
  getBannedDeveloperGmails,
  unbanDeveloperGmail,
  resetDeveloperLockout,
  getIntrusionEvents,
  sendIntrusionToHeadmaster,
  getHeadmasterIntrusionAlerts,
  acknowledgeHeadmasterIntrusionAlert,
  reEnableDeveloperLogin,
  getCountrySubscriptions,
  initiateTenantOnboard,
  verifyTenantOnboard,
  getOnboardedTenants,
  locateTenantByHeadmaster,
  getTenantSubscription,
  getPendingOnboardings,
  approveOnboarding,
  rejectOnboarding,
  sendHeadmasterSms,
  getDeletedTenantArchives,
  restoreDeletedTenant,
  purgeArchivedTenant,
  getTenantsBillingLedger,
  getLiveStudentPricingPolicy,
  broadcastPolicyUpdate,
  getPolicyBroadcasts,
  acknowledgePolicyBroadcast
};


