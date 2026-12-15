'use strict';

const prisma = require('../../core/database/prisma.client');
const { AppError } = require('../../middleware/error.middleware');
const { isDemoSandboxRequest } = require('../../middleware/demoLimit.middleware');

const VALID_RECORD_TYPES = new Set([
  'VISITOR_LOG',
  'OFFICIAL_LETTER',
  'CIRCULAR',
  'APPOINTMENT',
  'MINUTES'
]);

const VALID_STATUSES = new Set([
  'ACTIVE',
  'CHECKED_IN',
  'CHECKED_OUT',
  'SCHEDULED',
  'CONFIRMED',
  'RESCHEDULED',
  'COMPLETED',
  'CANCELLED',
  'DRAFT',
  'SENT',
  'ARCHIVED'
]);

const FRONT_OFFICE_FULL_ACCESS_ROLES = new Set([
  'SECRETARY',
  'ADMIN',
  'SUPER_ADMIN',
  'HEADMASTER',
  'PRINCIPAL',
  'CHANCELLOR',
  'HR',
  'DEVELOPER'
]);

function getClientIp(req) {
  return String(req?.headers?.['x-forwarded-for'] || req?.ip || '127.0.0.1').split(',')[0].trim() || '127.0.0.1';
}

function parseOptionalDate(raw, fieldLabel = 'scheduledAt') {
  if (raw === undefined || raw === null || raw === '') return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    throw new AppError(`Invalid date/time value supplied for ${fieldLabel}.`, 400);
  }
  return d;
}

function emitSecretaryTenantEvent(req, tid, payload) {
  try {
    const io = req?.app?.get?.('io');
    if (io) {
      io.to(`tenant_${tid}`).emit('secretary:record_updated', {
        tenantId: tid,
        ...payload,
        timestamp: new Date().toISOString()
      });
    }
  } catch { }
}

function isAudienceVisibleToRole(audience, role) {
  const aud = String(audience || 'ALL').toUpperCase();
  const r = String(role || '').toUpperCase();
  if (aud === 'ALL' || aud === 'GENERAL' || aud === 'ALL_CAMPUS' || aud === '') return true;
  if (r === 'PARENT') return aud.includes('PARENT') || aud.includes('GUARDIAN');
  if (r === 'STUDENT') return aud.includes('STUDENT');
  if (r === 'ALUMNI') return aud.includes('ALUMNI');
  if (['TEACHER', 'STAFF', 'ACCOUNTANT', 'CLINIC_DOCTOR', 'CLINIC_NURSE'].includes(r)) {
    return aud.includes('STAFF') || aud.includes('TEACHER') || aud.includes('FACULTY');
  }
  return false;
}

function getActorName(user = {}) {
  return (
    `${user.firstName || ''} ${user.lastName || ''}`.trim() ||
    user.name ||
    user.email ||
    'School Secretary'
  );
}

