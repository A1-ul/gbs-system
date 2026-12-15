'use strict';

const express = require('express');
const router = express.Router();
const { protect } = require('../../middleware/auth.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');
const { tenantStatusGuard, tenantIsolationGuard } = require('../../middleware/tenant.middleware');
const { readPersistentStore, writePersistentStore } = require('../../core/database/persistentStore');
const prisma = require('../../core/database/prisma.client');
const { AppError } = require('../../middleware/error.middleware');

const HEADMASTER_ROLES = ['SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'];
const FINANCE_AUDIT_ROLES = [...HEADMASTER_ROLES, 'ACCOUNTANT'];
const HR_AUDIT_ROLES = [...HEADMASTER_ROLES, 'HR'];
const INQUIRY_ROLES = [...HEADMASTER_ROLES, 'SECRETARY', 'PARENT'];
const SCHOOL_READ_ROLES = [...HEADMASTER_ROLES, 'TEACHER', 'STAFF', 'ACCOUNTANT', 'HR', 'SECRETARY', 'PARENT', 'STUDENT'];

function getTenantBucket(store, tenantId) {
  const map = store && typeof store.headmasterOpsByTenant === 'object' && store.headmasterOpsByTenant
    ? store.headmasterOpsByTenant
    : {};
  const key = String(tenantId || 1);
  const existing = map[key] && typeof map[key] === 'object' ? map[key] : {};
  return {
    feeIncrements: Array.isArray(existing.feeIncrements) ? existing.feeIncrements : [],
    accountAudits: Array.isArray(existing.accountAudits) ? existing.accountAudits : [],
    hrAuditRequests: Array.isArray(existing.hrAuditRequests) ? existing.hrAuditRequests : [],
    hrAuditReports: Array.isArray(existing.hrAuditReports) ? existing.hrAuditReports : [],
    parentInquiries: Array.isArray(existing.parentInquiries) ? existing.parentInquiries : [],
    replacementRequests: Array.isArray(existing.replacementRequests) ? existing.replacementRequests : [],
    admissionLetterTemplates: existing.admissionLetterTemplates && typeof existing.admissionLetterTemplates === 'object'
      ? existing.admissionLetterTemplates
      : {},
    weeklyAttendanceArchives: Array.isArray(existing.weeklyAttendanceArchives) ? existing.weeklyAttendanceArchives : [],
    curriculumUpdates: Array.isArray(existing.curriculumUpdates) ? existing.curriculumUpdates : [],
    facultyMeetings: Array.isArray(existing.facultyMeetings) ? existing.facultyMeetings : [],
    cctvPairedDevices: Array.isArray(existing.cctvPairedDevices) ? existing.cctvPairedDevices : [],
    teacherClassAssignments: Array.isArray(existing.teacherClassAssignments) ? existing.teacherClassAssignments : [],
    classPromotionsLog: Array.isArray(existing.classPromotionsLog) ? existing.classPromotionsLog : [],
    studentAmendments: Array.isArray(existing.studentAmendments) ? existing.studentAmendments : []
  };
}

function mutateTenantBucket(tenantId, mutator) {
  const key = String(tenantId || 1);
  let returnVal = null;
  writePersistentStore((curr) => {
    if (!curr.headmasterOpsByTenant || typeof curr.headmasterOpsByTenant !== 'object') {
      curr.headmasterOpsByTenant = {};
    }
    const bucket = getTenantBucket(curr, key);
    returnVal = mutator(bucket, curr);
    curr.headmasterOpsByTenant[key] = bucket;
    return curr;
  });
  return returnVal;
}

function emitTenantEvent(req, eventName, payload) {
  try {
    const io = req.app && typeof req.app.get === 'function' ? req.app.get('io') : null;
    if (io) {
      io.to(`tenant_${req.tenantId}`).emit(eventName, payload);
    }
  } catch { }
}

function resolveActorName(user) {
  if (!user) return 'School Administrator';
  const combined = `${user.firstName || ''} ${user.lastName || ''}`.trim();
  return combined || user.name || user.email || 'School Administrator';
}

// Enforce real authentication + active tenant + tenant isolation on all routes
router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);

/* ============================================================================
   1. ACCOUNTANT FEE INCREMENT & RECALCULATION REQUESTS
============================================================================ */
router.get('/fee-increments', restrictTo(...FINANCE_AUDIT_ROLES), (req, res) => {
  const store = readPersistentStore();
  const bucket = getTenantBucket(store, req.tenantId);
  return res.status(200).json({
    status: 'success',
    results: bucket.feeIncrements.length,
    data: { requests: bucket.feeIncrements }
  });
});