function parseNumericUserId(user = {}) {
  const n = parseInt(user?.id, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function normalizeRecordType(rt = '') {
  const up = String(rt || 'VISITOR_LOG').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (up.includes('VISITOR')) return 'VISITOR_LOG';
  if (up.includes('LETTER') || up.includes('CERT')) return 'OFFICIAL_LETTER';
  if (up.includes('CIRCULAR') || up.includes('MEMO') || up.includes('NOTICE')) return 'CIRCULAR';
  if (up.includes('APPOINT')) return 'APPOINTMENT';
  if (up.includes('MINUTE')) return 'MINUTES';
  return VALID_RECORD_TYPES.has(up) ? up : 'VISITOR_LOG';
}

async function seedDemoRecordsIfEmpty(req, tid) {
  if (!isDemoSandboxRequest(req) || tid !== 1) return;
  const count = await prisma.secretaryRecord.count({ where: { tenantId: tid } });
  if (count > 0) return;

  const samples = [
    {
      id: `SEC-${tid}-VIS-1`,
      referenceCode: 'VIS-2026-101',
      recordType: 'VISITOR_LOG',
      title: 'Parent Guardian Front-Desk Visit — Mr. Kwame Mensah',
      counterpartyName: 'Mr. Kwame Mensah',
      counterpartyRole: 'Parent / Guardian',
      phone: '+233 24 555 0144',
      purpose: 'Requested Term 1 progress report and stationery booklist confirmation',
      status: 'CHECKED_IN',
      checkedInAt: new Date()
    },
    {
      id: `SEC-${tid}-LTR-2`,
      referenceCode: 'LTR-2026-204',
      recordType: 'CIRCULAR',
      title: 'Mid-Term PTA & Academic Review Notice',
      subject: 'Official Term Calendar & Stationery Pickup Guidelines',
      counterpartyName: 'All Parents & Teaching Faculty',
      targetAudience: 'ALL_PARENTS',
      content: 'Parents are kindly notified that approved school textbooks, cardigans, socks, and bags are available at official Headmaster-approved prices at the School Secretariat.',
      status: 'SENT'
    },
    {
      id: `SEC-${tid}-APT-3`,
      referenceCode: 'APT-2026-309',
      recordType: 'APPOINTMENT',
      title: 'Headmaster Weekly Department Heads Briefing',
      counterpartyName: 'Headmaster & Academic Heads',
      targetAudience: 'HEADMASTER',
      purpose: 'Review weekly teacher attendance, exam proctoring readiness, and school stationery inventory',
      scheduledAt: new Date(Date.now() + 86400000),
      status: 'SCHEDULED'
    }
  ];

  for (const s of samples) {
    await prisma.secretaryRecord.create({
      data: {
        ...s,
        tenantId: tid,
        handledByName: 'Evelyn Secretary'
      }
    }).catch(() => { });
  }
}

async function getOverview(req) {
  const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
  await seedDemoRecordsIfEmpty(req, tid);

  const [records, stationeryTxns, stationeryItems] = await Promise.all([
    prisma.secretaryRecord.findMany({ where: { tenantId: tid }, orderBy: { createdAt: 'desc' } }),
    prisma.stationeryTransaction.findMany({ where: { tenantId: tid }, orderBy: { occurredAt: 'desc' } }),
    prisma.stationeryItem.findMany({ where: { tenantId: tid, isActive: true } })
  ]);

  const activeVisitors = records.filter((r) => r.recordType === 'VISITOR_LOG' && r.status === 'CHECKED_IN').length;
  const totalLetters = records.filter((r) => ['OFFICIAL_LETTER', 'CIRCULAR', 'MINUTES'].includes(r.recordType)).length;
  const upcomingAppointments = records.filter((r) => r.recordType === 'APPOINTMENT' && r.status !== 'COMPLETED' && r.status !== 'CANCELLED').length;
  const pendingStationeryOrders = stationeryTxns.filter((t) => t.transactionType === 'ORDER_REQUEST' && t.paymentStatus === 'PENDING_APPROVAL').length;

  return {
    summary: {
      activeVisitors,
      totalVisitorsLogged: records.filter((r) => r.recordType === 'VISITOR_LOG').length,
      totalLettersAndCirculars: totalLetters,
      upcomingAppointments,
      stationeryItemsCount: stationeryItems.length,
      pendingStationeryOrders
    },
    recentRecords: records.slice(0, 20)
  };
}

async function listRecords(req) {
  const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
  await seedDemoRecordsIfEmpty(req, tid);
  const callerRole = String(req.user?.role || '').toUpperCase();
  const hasFullFrontOfficeAccess = FRONT_OFFICE_FULL_ACCESS_ROLES.has(callerRole);

  const where = { tenantId: tid };
  if (!hasFullFrontOfficeAccess) {
    // Non-front-office users (Students, Parents, Teachers, etc.) may ONLY read published school CIRCULARS for their audience —
    // NEVER campus visitor logs, private phone numbers, Headmaster appointments, or internal minutes!
    if (req.query?.recordType && String(req.query.recordType).toUpperCase() !== 'ALL') {
      const requestedType = normalizeRecordType(req.query.recordType);
      if (requestedType !== 'CIRCULAR') {
        throw new AppError(
          'Access denied: visitor logs, appointments, official letters, and minutes are restricted to School Secretariat and Administration.',
          403
        );
      }
    }
    where.recordType = 'CIRCULAR';
    where.status = 'SENT';
  } else if (req.query?.recordType && String(req.query.recordType).toUpperCase() !== 'ALL') {
    where.recordType = normalizeRecordType(req.query.recordType);
  }

  let records = await prisma.secretaryRecord.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 200
  });

  if (!hasFullFrontOfficeAccess) {
    records = records.filter((r) => isAudienceVisibleToRole(r.targetAudience, callerRole));
  }
  return { records };
}