router.post('/fee-increments', restrictTo(...FINANCE_AUDIT_ROLES), (req, res, next) => {
  const body = req.body || {};
  const requestedValue = Number(body.requestedValue ?? body.amount ?? body.incrementValue);
  if (!Number.isFinite(requestedValue) || requestedValue <= 0) {
    return next(new AppError('A positive requestedValue amount is required for a fee increment request.', 400));
  }
  const now = new Date().toISOString();
  const record = {
    id: body.id || `INC-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`,
    tenantId: req.tenantId,
    requestedBy: String(body.requestedBy || resolveActorName(req.user)).trim(),
    requestedByUserId: req.user?.id || null,
    targetClassCode: String(body.targetClassCode || 'ALL').trim(),
    targetClassName: String(body.targetClassName || 'All Registered Classes').trim(),
    incrementType: String(body.incrementType || body.type || 'FLAT_AMOUNT').trim(),
    type: String(body.incrementType || body.type || 'FLAT_AMOUNT').trim(),
    requestedValue,
    currencyCode: String(body.currencyCode || '').trim() || undefined,
    reason: String(body.reason || 'Fee schedule adjustment request').trim(),
    affectedStudents: Number(body.affectedStudents || 0),
    status: 'PENDING_HEADMASTER_APPROVAL',
    requestedAt: body.requestedAt || now,
    createdAt: now,
    updatedAt: now
  };
  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.feeIncrements = [record, ...bucket.feeIncrements.filter((r) => String(r.id) !== String(record.id))];
  });
  emitTenantEvent(req, 'headmaster:fee_increment_updated', { action: 'CREATED', request: record });
  return res.status(201).json({
    status: 'success',
    message: 'Fee increment request submitted for Headmaster approval.',
    data: { request: record }
  });
});

router.patch('/fee-increments/:id/decision', restrictTo(...HEADMASTER_ROLES), (req, res, next) => {
  const { id } = req.params;
  const body = req.body || {};
  const decision = String(body.decision || body.status || '').toUpperCase();
  if (!['APPROVED', 'REJECTED'].includes(decision)) {
    return next(new AppError('Decision must be either APPROVED or REJECTED.', 400));
  }
  const actorName = resolveActorName(req.user);
  const now = new Date().toISOString();
  let updatedRecord = null;

  mutateTenantBucket(req.tenantId, (bucket) => {
    const idx = bucket.feeIncrements.findIndex((r) => String(r.id) === String(id));
    if (idx === -1) {
      // Allow adopting a legacy client-submitted request payload if provided cleanly
      if (body.fallbackRequest && typeof body.fallbackRequest === 'object') {
        const base = body.fallbackRequest;
        const approvedAmount = decision === 'APPROVED'
          ? Number(body.approvedAmount ?? body.approvedValue ?? base.requestedValue)
          : 0;
        updatedRecord = {
          ...base,
          id: String(id),
          tenantId: req.tenantId,
          status: decision,
          approvedAmount,
          approvedBy: decision === 'APPROVED' ? actorName : undefined,
          approvedAt: decision === 'APPROVED' ? now : undefined,
          rejectedBy: decision === 'REJECTED' ? actorName : undefined,
          rejectedAt: decision === 'REJECTED' ? now : undefined,
          headmasterRemarks: String(body.remarks || body.headmasterRemarks || '').trim() || undefined,
          updatedAt: now
        };
        bucket.feeIncrements = [updatedRecord, ...bucket.feeIncrements];
      }
      return;
    }
    const curr = bucket.feeIncrements[idx];
    const approvedAmount = decision === 'APPROVED'
      ? Number(body.approvedAmount ?? body.approvedValue ?? curr.requestedValue)
      : 0;
    if (decision === 'APPROVED' && (!Number.isFinite(approvedAmount) || approvedAmount <= 0)) {
      updatedRecord = 'INVALID_AMOUNT';
      return;
    }
    updatedRecord = {
      ...curr,
      status: decision,
      approvedAmount,
      approvedBy: decision === 'APPROVED' ? actorName : undefined,
      approvedAt: decision === 'APPROVED' ? now : undefined,
      rejectedBy: decision === 'REJECTED' ? actorName : undefined,
      rejectedAt: decision === 'REJECTED' ? now : undefined,
      headmasterRemarks: String(body.remarks || body.headmasterRemarks || '').trim() || curr.headmasterRemarks,
      updatedAt: now
    };
    bucket.feeIncrements[idx] = updatedRecord;
  });

  if (updatedRecord === 'INVALID_AMOUNT') {
    return next(new AppError('Approved fee increment amount must be a positive number.', 400));
  }
  if (!updatedRecord) {
    return next(new AppError(`Fee increment request ${id} not found for this institution.`, 404));
  }
  emitTenantEvent(req, 'headmaster:fee_increment_updated', { action: decision, request: updatedRecord });
  return res.status(200).json({
    status: 'success',
    message: decision === 'APPROVED'
      ? `Fee increment ${id} approved by ${actorName}.`
      : `Fee increment ${id} rejected by ${actorName}.`,
    data: { request: updatedRecord }
  });
});

router.patch('/fee-increments/:id/mark-applied', restrictTo(...FINANCE_AUDIT_ROLES), (req, res, next) => {
  const { id } = req.params;
  const actorName = resolveActorName(req.user);
  const now = new Date().toISOString();
  let updatedRecord = null;
  let errorStatus = null;

  mutateTenantBucket(req.tenantId, (bucket) => {
    const idx = bucket.feeIncrements.findIndex((r) => String(r.id) === String(id));
    if (idx === -1) return;
    const curr = bucket.feeIncrements[idx];
    const currentStatus = String(curr.status || '').toUpperCase();
    if (currentStatus !== 'APPROVED' && currentStatus !== 'APPLIED_IN_MATRIX') {
      errorStatus = 'NOT_APPROVED';
      return;
    }
    updatedRecord = {
      ...curr,
      status: 'APPLIED_IN_MATRIX',
      appliedBy: actorName,
      appliedAt: now,
      updatedAt: now
    };
    bucket.feeIncrements[idx] = updatedRecord;
  });

  if (errorStatus === 'NOT_APPROVED') {
    return next(new AppError('Only Headmaster-approved fee increment requests can be marked as applied.', 400));
  }
  if (!updatedRecord) {
    return next(new AppError(`Fee increment request ${id} not found for this institution.`, 404));
  }
  emitTenantEvent(req, 'headmaster:fee_increment_updated', { action: 'APPLIED_IN_MATRIX', request: updatedRecord });
  return res.status(200).json({
    status: 'success',
    message: `Fee increment ${id} marked as applied to fee matrix by ${actorName}.`,
    data: { request: updatedRecord }
  });
});

/* ============================================================================
   2. ACCOUNTANT ANNUAL ACCOUNT AUDIT REQUESTS & HEADMASTER CERTIFICATION
============================================================================ */
router.get('/account-audits', restrictTo(...FINANCE_AUDIT_ROLES), (req, res) => {
  const store = readPersistentStore();
  const bucket = getTenantBucket(store, req.tenantId);
  return res.status(200).json({
    status: 'success',
    results: bucket.accountAudits.length,
    data: { audits: bucket.accountAudits }
  });
});

router.post('/account-audits', restrictTo(...HEADMASTER_ROLES), (req, res, next) => {
  const body = req.body || {};
  const title = String(body.title || '').trim();
  if (!title) {
    return next(new AppError('Audit request title is required.', 400));
  }
  const now = new Date().toISOString();
  const audit = {
    id: body.id || `AUD-REQ-${Date.now().toString().slice(-6)}`,
    tenantId: req.tenantId,
    title,
    startDate: String(body.startDate || '').trim(),
    endDate: String(body.endDate || '').trim(),
    instructions: String(body.instructions || '').trim(),
    requestedBy: resolveActorName(req.user),
    requestedAt: now,
    status: 'PENDING_ACCOUNTANT',
    accountantReport: null,
    headmasterRemarks: '',
    certifiedAt: null,
    createdAt: now,
    updatedAt: now
  };
  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.accountAudits = [audit, ...bucket.accountAudits.filter((a) => String(a.id) !== String(audit.id))];
  });
  emitTenantEvent(req, 'headmaster:account_audit_updated', { action: 'REQUESTED', audit });
  return res.status(201).json({
    status: 'success',
    message: 'Account audit directive dispatched to Accountant.',
    data: { audit }
  });
});

router.patch('/account-audits/:id', restrictTo(...FINANCE_AUDIT_ROLES), (req, res, next) => {
  const { id } = req.params;
  const body = req.body || {};
  const role = String(req.user?.role || '').toUpperCase();
  const action = String(body.action || '').toUpperCase();
  const actorName = resolveActorName(req.user);
  const now = new Date().toISOString();

  const requestedStatus = String(body.status || '').trim().toUpperCase();
  if ((action === 'CERTIFY' || requestedStatus === 'CERTIFIED_BY_HEADMASTER') && !HEADMASTER_ROLES.includes(role)) {
    return next(new AppError('Only the Headmaster / Institutional Admin may certify an account audit.', 403));
  }

  let updated = null;
  mutateTenantBucket(req.tenantId, (bucket) => {
    const idx = bucket.accountAudits.findIndex((a) => String(a.id) === String(id));
    const base = idx !== -1 ? bucket.accountAudits[idx] : (body.fallbackAudit ? { ...body.fallbackAudit, id: String(id), tenantId: req.tenantId } : null);
    if (!base) return;

    if (action === 'CERTIFY' || (requestedStatus === 'CERTIFIED_BY_HEADMASTER' && HEADMASTER_ROLES.includes(role))) {
      updated = {
        ...base,
        status: 'CERTIFIED_BY_HEADMASTER',
        certifiedBy: actorName,
        certifiedAt: now,
        headmasterRemarks: String(body.remarks || body.headmasterRemarks || base.headmasterRemarks || 'Cross-checked and certified by Headmaster.').trim(),
        updatedAt: now
      };
    } else {
      const reportPayload = body.accountantReport || body.submittedReport || base.accountantReport || base.submittedReport || null;
      const allowedSubmissionStatuses = new Set(['SUBMITTED_BY_ACCOUNTANT', 'SUBMITTED_TO_HEADMASTER', 'PENDING_ACCOUNTANT']);
      const safeStatus = allowedSubmissionStatuses.has(requestedStatus) ? requestedStatus : 'SUBMITTED_BY_ACCOUNTANT';
      updated = {
        ...base,
        status: safeStatus,
        accountantReport: reportPayload,
        submittedReport: reportPayload,
        submittedBy: actorName,
        submittedAt: now,
        updatedAt: now
      };
    }

    if (idx !== -1) bucket.accountAudits[idx] = updated;
    else bucket.accountAudits = [updated, ...bucket.accountAudits];
  });

  if (!updated) {
    return next(new AppError(`Account audit record ${id} not found for this institution.`, 404));
  }
  emitTenantEvent(req, 'headmaster:account_audit_updated', { action: action || 'SUBMITTED', audit: updated });
  return res.status(200).json({
    status: 'success',
    message: action === 'CERTIFY' ? 'Account audit certified by Headmaster.' : 'Accountant audit report submitted.',
    data: { audit: updated }
  });
});