async function createRecord(req) {
  const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
  const body = req.body || {};
  const recordType = normalizeRecordType(body.recordType || 'VISITOR_LOG');
  const title = String(body.title || body.subject || body.counterpartyName || '').trim();
  if (!title) {
    throw new AppError('Record title or visitor/recipient name is required.', 400);
  }
  if (['CIRCULAR', 'OFFICIAL_LETTER', 'MINUTES'].includes(recordType) && !String(body.content || '').trim()) {
    throw new AppError('Correspondence body content is required for letters, circulars, and minutes.', 400);
  }

  const parsedScheduledAt = parseOptionalDate(body.scheduledAt, 'scheduledAt');
  const cleanEmail = body.email ? String(body.email).trim().toLowerCase() : null;
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new AppError('Please provide a valid email address.', 400);
  }
  const rawStatus = body.status
    ? String(body.status).trim().toUpperCase()
    : (recordType === 'VISITOR_LOG'
        ? 'CHECKED_IN'
        : recordType === 'APPOINTMENT'
          ? 'SCHEDULED'
          : 'SENT');
  if (!VALID_STATUSES.has(rawStatus)) {
    throw new AppError(`Invalid status '${rawStatus}'.`, 400);
  }

  const prefix = recordType.slice(0, 3);
  const referenceCode =
    String(body.referenceCode || '').trim() ||
    `${prefix}-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;

  const record = await prisma.secretaryRecord.create({
    data: {
      id: `SEC-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      tenantId: tid,
      referenceCode,
      recordType,
      title,
      subject: body.subject ? String(body.subject).trim() : null,
      counterpartyName: body.counterpartyName ? String(body.counterpartyName).trim() : null,
      counterpartyRole: body.counterpartyRole ? String(body.counterpartyRole).trim() : null,
      phone: body.phone ? String(body.phone).trim() : null,
      email: cleanEmail,
      purpose: body.purpose ? String(body.purpose).trim() : null,
      content: body.content ? String(body.content).trim() : null,
      targetAudience: body.targetAudience ? String(body.targetAudience).trim().toUpperCase() : null,
      scheduledAt: parsedScheduledAt,
      checkedInAt: recordType === 'VISITOR_LOG' ? new Date() : null,
      status: rawStatus,
      handledById: parseNumericUserId(req.user),
      handledByName: getActorName(req.user)
    }
  });

  // Cross-portal sync: when Secretary publishes a School Circular (SENT), propagate to School Announcements feed
  let announcementSynced = false;
  let announcementId = null;
  let announcementSyncError = null;
  if (recordType === 'CIRCULAR' && rawStatus === 'SENT' && body.publishToSchoolFeed !== false) {
    try {
      const communicationService = require('../communication/communication.service');
      const audienceMap = {
        ALL_PARENTS: 'PARENTS',
        ALL_STAFF: 'STAFF',
        STUDENTS: 'STUDENTS',
        HEADMASTER: 'ADMIN',
        EXTERNAL: 'ALL'
      };
      const publishedAnnouncement = await communicationService.publishAnnouncement(
        tid,
        {
          title: `${record.title} (${record.referenceCode})`,
          content: record.subject ? `${record.subject}\n\n${record.content}` : record.content,
          category: 'SECRETARIAT_CIRCULAR',
          priority: 'NORMAL',
          targetAudience: audienceMap[record.targetAudience] || 'ALL'
        },
        req.user
      );
      announcementSynced = true;
      announcementId = publishedAnnouncement?.id || null;
    } catch (syncErr) {
      announcementSynced = false;
      announcementSyncError = syncErr?.message || 'Unable to mirror circular to School Announcements Feed.';
      console.warn('[Secretary] Circular announcements feed sync warning:', announcementSyncError);
    }
  }

  await prisma.auditLog.create({
    data: {
      tenantId: tid,
      userId: parseNumericUserId(req.user),
      module: 'SECRETARY_FRONT_DESK',
      action: `SECRETARY_${recordType}_CREATED`,
      details: `${getActorName(req.user)} created ${recordType} (${record.referenceCode}): "${record.title}".`,
      ipAddress: getClientIp(req)
    }
  }).catch(() => { });

  emitSecretaryTenantEvent(req, tid, { action: 'CREATED', record });
  return {
    ...record,
    announcementSynced,
    announcementId,
    announcementSyncError
  };
}

async function updateRecord(req) {
  const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
  const id = String(req.params.id || '').trim();
  const body = req.body || {};

  const existing = await prisma.secretaryRecord.findFirst({
    where: { id, tenantId: tid }
  });
  if (!existing) {
    throw new AppError('Secretary record not found.', 404);
  }

  const updateData = { updatedAt: new Date() };
  if (body.title !== undefined) {
    const cleanTitle = String(body.title).trim();
    if (!cleanTitle) throw new AppError('Record title cannot be empty.', 400);
    updateData.title = cleanTitle;
  }
  if (body.subject !== undefined) updateData.subject = body.subject ? String(body.subject).trim() : null;
  if (body.counterpartyName !== undefined) updateData.counterpartyName = body.counterpartyName ? String(body.counterpartyName).trim() : null;
  if (body.counterpartyRole !== undefined) updateData.counterpartyRole = body.counterpartyRole ? String(body.counterpartyRole).trim() : null;
  if (body.phone !== undefined) updateData.phone = body.phone ? String(body.phone).trim() : null;
  if (body.email !== undefined) {
    const cleanEmail = body.email ? String(body.email).trim().toLowerCase() : null;
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new AppError('Please provide a valid email address.', 400);
    }
    updateData.email = cleanEmail;
  }
  if (body.purpose !== undefined) updateData.purpose = body.purpose ? String(body.purpose).trim() : null;
  if (body.content !== undefined) {
    const cleanContent = body.content ? String(body.content).trim() : '';
    if (['CIRCULAR', 'OFFICIAL_LETTER', 'MINUTES'].includes(existing.recordType) && !cleanContent) {
      throw new AppError('Correspondence body content cannot be empty.', 400);
    }
    updateData.content = cleanContent || null;
  }
  if (body.targetAudience !== undefined) updateData.targetAudience = body.targetAudience ? String(body.targetAudience).trim().toUpperCase() : null;
  if (body.scheduledAt !== undefined) {
    updateData.scheduledAt = parseOptionalDate(body.scheduledAt, 'scheduledAt');
  }
  if (body.status !== undefined) {
    const nextStatus = String(body.status).trim().toUpperCase();
    if (!VALID_STATUSES.has(nextStatus)) {
      throw new AppError(`Invalid status '${nextStatus}'.`, 400);
    }
    updateData.status = nextStatus;
    if (nextStatus === 'CHECKED_OUT' && !existing.checkedOutAt) {
      updateData.checkedOutAt = new Date();
    } else if (nextStatus === 'CHECKED_IN' && existing.recordType === 'VISITOR_LOG') {
      updateData.checkedOutAt = null;
    }
  }

  const updated = await prisma.secretaryRecord.update({
    where: { id: existing.id },
    data: updateData
  });

  await prisma.auditLog.create({
    data: {
      tenantId: tid,
      userId: parseNumericUserId(req.user),
      module: 'SECRETARY_FRONT_DESK',
      action: `SECRETARY_${existing.recordType}_UPDATED`,
      details: `${getActorName(req.user)} updated ${existing.recordType} (${existing.referenceCode}) -> status: ${updated.status}.`,
      ipAddress: getClientIp(req)
    }
  }).catch(() => { });

  emitSecretaryTenantEvent(req, tid, { action: 'UPDATED', record: updated });
  return updated;
}