/* ============================================================================
   3. HR INSTITUTIONAL AUDIT DIRECTIVES & REPORTS
============================================================================ */
router.get('/hr-audits', restrictTo(...HR_AUDIT_ROLES), (req, res) => {
  const store = readPersistentStore();
  const bucket = getTenantBucket(store, req.tenantId);
  return res.status(200).json({
    status: 'success',
    data: {
      requests: bucket.hrAuditRequests,
      reports: bucket.hrAuditReports
    }
  });
});

router.post('/hr-audits/requests', restrictTo(...HEADMASTER_ROLES), (req, res, next) => {
  const body = req.body || {};
  const title = String(body.title || '').trim();
  if (!title) {
    return next(new AppError('HR audit directive title is required.', 400));
  }
  const now = new Date().toISOString();
  const request = {
    id: body.id || `HR-AUD-REQ-${Date.now().toString().slice(-6)}`,
    tenantId: req.tenantId,
    title,
    period: String(body.period || 'Annual / Current Term').trim(),
    scope: String(body.scope || 'Full Personnel, Payroll & Compliance').trim(),
    instructions: String(body.instructions || '').trim(),
    requestedBy: resolveActorName(req.user),
    requestedAt: now,
    status: 'PENDING_HR_ACTION',
    createdAt: now,
    updatedAt: now
  };
  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.hrAuditRequests = [request, ...bucket.hrAuditRequests.filter((r) => String(r.id) !== String(request.id))];
  });
  emitTenantEvent(req, 'headmaster:hr_audit_updated', { action: 'REQUESTED', request });
  return res.status(201).json({
    status: 'success',
    message: 'HR audit directive dispatched to HR Directorate.',
    data: { request }
  });
});

router.post('/hr-audits/reports', restrictTo(...HR_AUDIT_ROLES), (req, res, next) => {
  const body = req.body || {};
  const fallbackTitle = body.requestId ? `HR Institutional Audit Report (${body.requestId})` : '';
  const title = String(body.title || body.reportTitle || fallbackTitle).trim();
  if (!title) {
    return next(new AppError('HR audit report title or requestId is required.', 400));
  }
  const {
    certifiedBy: _cb,
    certifiedAt: _ca,
    headmasterRemarks: _hr,
    status: _st,
    tenantId: _tid,
    ...safeBody
  } = body;
  const now = new Date().toISOString();
  const reportId = body.id ? String(body.id).trim() : `HR-AUD-REP-${Date.now().toString().slice(-6)}`;
  const report = {
    ...safeBody,
    id: reportId,
    tenantId: req.tenantId,
    title,
    submittedBy: resolveActorName(req.user),
    submittedAt: now,
    status: 'SUBMITTED_AWAITING_CERTIFICATION',
    certifiedBy: null,
    certifiedAt: null,
    headmasterRemarks: '',
    createdAt: now,
    updatedAt: now
  };
  let overwriteBlocked = false;
  mutateTenantBucket(req.tenantId, (bucket) => {
    const existing = bucket.hrAuditReports.find((r) => String(r.id) === String(reportId));
    if (existing && String(existing.status || '').toUpperCase() === 'CERTIFIED_BY_HEADMASTER') {
      overwriteBlocked = true;
      return;
    }
    bucket.hrAuditReports = [report, ...bucket.hrAuditReports.filter((r) => String(r.id) !== String(reportId))];
    if (body.requestId) {
      bucket.hrAuditRequests = bucket.hrAuditRequests.map((r) =>
        String(r.id) === String(body.requestId)
          ? { ...r, status: 'AUDIT_SUBMITTED', auditReportId: report.id, updatedAt: now }
          : r
      );
    }
  });
  if (overwriteBlocked) {
    return next(new AppError('Conflict: Cannot overwrite an HR audit report already certified by the Headmaster.', 409));
  }
  emitTenantEvent(req, 'headmaster:hr_audit_updated', { action: 'SUBMITTED', report });
  return res.status(201).json({
    status: 'success',
    message: 'HR audit report submitted for Headmaster certification.',
    data: { report }
  });
});