async function updateRecordStatus(req) {
  const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
  const id = String(req.params.id || '').trim();
  const body = req.body || {};

  const existing = await prisma.secretaryRecord.findFirst({
    where: { id, tenantId: tid }
  });
  if (!existing) {
    throw new AppError('Secretary record not found.', 404);
  }

  const nextStatus = String(body.status || 'COMPLETED').trim().toUpperCase();
  if (!VALID_STATUSES.has(nextStatus)) {
    throw new AppError(`Invalid status '${nextStatus}'.`, 400);
  }
  const updateData = {
    status: nextStatus,
    updatedAt: new Date()
  };
  if (nextStatus === 'CHECKED_OUT' && !existing.checkedOutAt) {
    updateData.checkedOutAt = new Date();
  } else if (nextStatus === 'CHECKED_IN' && existing.recordType === 'VISITOR_LOG') {
    updateData.checkedOutAt = null;
  }
  if (body.scheduledAt !== undefined) {
    updateData.scheduledAt = parseOptionalDate(body.scheduledAt, 'scheduledAt');
  }
  if (body.content !== undefined) updateData.content = String(body.content);
  if (body.purpose !== undefined) updateData.purpose = String(body.purpose);

  const updated = await prisma.secretaryRecord.update({
    where: { id: existing.id },
    data: updateData
  });

  await prisma.auditLog.create({
    data: {
      tenantId: tid,
      userId: parseNumericUserId(req.user),
      module: 'SECRETARY_FRONT_DESK',
      action: `SECRETARY_${existing.recordType}_STATUS_${nextStatus}`,
      details: `${getActorName(req.user)} marked ${existing.recordType} (${existing.referenceCode}) as ${nextStatus}.`,
      ipAddress: getClientIp(req)
    }
  }).catch(() => { });

  emitSecretaryTenantEvent(req, tid, { action: 'STATUS_UPDATED', record: updated });
  return updated;
}

async function deleteRecord(req) {
  const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
  const id = String(req.params.id || '').trim();

  const existing = await prisma.secretaryRecord.findFirst({
    where: { id, tenantId: tid }
  });
  if (!existing) {
    throw new AppError('Secretary record not found.', 404);
  }

  await prisma.secretaryRecord.delete({ where: { id: existing.id } });

  await prisma.auditLog.create({
    data: {
      tenantId: tid,
      userId: parseNumericUserId(req.user),
      module: 'SECRETARY_FRONT_DESK',
      action: `SECRETARY_${existing.recordType}_DELETED`,
      details: `${getActorName(req.user)} deleted ${existing.recordType} (${existing.referenceCode}): "${existing.title}".`,
      ipAddress: getClientIp(req)
    }
  }).catch(() => { });

  emitSecretaryTenantEvent(req, tid, { action: 'DELETED', id: existing.id });
  return { deleted: true, id: existing.id, referenceCode: existing.referenceCode };
}

module.exports = {
  getOverview,
  listRecords,
  createRecord,
  updateRecord,
  updateRecordStatus,
  deleteRecord
};