router.patch('/hr-audits/reports/:id/certify', restrictTo(...HEADMASTER_ROLES), (req, res, next) => {
  const { id } = req.params;
  const body = req.body || {};
  const actorName = resolveActorName(req.user);
  const now = new Date().toISOString();
  let certified = null;

  mutateTenantBucket(req.tenantId, (bucket) => {
    const idx = bucket.hrAuditReports.findIndex((r) => String(r.id) === String(id));
    const base = idx !== -1 ? bucket.hrAuditReports[idx] : (body.fallbackReport ? { ...body.fallbackReport, id: String(id), tenantId: req.tenantId } : null);
    if (!base) return;
    certified = {
      ...base,
      status: 'CERTIFIED_BY_HEADMASTER',
      certifiedBy: actorName,
      certifiedAt: now,
      headmasterRemarks: String(body.remarks || body.headmasterRemarks || 'Reviewed and formally certified by Headmaster.').trim(),
      updatedAt: now
    };
    if (idx !== -1) bucket.hrAuditReports[idx] = certified;
    else bucket.hrAuditReports = [certified, ...bucket.hrAuditReports];

    if (certified.requestId) {
      bucket.hrAuditRequests = bucket.hrAuditRequests.map((reqItem) =>
        String(reqItem.id) === String(certified.requestId)
          ? { ...reqItem, status: 'CERTIFIED_BY_HEADMASTER', updatedAt: now }
          : reqItem
      );
    }
  });

  if (!certified) {
    return next(new AppError(`HR audit report ${id} not found for this institution.`, 404));
  }
  emitTenantEvent(req, 'headmaster:hr_audit_updated', { action: 'CERTIFIED', report: certified });
  return res.status(200).json({
    status: 'success',
    message: `HR audit report ${id} certified by ${actorName}.`,
    data: { report: certified }
  });
});

/* ============================================================================
   4. PARENT INQUIRIES & HEADMASTER EXECUTIVE FEEDBACK
============================================================================ */
router.get('/parent-inquiries', restrictTo(...INQUIRY_ROLES), (req, res) => {
  const store = readPersistentStore();
  const bucket = getTenantBucket(store, req.tenantId);
  const role = String(req.user?.role || '').toUpperCase();
  const list = role === 'PARENT'
    ? bucket.parentInquiries.filter((inq) =>
      String(inq.parentUserId || '') === String(req.user?.id || '') ||
      (inq.parentEmail && req.user?.email && String(inq.parentEmail).toLowerCase() === String(req.user.email).toLowerCase())
    )
    : bucket.parentInquiries;

  return res.status(200).json({
    status: 'success',
    results: list.length,
    data: { inquiries: list }
  });
});

router.post('/parent-inquiries', restrictTo(...INQUIRY_ROLES), (req, res, next) => {
  const body = req.body || {};
  const message = String(body.message || body.body || body.inquiryText || '').trim();
  if (!message) {
    return next(new AppError('Parent inquiry message is required.', 400));
  }
  const now = new Date().toISOString();
  const isParentCaller = String(req.user?.role || '').trim().toUpperCase() === 'PARENT';
  const inquiry = {
    id: body.id || `INQ-${Date.now().toString().slice(-6)}`,
    tenantId: req.tenantId,
    parentUserId: req.user?.id || null,
    parentName: String((isParentCaller ? resolveActorName(req.user) : body.parentName) || resolveActorName(req.user)).trim(),
    parentEmail: String((isParentCaller ? req.user?.email : body.parentEmail) || req.user?.email || '').trim(),
    parentPhone: String(body.parentPhone || req.user?.phone || '').trim(),
    studentName: String(body.studentName || '').trim(),
    subject: String(body.subject || 'General Parent Inquiry').trim(),
    message,
    status: 'PENDING',
    feedback: '',
    repliedBy: null,
    repliedAt: null,
    createdAt: now,
    updatedAt: now
  };
  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.parentInquiries = [inquiry, ...bucket.parentInquiries.filter((i) => String(i.id) !== String(inquiry.id))];
  });
  emitTenantEvent(req, 'headmaster:parent_inquiry_updated', { action: 'CREATED', inquiry });
  return res.status(201).json({
    status: 'success',
    message: 'Parent inquiry submitted to the Headmaster Desk.',
    data: { inquiry }
  });
});

router.patch('/parent-inquiries/:id/reply', restrictTo(...HEADMASTER_ROLES, 'SECRETARY'), (req, res, next) => {
  const { id } = req.params;
  const body = req.body || {};
  const replyText = String(body.feedback || body.reply || body.response || '').trim();
  if (!replyText) {
    return next(new AppError('Executive feedback response text is required.', 400));
  }
  const actorName = resolveActorName(req.user);
  const now = new Date().toISOString();
  let updated = null;

  mutateTenantBucket(req.tenantId, (bucket) => {
    const idx = bucket.parentInquiries.findIndex((i) => String(i.id) === String(id));
    const base = idx !== -1 ? bucket.parentInquiries[idx] : (body.fallbackInquiry ? { ...body.fallbackInquiry, id: String(id), tenantId: req.tenantId } : null);
    if (!base) return;
    updated = {
      ...base,
      status: 'REPLIED',
      feedback: replyText,
      repliedBy: actorName,
      repliedAt: now,
      updatedAt: now
    };
    if (idx !== -1) bucket.parentInquiries[idx] = updated;
    else bucket.parentInquiries = [updated, ...bucket.parentInquiries];
  });

  if (!updated) {
    return next(new AppError(`Parent inquiry ${id} not found for this institution.`, 404));
  }
  emitTenantEvent(req, 'headmaster:parent_inquiry_updated', { action: 'REPLIED', inquiry: updated });
  return res.status(200).json({
    status: 'success',
    message: 'Executive feedback transmitted to parent dashboard.',
    data: { inquiry: updated }
  });
});

/* ============================================================================
   5. REPLACEMENT HEADMASTER HANDOVER REQUESTS (REAL PHOTO CAPTURE -> DEVELOPER)
============================================================================ */
router.get('/replacement-requests', restrictTo(...HEADMASTER_ROLES), (req, res) => {
  const store = readPersistentStore();
  const isDev = String(req.user?.role || '').toUpperCase() === 'DEVELOPER';
  if (isDev && req.query.allTenants === 'true') {
    const allMap = store.headmasterOpsByTenant || {};
    const allRequests = Object.values(allMap).flatMap((b) => Array.isArray(b?.replacementRequests) ? b.replacementRequests : []);
    return res.status(200).json({
      status: 'success',
      results: allRequests.length,
      data: { requests: allRequests }
    });
  }
  const bucket = getTenantBucket(store, req.tenantId);
  return res.status(200).json({
    status: 'success',
    results: bucket.replacementRequests.length,
    data: { requests: bucket.replacementRequests }
  });
});

router.post('/replacement-requests', restrictTo(...HEADMASTER_ROLES), (req, res, next) => {
  const body = req.body || {};
  const candidateName = String(body.name || body.fullName || body.candidateName || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  if (!candidateName || !email) {
    return next(new AppError('Replacement Headmaster full name and email are required.', 400));
  }
  const now = new Date().toISOString();
  const photo = body.photoUrl || body.pictureBase64 || null;
  const livePhoto = body.capturedLivePhoto || body.liveVerificationPhotoBase64 || body.biometricSnapshotBase64 || null;
  const reason = String(body.reason || body.reasonForHandover || body.reasonForReplacement || '').trim();
  const record = {
    id: body.id || `HM-HANDOVER-${Date.now().toString().slice(-6)}`,
    tenantId: req.tenantId,
    tenantCode: String(body.tenantCode || req.user?.tenantCode || '').trim(),
    institutionName: String(body.institutionName || '').trim(),
    candidateName,
    fullName: candidateName,
    email,
    phone: String(body.phone || '').trim(),
    qualification: String(body.qualification || '').trim(),
    appointmentResolutionNumber: String(body.appointmentResolutionNumber || '').trim(),
    reasonForHandover: reason,
    reasonForReplacement: reason,
    photoUrl: photo,
    pictureBase64: photo,
    capturedLivePhoto: livePhoto,
    liveVerificationPhotoBase64: livePhoto,
    capturedAt: body.capturedAt || now,
    submittedBy: resolveActorName(req.user),
    submittedByEmail: req.user?.email || '',
    submittedAt: body.submittedAt || now,
    status: 'PENDING_DEVELOPER_VERIFICATION',
    createdAt: now,
    updatedAt: now
  };
  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.replacementRequests = [record, ...bucket.replacementRequests];
  });
  emitTenantEvent(req, 'headmaster:replacement_requested', { request: record });
  return res.status(201).json({
    status: 'success',
    message: 'Replacement Headmaster handover dossier saved and transmitted to Developer Control for verification.',
    data: { request: record }
  });
});

router.patch('/replacement-requests/:id/status', restrictTo('DEVELOPER'), (req, res, next) => {
  const { id } = req.params;
  const rawStatus = String(req.body?.status || '').toUpperCase().trim();
  const normalizedStatus =
    rawStatus === 'APPROVED' || rawStatus === 'APPROVED_BY_DEVELOPER'
      ? 'APPROVED_BY_DEVELOPER'
      : rawStatus === 'REJECTED' || rawStatus === 'REJECTED_BY_DEVELOPER'
        ? 'REJECTED_BY_DEVELOPER'
        : null;
  if (!normalizedStatus) {
    return next(new AppError('Status must be APPROVED / APPROVED_BY_DEVELOPER or REJECTED / REJECTED_BY_DEVELOPER.', 400));
  }
  const now = new Date().toISOString();
  let updated = null;
  writePersistentStore((curr) => {
    const map = curr.headmasterOpsByTenant || {};
    for (const tid of Object.keys(map)) {
      const list = Array.isArray(map[tid]?.replacementRequests) ? map[tid].replacementRequests : [];
      const idx = list.findIndex((r) => String(r.id) === String(id));
      if (idx !== -1) {
        updated = {
          ...list[idx],
          status: normalizedStatus,
          reviewedBy: resolveActorName(req.user),
          reviewedAt: now,
          clearedAt: normalizedStatus === 'APPROVED_BY_DEVELOPER' ? now : list[idx].clearedAt,
          rejectedAt: normalizedStatus === 'REJECTED_BY_DEVELOPER' ? now : list[idx].rejectedAt,
          developerNotes: String(req.body?.notes || req.body?.developerNotes || '').trim() || undefined,
          updatedAt: now
        };
        list[idx] = updated;
        map[tid].replacementRequests = list;
        break;
      }
    }
    return curr;
  });
  if (!updated) {
    return next(new AppError(`Replacement Headmaster request ${id} not found.`, 404));
  }
  return res.status(200).json({
    status: 'success',
    message: `Replacement Headmaster handover ${normalizedStatus === 'APPROVED_BY_DEVELOPER' ? 'approved' : 'rejected'}.`,
    data: { request: updated }
  });
});

/* ============================================================================
   6. ENROLLED STUDENT AMENDMENT (DB + TENANT LEDGER SYNC)
============================================================================ */
router.patch('/enrolled-students/:id', restrictTo(...HEADMASTER_ROLES), async (req, res, next) => {
  const { id } = req.params;
  const body = req.body || {};
  const now = new Date().toISOString();

  // Attempt real Prisma update when numeric DB student ID matches current tenant
  const numericId = Number(id);
  let prismaUpdated = false;
  if (Number.isInteger(numericId) && numericId > 0) {
    try {
      const existing = await prisma.student.findFirst({
        where: { id: numericId, tenantId: req.tenantId },
        include: { user: true }
      });
      if (existing) {
        await prisma.student.update({
          where: { id: existing.id },
          data: {
            gender: body.gender !== undefined ? String(body.gender) : existing.gender,
            dateOfBirth: body.dateOfBirth ? new Date(body.dateOfBirth) : existing.dateOfBirth
          }
        });
        if (existing.userId && (body.firstName || body.lastName || body.phone || body.email)) {
          await prisma.user.update({
            where: { id: existing.userId },
            data: {
              ...(body.firstName ? { firstName: String(body.firstName).trim() } : {}),
              ...(body.lastName ? { lastName: String(body.lastName).trim() } : {}),
              ...(body.phone ? { phone: String(body.phone).trim() } : {})
            }
          });
        }
        prismaUpdated = true;
      }
    } catch { }
  }

  const record = {
    ...body,
    id: String(id),
    tenantId: req.tenantId,
    amendedBy: resolveActorName(req.user),
    amendedAt: now,
    prismaUpdated
  };

  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.studentAmendments = [
      record,
      ...bucket.studentAmendments.filter((s) => String(s.id) !== String(id))
    ];
  });

  emitTenantEvent(req, 'headmaster:student_amended', { student: record });
  return res.status(200).json({
    status: 'success',
    message: 'Student record amended and persisted across institution devices.',
    data: { student: record, prismaUpdated }
  });
});

/* ============================================================================
   7. WORKSPACE STATE (ADMISSION TEMPLATES, WEEKLY ARCHIVES, CURRICULUM,
      FACULTY MEETINGS, CCTV MOBILE PAIRING, TEACHER-CLASS & PROMOTION LOGS)
============================================================================ */
router.get('/workspace-state', restrictTo(...SCHOOL_READ_ROLES), (req, res) => {
  const store = readPersistentStore();
  const bucket = getTenantBucket(store, req.tenantId);
  const role = String(req.user?.role || '').toUpperCase();
  const isHeadmaster = HEADMASTER_ROLES.includes(role);

  return res.status(200).json({
    status: 'success',
    data: {
      admissionLetterTemplates: bucket.admissionLetterTemplates,
      weeklyAttendanceArchives: isHeadmaster ? bucket.weeklyAttendanceArchives : [],
      curriculumUpdates: bucket.curriculumUpdates,
      facultyMeetings: bucket.facultyMeetings,
      cctvPairedDevices: isHeadmaster ? bucket.cctvPairedDevices : [],
      teacherClassAssignments: bucket.teacherClassAssignments,
      classPromotionsLog: isHeadmaster ? bucket.classPromotionsLog : [],
      studentAmendments: isHeadmaster ? bucket.studentAmendments : []
    }
  });
});

router.put('/admission-templates', restrictTo(...HEADMASTER_ROLES), (req, res) => {
  const templates = req.body?.templates || req.body || {};
  const now = new Date().toISOString();
  const saved = mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.admissionLetterTemplates = {
      ...bucket.admissionLetterTemplates,
      ...templates,
      updatedBy: resolveActorName(req.user),
      updatedAt: now
    };
    return bucket.admissionLetterTemplates;
  });
  return res.status(200).json({
    status: 'success',
    message: 'Institutional admission letter templates saved.',
    data: { templates: saved }
  });
});

router.post('/weekly-attendance-archives', restrictTo(...HEADMASTER_ROLES), (req, res, next) => {
  const body = req.body || {};
  if (!body.id && !body.className && !body.weekLabel) {
    return next(new AppError('Weekly attendance archive payload is required.', 400));
  }
  const now = new Date().toISOString();
  const archive = {
    ...body,
    id: body.id || `WK-ARC-${Date.now().toString().slice(-6)}`,
    tenantId: req.tenantId,
    archivedBy: resolveActorName(req.user),
    archivedAt: now
  };
  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.weeklyAttendanceArchives = [
      archive,
      ...bucket.weeklyAttendanceArchives.filter((a) => String(a.id) !== String(archive.id))
    ];
  });
  return res.status(201).json({
    status: 'success',
    message: 'Weekly attendance report archived to institutional vault.',
    data: { archive }
  });
});

router.post('/curriculum-updates', restrictTo(...HEADMASTER_ROLES), (req, res, next) => {
  const body = req.body || {};
  if (!body.teacherId && !body.teacherName && !body.curriculumTitle) {
    return next(new AppError('Teacher curriculum update details are required.', 400));
  }
  const now = new Date().toISOString();
  const update = {
    ...body,
    id: body.id || `CURR-UPD-${Date.now().toString().slice(-6)}`,
    tenantId: req.tenantId,
    updatedBy: resolveActorName(req.user),
    updatedAt: now
  };
  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.curriculumUpdates = [update, ...bucket.curriculumUpdates.slice(0, 199)];
  });
  emitTenantEvent(req, 'headmaster:curriculum_updated', { update });
  return res.status(201).json({
    status: 'success',
    message: 'Curriculum update published and synced to faculty.',
    data: { update }
  });
});

router.post('/faculty-meetings', restrictTo(...HEADMASTER_ROLES), (req, res, next) => {
  const body = req.body || {};
  const topic = String(body.topic || body.title || '').trim();
  if (!topic) {
    return next(new AppError('Meeting topic is required.', 400));
  }
  const now = new Date().toISOString();
  const meeting = {
    ...body,
    id: body.id || `MTG-${Date.now().toString().slice(-6)}`,
    tenantId: req.tenantId,
    topic,
    scheduledBy: resolveActorName(req.user),
    createdAt: now
  };
  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.facultyMeetings = [meeting, ...bucket.facultyMeetings.slice(0, 99)];
  });
  emitTenantEvent(req, 'headmaster:faculty_meeting_scheduled', { meeting });
  return res.status(201).json({
    status: 'success',
    message: 'Faculty conference meeting scheduled and published.',
    data: { meeting }
  });
});

router.post('/cctv-mobile-devices', restrictTo(...HEADMASTER_ROLES), (req, res, next) => {
  const body = req.body || {};
  const deviceName = String(body.deviceName || body.name || '').trim();
  if (!deviceName) {
    return next(new AppError('Mobile device name is required for CCTV pairing.', 400));
  }
  const now = new Date().toISOString();
  const resolvedOs = String(body.osType || body.deviceOs || body.platform || 'iOS').trim();
  const device = {
    id: body.id || `CCTV-DEV-${Date.now().toString().slice(-6)}`,
    tenantId: req.tenantId,
    deviceName,
    platform: resolvedOs,
    osType: resolvedOs,
    deviceOs: resolvedOs,
    phone: String(body.phone || body.mobileNumber || '').trim(),
    mobileNumber: String(body.mobileNumber || body.phone || '').trim(),
    pairingCode: String(body.pairingCode || body.pairingPin || '').trim(),
    pairingPin: String(body.pairingPin || body.pairingCode || '').trim(),
    streamUrl: String(body.streamUrl || '').trim(),
    pairedBy: resolveActorName(req.user),
    pairedAt: now,
    status: 'CONNECTED'
  };
  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.cctvPairedDevices = [device, ...bucket.cctvPairedDevices.filter((d) => String(d.id) !== String(device.id))];
  });
  return res.status(201).json({
    status: 'success',
    message: `Mobile device "${deviceName}" paired to campus CCTV.`,
    data: { device }
  });
});

router.delete('/cctv-mobile-devices/:id', restrictTo(...HEADMASTER_ROLES), (req, res, next) => {
  const { id } = req.params;
  let removed = false;
  mutateTenantBucket(req.tenantId, (bucket) => {
    const before = bucket.cctvPairedDevices.length;
    bucket.cctvPairedDevices = bucket.cctvPairedDevices.filter((d) => String(d.id) !== String(id));
    removed = bucket.cctvPairedDevices.length < before;
  });
  if (!removed) {
    return next(new AppError(`Paired CCTV mobile device '${id}' not found for this institution.`, 404));
  }
  return res.status(200).json({
    status: 'success',
    message: 'Paired CCTV mobile device removed.'
  });
});

router.post('/teacher-class-assignments', restrictTo(...HEADMASTER_ROLES), (req, res, next) => {
  const body = req.body || {};
  if (!body.teacherName && !body.teacherId) {
    return next(new AppError('Teacher selection is required.', 400));
  }
  const now = new Date().toISOString();
  const assignment = {
    ...body,
    id: body.id || `TCA-${Date.now().toString().slice(-6)}`,
    tenantId: req.tenantId,
    assignedBy: resolveActorName(req.user),
    assignedAt: now
  };
  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.teacherClassAssignments = [assignment, ...bucket.teacherClassAssignments.slice(0, 199)];
  });
  return res.status(201).json({
    status: 'success',
    message: 'Teacher class assignment saved.',
    data: { assignment }
  });
});

router.post('/class-promotion-log', restrictTo(...HEADMASTER_ROLES), (req, res) => {
  const body = req.body || {};
  const now = new Date().toISOString();
  const entry = {
    ...body,
    id: `PROMO-LOG-${Date.now().toString().slice(-6)}`,
    tenantId: req.tenantId,
    executedBy: resolveActorName(req.user),
    executedAt: now
  };
  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.classPromotionsLog = [entry, ...bucket.classPromotionsLog.slice(0, 99)];
  });
  return res.status(201).json({
    status: 'success',
    message: 'Class promotion/reassignment ledger recorded.',
    data: { entry }
  });
});

module.exports = router;
