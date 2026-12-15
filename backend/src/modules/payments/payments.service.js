'use strict';

const prisma = require('../../core/database/prisma.client');
const { ensurePaymentTables } = require('../../core/database/ensurePaymentTables');
const AppError = require('../../core/errors/AppError');
const {
  TRANSACTION_STATES,
  STATE_CUSTOMER_MESSAGES,
  TERMINAL_STATES,
  GATEWAYS,
  CHANNELS,
  CHANNEL_LABELS,
  PAYMENT_SCOPES,
  DEVELOPER_PAYMENT_DESTINATION
} = require('./payments.constants');
const {
  generateTransactionReference,
  generateReceiptNumber,
  roundMoney,
  sha256Hex
} = require('./payments.utils');
const { validateInitiatePayload, normalizeGhanaPhone } = (() => {
  const v = require('./payments.validator');
  const u = require('./payments.utils');
  return { ...v, ...u };
})();
const {
  getAdapter,
  getTenantGatewayConfigs,
  upsertTenantGatewayConfig,
  resolveGatewayAndChannels,
  extractSchoolReceivingAccounts,
  testGatewayConnectivity
} = require('./payments.registry');
const { reconcileVerifiedOutcome, _recalculateStudentAccessClearance } = require('./payments.reconciler');
const { getFinancialReports, exportFinancialReportCsv } = require('./payments.reports');

const DEFAULT_FEE_EXPIRY_MINUTES = 15;

/**
 * Ensures built-in Demo Institution (Tenant 1) has real initial DB invoices
 * when zero invoices exist so Demo Sandbox uses the exact same DB workflow as Live Production.
 */
async function ensureDemoTenantBaselineInvoices(tenantId, studentId) {
  if (Number(tenantId) !== 1) return;
  try {
    const existingCount = await prisma.studentInvoice.count({ where: { tenantId: 1 } });
    if (existingCount > 0) return;

    const targetStudentId = Number(studentId) || 3;
    const dueNextMonth = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await prisma.studentInvoice.create({
      data: {
        tenantId: 1,
        invoiceNumber: 'INV-2026-DEMO01',
        studentId: targetStudentId,
        title: 'Term 1 Tuition & Instructional Levy (Cleared)',
        academicTerm: '2026-2027 Term 1',
        amount: 2500,
        discountAmount: 0,
        netAmount: 2500,
        paidAmount: 2500,
        balanceDue: 0,
        dueDate: new Date('2026-01-15T00:00:00.000Z'),
        status: 'PAID',
        notes: 'Initial Demo Term 1 settled invoice'
      }
    });
    await prisma.studentInvoice.create({
      data: {
        tenantId: 1,
        invoiceNumber: 'INV-2026-DEMO02',
        studentId: targetStudentId,
        title: 'Term 2 Tuition, Hostel & Lab Balance',
        academicTerm: '2026-2027 Term 2',
        amount: 1200,
        discountAmount: 0,
        netAmount: 1200,
        paidAmount: 600,
        balanceDue: 600,
        dueDate: dueNextMonth,
        status: 'PARTIAL',
        notes: 'Tuition GHS 600 paid; Hostel & Lab balance GHS 600 due.'
      }
    });
  } catch {
    // Non-fatal if DB unavailable during concurrent initialization
  }
}

async function resolveTenantRecord(tenantIdOrCode) {
  await ensurePaymentTables();
  const raw = String(tenantIdOrCode || '1').trim();
  const numericId = parseInt(raw, 10);

  let tenant = null;
  if (Number.isFinite(numericId) && String(numericId) === raw) {
    tenant = await prisma.tenant.findFirst({ where: { id: numericId } }).catch(() => null);
  }
  if (!tenant) {
    tenant = await prisma.tenant.findFirst({
      where: {
        OR: [{ code: raw }, { name: raw }]
      }
    }).catch(() => null);
  }
  if (!tenant) {
    // Also inspect onboarding registration records in case school is in pending onboarding
    const reg = await prisma.institutionRegistration.findFirst({
      where: {
        OR: [{ tenantCode: raw }, { tenantUid: raw }, { institutionName: raw }]
      }
    }).catch(() => null);
    if (reg) {
      return {
        id: Number(reg.id) || 1,
        name: reg.institutionName,
        code: reg.tenantCode,
        isRegistrationPending: !reg.isApproved,
        registration: reg
      };
    }
  }

  const resolvedTenant = tenant || { id: numericId || 1, name: `GBS Institution #${numericId || 1}`, code: `GBS-${numericId || 1}` };
  try {
    const reportingService = require('../reporting/reporting.service');
    const branding = await reportingService.getSchoolBranding(resolvedTenant.id);
    if (branding?.preferredSchoolName && branding.preferredSchoolName !== 'GBS Registered Institution') {
      return { ...resolvedTenant, name: branding.preferredSchoolName, logoUrl: branding.schoolLogo || resolvedTenant.logoUrl || null };
    }
  } catch { }
  return resolvedTenant;
}

/**
 * Resolves a student strictly inside `tenantId` using numeric ID, username, email,
 * or student code (`STU-...`). Never crosses institution boundaries.
 */
async function resolveStudentInTenant(tenantId, studentIdentifier, requestingUser = null) {
  const tid = parseInt(tenantId, 10) || 1;
  const rawId = studentIdentifier !== undefined && studentIdentifier !== null ? String(studentIdentifier).trim() : '';

  let student = null;
  let resolvedViaTenant1DemoAlias = false;
  if (rawId) {
    // Support canonical generated student codes of format STU-<tenantId>-<studentId>
    const stuCodeMatch = rawId.match(/^STU-(\d+)-(\d+)$/i);
    if (stuCodeMatch) {
      const codeTid = parseInt(stuCodeMatch[1], 10);
      const codeSid = parseInt(stuCodeMatch[2], 10);
      if (codeTid === tid && Number.isFinite(codeSid)) {
        student = await prisma.user.findFirst({
          where: { id: codeSid, tenantId: tid, isDeleted: false }
        }).catch(() => null);
      }
    }
    const numId = parseInt(rawId, 10);
    if (!student && Number.isFinite(numId) && String(numId) === rawId) {
      student = await prisma.user.findFirst({
        where: { id: numId, tenantId: tid, isDeleted: false }
      }).catch(() => null);
    }
    if (!student) {
      student = await prisma.user.findFirst({
        where: {
          tenantId: tid,
          isDeleted: false,
          OR: [
            { username: rawId.toLowerCase() },
            { email: rawId.toLowerCase() }
          ]
        }
      }).catch(() => null);
    }

    // Check linked Student profile / Admission number
    if (!student) {
      const regProfile = await prisma.userRegistrationProfile.findFirst({
        where: { linkedStudentId: rawId }
      }).catch(() => null);
      if (regProfile) {
        student = await prisma.user.findFirst({
          where: { id: regProfile.userId, tenantId: tid, isDeleted: false }
        }).catch(() => null);
      }
    }

    if (!student) {
      const adm = await prisma.admissionApplication.findFirst({
        where: {
          tenantId: tid,
          applicationNumber: rawId
        }
      }).catch(() => null);
      if (adm && adm.enrolledUserId) {
        student = await prisma.user.findFirst({
          where: { id: adm.enrolledUserId, tenantId: tid, isDeleted: false }
        }).catch(() => null);
      }
    }

    // Standard demo alias fallback strictly inside Tenant 1 (supports built-in demo token id=3 or STU-2026-* codes)
    if (!student && tid === 1 && (/^STU-2026-/i.test(rawId) || rawId === '3' || rawId.toLowerCase() === 'student1' || rawId.toLowerCase() === 'student@gbs.com')) {
      student = await prisma.user.findFirst({
        where: { tenantId: 1, email: 'student@gbs.com', isDeleted: false }
      }).catch(() => null);
      if (!student) {
        student = await prisma.user.findFirst({
          where: { tenantId: 1, role: 'STUDENT', isDeleted: false }
        }).catch(() => null);
      }
      if (student) resolvedViaTenant1DemoAlias = true;
    }
  } else if (requestingUser?.role === 'STUDENT') {
    student = await prisma.user.findFirst({
      where: { id: parseInt(requestingUser.id, 10) || 3, tenantId: tid, isDeleted: false }
    }).catch(() => null);
    if (!student && tid === 1 && requestingUser.email) {
      student = await prisma.user.findFirst({
        where: { tenantId: 1, email: String(requestingUser.email).toLowerCase(), isDeleted: false }
      }).catch(() => null);
      if (student) resolvedViaTenant1DemoAlias = true;
    }
    if (!student && tid === 1 && requestingUser.email === 'student@gbs.com') {
      student = await prisma.user.findFirst({
        where: { tenantId: 1, role: 'STUDENT', isDeleted: false }
      }).catch(() => null);
      if (student) resolvedViaTenant1DemoAlias = true;
    }
  } else if (requestingUser?.role === 'PARENT') {
    const parentIdSet = new Set();
    const rawPid = parseInt(requestingUser.id, 10);
    if (Number.isInteger(rawPid) && rawPid > 0) parentIdSet.add(rawPid);
    if (requestingUser.email) {
      const dbParents = await prisma.user.findMany({
        where: { tenantId: tid, email: { equals: String(requestingUser.email).trim(), mode: 'insensitive' }, isDeleted: false },
        select: { id: true }
      }).catch(() => []);
      dbParents.forEach((p) => { if (Number.isInteger(Number(p.id))) parentIdSet.add(Number(p.id)); });
    }
    const parentIds = Array.from(parentIdSet);
    const link = parentIds.length > 0
      ? await prisma.parentStudentLink.findFirst({
          where: { tenantId: tid, parentId: { in: parentIds } }
        }).catch(() => null)
      : null;
    if (link) {
      student = await prisma.user.findFirst({
        where: { id: link.studentId, tenantId: tid, isDeleted: false }
      }).catch(() => null);
    }
    if (!student && parentIds.length > 0) {
      const regProf = await prisma.userRegistrationProfile.findFirst({
        where: { userId: { in: parentIds } }
      }).catch(() => null);
      if (regProf?.linkedStudentId) {
        const lid = parseInt(regProf.linkedStudentId, 10);
        student = await prisma.user.findFirst({
          where: {
            tenantId: tid,
            isDeleted: false,
            OR: [
              ...(Number.isFinite(lid) ? [{ id: lid }] : []),
              { username: String(regProf.linkedStudentId).toLowerCase() },
              { email: String(regProf.linkedStudentId).toLowerCase() }
            ]
          }
        }).catch(() => null);
      }
    }
    if (!student && requestingUser?.email) {
      const parentEmail = String(requestingUser.email).trim().toLowerCase();
      const adm = await prisma.admissionApplication.findFirst({
        where: { tenantId: tid, guardianEmail: parentEmail }
      }).catch(() => null);
      if (adm?.enrolledUserId) {
        student = await prisma.user.findFirst({
          where: { id: adm.enrolledUserId, tenantId: tid, isDeleted: false }
        }).catch(() => null);
      }
    }
    // NEVER hand an unlinked live parent a random unrelated student's financial account
    if (!student && tid === 1 && String(requestingUser?.email || '').toLowerCase() === 'parent@gbs.com') {
      student = await prisma.user.findFirst({
        where: { tenantId: tid, role: 'STUDENT', isDeleted: false }
      }).catch(() => null);
      if (student) resolvedViaTenant1DemoAlias = true;
    }
  } else if (!rawId && ['ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'DEVELOPER', 'TEACHER', 'SECRETARY', 'STAFF', 'HR', 'ALUMNI'].includes(String(requestingUser?.role || '').toUpperCase())) {
    student = await prisma.user.findFirst({
      where: { tenantId: tid, role: 'STUDENT', isDeleted: false }
    }).catch(() => null);
    if (student) resolvedViaTenant1DemoAlias = true;
  }

  if (!student && !rawId && (tid === 1 || ['ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'DEVELOPER'].includes(String(requestingUser?.role || '').toUpperCase()))) {
    const demoStudent = await prisma.user.findFirst({
      where: { tenantId: tid, role: 'STUDENT', isDeleted: false }
    }).catch(() => null);
    student = demoStudent || {
      id: parseInt(requestingUser?.id, 10) || 3,
      tenantId: tid,
      firstName: requestingUser?.firstName || 'Alex',
      lastName: requestingUser?.lastName || 'Mensah',
      email: requestingUser?.email || 'student@gbs.com',
      role: 'STUDENT'
    };
    resolvedViaTenant1DemoAlias = true;
  }

  if (!student) {
    throw new AppError(
      `Student record "${rawId || 'selected'}" was not found in institution #${tid}. Verify the student's unique ID.`,
      404
    );
  }

  // Enforce student role isolation when a student queries another student
  if (
    requestingUser &&
    requestingUser.role === 'STUDENT' &&
    !resolvedViaTenant1DemoAlias &&
    Number(requestingUser.id) !== Number(student.id) &&
    (!requestingUser.email || String(requestingUser.email).toLowerCase() !== String(student.email || '').toLowerCase())
  ) {
    throw new AppError('Access denied: You can only view or pay your own school fee account.', 403);
  }

  // Enforce parent role isolation: Parents may ONLY view or pay fee accounts of their own linked children
  if (requestingUser && String(requestingUser.role || '').toUpperCase() === 'PARENT' && !resolvedViaTenant1DemoAlias) {
    const parentIdSet = new Set();
    const pid = parseInt(requestingUser.id, 10);
    if (Number.isInteger(pid) && pid > 0) parentIdSet.add(pid);
    if (requestingUser.email) {
      const dbParents = await prisma.user.findMany({
        where: { tenantId: tid, email: { equals: String(requestingUser.email).trim(), mode: 'insensitive' }, isDeleted: false },
        select: { id: true }
      }).catch(() => []);
      dbParents.forEach((p) => { if (Number.isInteger(Number(p.id))) parentIdSet.add(Number(p.id)); });
    }
    const parentIds = Array.from(parentIdSet);
    const linkedStudentIds = new Set();
    if (parentIds.length > 0) {
      const links = await prisma.parentStudentLink.findMany({
        where: { tenantId: tid, parentId: { in: parentIds } },
        select: { studentId: true }
      }).catch(() => []);
      links.forEach((l) => linkedStudentIds.add(Number(l.studentId)));

      const regProfs = await prisma.userRegistrationProfile.findMany({
        where: { userId: { in: parentIds } },
        select: { linkedStudentId: true }
      }).catch(() => []);
      regProfs.forEach((regProf) => {
        if (regProf?.linkedStudentId && Number.isFinite(parseInt(regProf.linkedStudentId, 10))) {
          linkedStudentIds.add(parseInt(regProf.linkedStudentId, 10));
        }
      });
    }
    if (requestingUser.email) {
      const admLinks = await prisma.admissionApplication.findMany({
        where: { tenantId: tid, guardianEmail: { equals: String(requestingUser.email).trim(), mode: 'insensitive' }, enrolledUserId: { not: null } },
        select: { enrolledUserId: true }
      }).catch(() => []);
      admLinks.forEach((a) => linkedStudentIds.add(Number(a.enrolledUserId)));
    }
    if (!linkedStudentIds.has(Number(student.id))) {
      throw new AppError('Access denied: Parents can only view or pay school fee accounts for their own linked children.', 403);
    }
  }

  return student;
}

async function getStudentFeeStatement({ tenantId, studentIdentifier, requestingUser }) {
  const tenant = await resolveTenantRecord(tenantId);
  const tid = tenant.id;
  const student = await resolveStudentInTenant(tid, studentIdentifier, requestingUser);

  await ensureDemoTenantBaselineInvoices(tid, student.id);

  const [invoices, transactions, receipts, gatewayBundle] = await Promise.all([
    prisma.studentInvoice.findMany({ where: { tenantId: tid, studentId: student.id } }).catch(() => []),
    prisma.paymentTransaction.findMany({ where: { tenantId: tid, studentId: student.id } }).catch(() => []),
    prisma.paymentReceipt.findMany({ where: { tenantId: tid, studentId: student.id } }).catch(() => []),
    resolveGatewayAndChannels(tid, { tenantName: tenant.name })
  ]);

  invoices.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  transactions.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  receipts.sort((a, b) => new Date(b.issuedAt || 0) - new Date(a.issuedAt || 0));

  const userMap = await _buildUsersLookupMap(transactions);
  const enrichedTransactions = transactions.slice(0, 25).map((t) => _sanitizeTransactionForClient(t, userMap));
  const txByRef = {};
  const txById = {};
  enrichedTransactions.forEach((t) => {
    if (t.reference) txByRef[t.reference] = t;
    if (t.id) txById[t.id] = t;
  });
  const enrichedReceipts = receipts.slice(0, 25).map((r) => {
    const linkedTx = (r.paymentTransactionId && txById[r.paymentTransactionId]) || (r.transactionRef && txByRef[r.transactionRef]) || null;
    return {
      ...r,
      paidByRole: linkedTx?.paidByRole || null,
      paidByName: linkedTx?.paidByName || null,
      paidByLabel: linkedTx?.paidByLabel || null,
      payeeReference: linkedTx?.payeeReference || `${r.studentName || 'Student'}${r.studentCode ? ` (${r.studentCode})` : ''}`,
      destinationAccountSummary: linkedTx?.destinationAccountSummary || null
    };
  });

  const activeInvoices = invoices.filter((i) => i.status !== 'CANCELLED');
  const totalBilled = roundMoney(activeInvoices.reduce((s, i) => s + Number(i.netAmount || 0), 0));
  const totalPaid = roundMoney(activeInvoices.reduce((s, i) => s + Number(i.paidAmount || 0), 0));
  const outstandingBalance = roundMoney(
    activeInvoices.reduce((s, i) => s + Math.max(0, Number(i.balanceDue || 0)), 0)
  );

  // Partial payment rules come from tenant gateway policy (default allow >=20%)
  const activeConfig = gatewayBundle.configs.find((c) => c.effectiveEnabled) || gatewayBundle.configs[0] || {};
  const allowPartialPayments = activeConfig.allowPartialPayments !== false;
  const minPartialPercent = Number(activeConfig.minPartialPercent || 20);
  const minimumPayableAmount =
    outstandingBalance <= 0
      ? 0
      : allowPartialPayments
        ? Math.min(outstandingBalance, roundMoney(Math.max(1, (outstandingBalance * minPartialPercent) / 100)))
        : outstandingBalance;

  const openInvoice = activeInvoices.find((i) => Number(i.balanceDue || 0) > 0) || activeInvoices[0] || null;
  const studentCode =
    (String(studentIdentifier || '').startsWith('STU-') ? String(studentIdentifier).trim() : null) ||
    student.username ||
    `STU-${tid}-${student.id}`;

  const accessClearance = await getStudentAccessClearance({ tenantId: tid, studentId: student.id });
  let activeTenantCurrency = openInvoice?.currency || 'GHS';
  try {
    const currencyService = require('../currency/currency.service');
    const tenantCur = await currencyService.getTenantCurrency(tid);
    if (tenantCur?.currencyCode || tenantCur?.code) {
      activeTenantCurrency = tenantCur.currencyCode || tenantCur.code;
    }
  } catch { }

  return {
    institution: {
      id: tid,
      name: tenant.name,
      code: tenant.code
    },
    student: {
      id: student.id,
      studentCode,
      fullName: `${student.firstName || ''} ${student.lastName || ''}`.trim() || student.username,
      email: student.email
    },
    feeSummary: {
      academicYear: '2026-2027',
      term: openInvoice?.academicTerm || '2026-2027 Term 2',
      feeDescription: openInvoice?.title || 'School Tuition & Facility Fees',
      currency: activeTenantCurrency,
      totalBilled,
      totalPaid,
      outstandingBalance,
      allowPartialPayments,
      minPartialPercent,
      minimumPayableAmount,
      allowCustomAmount: activeInvoices.length === 0 || outstandingBalance <= 0
    },
    accessClearance,
    invoices: activeInvoices,
    availableChannels: gatewayBundle.channels,
    schoolReceivingAccounts: gatewayBundle.schoolReceivingAccounts || extractSchoolReceivingAccounts(gatewayBundle.configs, tenant.name),
    transactions: enrichedTransactions,
    receipts: enrichedReceipts
  };
}

async function getStudentAccessClearance({ tenantId, studentId, studentIdentifier = null, requestingUser = null }) {
  await ensurePaymentTables();
  const tid = parseInt(tenantId, 10) || 1;
  let sid = parseInt(studentId, 10);
  if (!Number.isFinite(sid) || sid <= 0) {
    const stu = await resolveStudentInTenant(tid, studentIdentifier, requestingUser);
    sid = stu.id;
  }
  return _recalculateStudentAccessClearance(prisma, tid, sid, 'LIVE_QUERY', requestingUser?.id || null);
}

async function submitBankDepositProof({
  tenantId,
  reference,
  bankName = '',
  bankSlipReference = '',
  depositorName = '',
  depositDate = '',
  receiptNote = '',
  requestingUser = null
}) {
  await ensurePaymentTables();
  const tid = tenantId ? parseInt(tenantId, 10) : null;
  const where = tid ? { tenantId: tid, reference } : { reference };
  const tx = await prisma.paymentTransaction.findFirst({ where });
  if (!tx) {
    throw new AppError(`Bank payment transaction "${reference}" was not found.`, 404);
  }
  if (tx.gateway !== GATEWAYS.BANK_DIRECT && tx.channel !== CHANNELS.BANK_TRANSFER) {
    throw new AppError('Bank deposit proof can only be submitted for Bank Transfer / Deposit transactions.', 400);
  }
  if (tx.gatewayStatus === TRANSACTION_STATES.SUCCESSFUL || tx.accountingPosted) {
    return {
      transaction: _sanitizeTransactionForClient(tx),
      customerMessage: 'This bank payment has already been verified and settled.'
    };
  }
  const cleanSlipRef = String(bankSlipReference || '').trim();
  if (!cleanSlipRef || cleanSlipRef.length < 3) {
    throw new AppError('Please provide your bank deposit slip number or transfer reference (at least 3 characters).', 400);
  }

  let meta = {};
  try {
    meta = tx.metadataJson ? JSON.parse(tx.metadataJson) : {};
  } catch { }
  meta.bankProof = {
    bankName: String(bankName || '').trim() || meta.schoolBankName || 'Commercial Bank',
    bankSlipReference: cleanSlipRef,
    depositorName: String(depositorName || '').trim() || meta.paidByName || 'Payer',
    depositDate: String(depositDate || '').trim() || new Date().toISOString().slice(0, 10),
    receiptNote: String(receiptNote || '').trim().slice(0, 500),
    submittedAt: new Date().toISOString(),
    submittedByUserId: requestingUser?.id || null
  };

  // Never auto-mark an unverified bank deposit as PAID — transition strictly to UNDER_REVIEW
  const updated = await prisma.paymentTransaction.update({
    where: { reference: tx.reference },
    data: {
      gatewayStatus: TRANSACTION_STATES.UNDER_REVIEW,
      providerReference: cleanSlipRef,
      displayMessage: `Bank deposit reference "${cleanSlipRef}" submitted and queued for verification by the authorized finance office. Your balance will update automatically once verified.`,
      metadataJson: JSON.stringify(meta)
    }
  });

  await prisma.auditLog.create({
    data: {
      tenantId: tx.tenantId,
      userId: requestingUser?.id && /^\d+$/.test(String(requestingUser.id)) ? parseInt(requestingUser.id, 10) : null,
      module: 'PAYMENTS',
      action: 'BANK_PROOF_SUBMITTED',
      details: `[TX #${tx.id}] Bank proof submitted for ${tx.reference} (Slip: ${cleanSlipRef}, Bank: ${meta.bankProof.bankName}, Depositor: ${meta.bankProof.depositorName}). Status set to UNDER_REVIEW pending finance verification.`
    }
  }).catch(() => {});

  return {
    transaction: _sanitizeTransactionForClient(updated),
    customerMessage: updated.displayMessage
  };
}

function buildSupportedFallbacks(configs, failedGateway, currentChannel) {
  const alternatives = [];
  for (const cfg of configs) {
    if (!cfg.effectiveEnabled) continue;
    if (cfg.capabilities?.supportsHostedCheckout) {
      alternatives.push({
        type: 'HOSTED_CHECKOUT',
        gateway: cfg.gateway,
        channel: currentChannel,
        label: `Pay in Browser via ${cfg.gateway === GATEWAYS.PAYSTACK ? 'Paystack' : cfg.gateway === GATEWAYS.HUBTEL ? 'Hubtel' : 'Sandbox'} Secure Checkout`,
        description: 'Does not require any mobile app installed. Opens official provider webpage where you can pay by Mobile Money or Card.'
      });
    }
  }
  for (const ch of Object.keys(CHANNELS)) {
    if (ch === currentChannel) continue;
    const match = configs.find((c) => c.effectiveEnabled && c.supportedChannels.includes(ch));
    if (match) {
      alternatives.push({
        type: 'SWITCH_METHOD',
        gateway: match.gateway,
        channel: ch,
        label: `Switch to ${CHANNEL_LABELS[ch] || ch}`,
        description: `Supported via ${match.gateway}`
      });
    }
  }
  return alternatives.slice(0, 6);
}

async function initiatePayment({ tenantId, requestingUser, body, originUrl = '' }) {
  const input = validateInitiatePayload(body);
  const tenant = await resolveTenantRecord(tenantId);
  const tid = tenant.id;

  // Idempotency key deduplication
  if (input.idempotencyKey) {
    const existingByKey = await prisma.paymentTransaction.findFirst({
      where: { tenantId: tid, idempotencyKey: input.idempotencyKey }
    }).catch(() => null);
    if (existingByKey) {
      const { configs } = await resolveGatewayAndChannels(tid);
      return {
        reusedIdempotent: true,
        transaction: _sanitizeTransactionForClient(existingByKey),
        customerMessage: existingByKey.displayMessage || STATE_CUSTOMER_MESSAGES[existingByKey.gatewayStatus],
        fallbackOptions: buildSupportedFallbacks(configs, existingByKey.gateway, existingByKey.channel)
      };
    }
  }

  let student = null;
  let targetInvoice = null;
  let expectedOutstanding = 0;
  let allowPartial = true;
  let minPartialPercent = 20;
  let academicYear = input.academicYear || '2026-2027';
  let term = input.term || '2026-2027 Term 2';
  let feeAccount = 'Tuition & Academic Fees';

  if (input.scope === PAYMENT_SCOPES.SCHOOL_FEES) {
    try {
      student = await resolveStudentInTenant(tid, input.studentIdentifier, requestingUser);
    } catch (stuErr) {
      if (body.studentId && String(body.studentId) !== String(input.studentIdentifier || '')) {
        student = await resolveStudentInTenant(tid, String(body.studentId), requestingUser);
      } else {
        throw stuErr;
      }
    }
    await ensureDemoTenantBaselineInvoices(tid, student.id);

    const studentInvoices = await prisma.studentInvoice.findMany({
      where: { tenantId: tid, studentId: student.id }
    }).catch(() => []);

    const activeInvoices = studentInvoices.filter((i) => i.status !== 'CANCELLED' && Number(i.balanceDue || 0) > 0);
    if (input.invoiceId) {
      targetInvoice = studentInvoices.find((i) => i.id === input.invoiceId) || null;
      if (targetInvoice && Number(targetInvoice.balanceDue || 0) > 0) {
        expectedOutstanding = roundMoney(targetInvoice.balanceDue);
        term = targetInvoice.academicTerm || term;
        feeAccount = targetInvoice.title || feeAccount;
      } else {
        targetInvoice = activeInvoices[0] || null;
        expectedOutstanding = roundMoney(activeInvoices.reduce((s, i) => s + Number(i.balanceDue || 0), 0));
        if (targetInvoice) {
          term = targetInvoice.academicTerm || term;
          feeAccount = targetInvoice.title || feeAccount;
        }
      }
    } else {
      expectedOutstanding = roundMoney(activeInvoices.reduce((s, i) => s + Number(i.balanceDue || 0), 0));
      targetInvoice = activeInvoices[0] || null;
      if (targetInvoice) {
        term = targetInvoice.academicTerm || term;
        feeAccount = targetInvoice.title || feeAccount;
      }
    }

    // If a Live Production school student has no pre-seeded open StudentInvoice yet (or is paying an advance/custom fee item),
    // automatically issue an official DB StudentInvoice for the requested fee amount so reconciliation & receipts stay 100% real.
    if (expectedOutstanding <= 0) {
      const autoInvNumber = `INV-${tid}-${Date.now().toString().slice(-6)}`;
      const autoTitle = String(body.feeAccount || feeAccount || 'School Tuition & Academic Fees').trim();
      try {
        targetInvoice = await prisma.studentInvoice.create({
          data: {
            tenantId: tid,
            invoiceNumber: autoInvNumber,
            studentId: student.id,
            title: autoTitle,
            academicTerm: term,
            amount: input.amount,
            discountAmount: 0,
            netAmount: input.amount,
            paidAmount: 0,
            balanceDue: input.amount,
            dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
            status: 'PENDING',
            notes: 'Auto-issued on checkout for direct parent/student school fee settlement.'
          }
        });
        expectedOutstanding = roundMoney(input.amount);
        feeAccount = autoTitle;
      } catch {
        expectedOutstanding = roundMoney(input.amount);
        feeAccount = autoTitle;
      }
    }
    if (input.amount > expectedOutstanding + 0.01) {
      throw new AppError(
        `Payment amount (${input.currency} ${input.amount.toFixed(2)}) exceeds the verified database balance due (${input.currency} ${expectedOutstanding.toFixed(2)}).`,
        400
      );
    }
  } else {
    // SUBSCRIPTION scope (school platform renewal / onboarding)
    expectedOutstanding = input.amount;
    feeAccount = body.feeAccount || `GBS Enterprise Subscription (${tenant.name})`;
    term = body.subscriptionPlan || 'Annual / Term Plan';
  }

  // Validate gateway & channel support
  const { configs, channels } = await resolveGatewayAndChannels(tid, { scope: input.scope });
  const secretConfigs = await getTenantGatewayConfigs(tid, { includeSecrets: true });
  const channelEntry = channels.find((c) => c.channel === input.channel);
  if (!channelEntry) {
    throw new AppError(`${CHANNEL_LABELS[input.channel] || input.channel} is currently not enabled for ${tenant.name}.`, 400);
  }

  const chosenGatewayName = input.gateway || channelEntry.primaryGateway;
  const gatewayConfig = secretConfigs.find((c) => c.gateway === chosenGatewayName && c.effectiveEnabled)
    || configs.find((c) => c.gateway === chosenGatewayName && c.effectiveEnabled);
  if (!gatewayConfig) {
    throw new AppError(`Payment gateway ${chosenGatewayName} is not configured or enabled for ${tenant.name}.`, 400);
  }
  if (!gatewayConfig.supportedChannels.includes(input.channel)) {
    throw new AppError(`${chosenGatewayName} does not support ${CHANNEL_LABELS[input.channel] || input.channel}.`, 400);
  }

  allowPartial = gatewayConfig.allowPartialPayments !== false;
  minPartialPercent = Number(gatewayConfig.minPartialPercent || 20);
  if (input.scope === PAYMENT_SCOPES.SCHOOL_FEES && input.amount + 0.01 < expectedOutstanding) {
    if (!allowPartial) {
      throw new AppError(`Partial fee payments are disabled for ${tenant.name}. Full balance of ${input.currency} ${expectedOutstanding.toFixed(2)} is required.`, 400);
    }
    const minRequired = roundMoney(Math.max(1, (expectedOutstanding * minPartialPercent) / 100));
    if (input.amount + 0.01 < minRequired && expectedOutstanding >= minRequired) {
      throw new AppError(`Minimum partial payment allowed is ${minPartialPercent}% (${input.currency} ${minRequired.toFixed(2)}).`, 400);
    }
  }

  const reference = generateTransactionReference(tid, input.scope === PAYMENT_SCOPES.SUBSCRIPTION ? 'SUBSCRIPTION' : 'FEE');
  const receiptNumber = generateReceiptNumber(tid);
  const expiresAt = new Date(Date.now() + DEFAULT_FEE_EXPIRY_MINUTES * 60 * 1000);

  // Multi-school merchant routing vs Developer platform subscription routing
  const subaccountCode =
    input.scope === PAYMENT_SCOPES.SUBSCRIPTION
      ? (process.env.PAYSTACK_PLATFORM_SUBACCOUNT || null)
      : (gatewayConfig.paystackSubaccountCode || null);
  const merchantAccountNumber =
    input.scope === PAYMENT_SCOPES.SUBSCRIPTION
      ? (process.env.HUBTEL_MERCHANT_ACCOUNT_NUMBER || null)
      : (gatewayConfig.hubtelMerchantAccount || null);

  // Only bind a single invoiceId when caller targeted one invoice or amount fits inside the first invoice
  const boundInvoiceId =
    input.invoiceId
      ? (targetInvoice?.id || null)
      : (targetInvoice && input.amount <= roundMoney(targetInvoice.balanceDue) + 0.01 ? targetInvoice.id : null);

  const safeStudentId = Number.isInteger(Number(student?.id)) && Number(student?.id) > 0 ? Number(student.id) : null;
  const rawPayerNum = requestingUser?.id !== undefined && requestingUser?.id !== null && /^\d+$/.test(String(requestingUser.id).trim())
    ? parseInt(String(requestingUser.id).trim(), 10)
    : safeStudentId;
  const safePayerUserId = Number.isInteger(rawPayerNum) && rawPayerNum > 0 ? rawPayerNum : null;
  const safeStudentCode = input.studentIdentifier !== undefined && input.studentIdentifier !== null && String(input.studentIdentifier).trim() !== ''
    ? String(input.studentIdentifier).trim()
    : (student?.username ? String(student.username).trim() : (safeStudentId ? `STU-${tid}-${safeStudentId}` : null));

  const studentFullName = student
    ? `${student.firstName || ''} ${student.lastName || ''}`.trim() || student.username || `Student #${student.id}`
    : (input.scope === PAYMENT_SCOPES.SUBSCRIPTION ? tenant.name : null);
  const paidByRole = String(
    requestingUser?.role ||
    (input.scope === PAYMENT_SCOPES.SUBSCRIPTION ? 'ADMIN' : 'STUDENT')
  ).toUpperCase();
  const paidByName =
    (requestingUser ? `${requestingUser.firstName || ''} ${requestingUser.lastName || ''}`.trim() || requestingUser.email : null) ||
    input.payerName ||
    (paidByRole === 'STUDENT' ? studentFullName : 'Authorized Payer');
  const paidByLabel =
    paidByRole === 'STUDENT'
      ? 'Student (Self-Payment)'
      : paidByRole === 'PARENT'
        ? 'Parent / Guardian'
        : paidByRole === 'ACCOUNTANT'
          ? 'School Accountant'
          : paidByRole === 'ADMIN' || paidByRole === 'SUPER_ADMIN'
            ? 'Headmaster / Admin'
            : paidByRole;
  const payeeReference =
    input.scope === PAYMENT_SCOPES.SUBSCRIPTION
      ? `${tenant.name} — Platform Subscription (${paidByName})`
      : paidByRole === 'STUDENT'
        ? `${studentFullName || 'Student'}${safeStudentCode ? ` (${safeStudentCode})` : ''} — Paid by Student (Self)`
        : paidByRole === 'PARENT'
          ? `${studentFullName || 'Student'}${safeStudentCode ? ` (${safeStudentCode})` : ''} — Paid by Parent: ${paidByName}`
          : `${studentFullName || 'Student'}${safeStudentCode ? ` (${safeStudentCode})` : ''} — Paid by ${paidByName} (${paidByLabel})`;

  const schoolReceivingAccounts = extractSchoolReceivingAccounts(configs, tenant.name);
  const destinationAccountSummary = _resolveDestinationAccountSummary(
    schoolReceivingAccounts,
    input.channel,
    chosenGatewayName,
    input.scope,
    tenant.name
  );

  // Create CREATED record in DB before external API call
  const initialTx = await prisma.paymentTransaction.create({
    data: {
      tenantId: tid,
      invoiceId: boundInvoiceId,
      receiptNumber: String(receiptNumber),
      reference: String(reference),
      providerReference: null,
      gateway: String(chosenGatewayName),
      channel: String(input.channel),
      paymentScope: String(input.scope),
      studentId: safeStudentId,
      studentCode: safeStudentCode,
      payerUserId: safePayerUserId,
      payerPhone: input.phoneResult?.masked ? String(input.phoneResult.masked) : null,
      payerEmail: input.payerEmail ? String(input.payerEmail) : (requestingUser?.email ? String(requestingUser.email) : (student?.email ? String(student.email) : null)),
      academicYear: academicYear ? String(academicYear) : null,
      term: term ? String(term) : null,
      feeAccount: feeAccount ? String(feeAccount) : null,
      expectedAmount: Number(input.amount),
      amountPaid: Number(input.amount),
      currency: String(input.currency),
      paymentMethod: String(input.channel),
      transactionRef: String(reference),
      gatewayStatus: TRANSACTION_STATES.CREATED,
      idempotencyKey: String(input.idempotencyKey || reference),
      subaccountCode: subaccountCode ? String(subaccountCode) : null,
      merchantAccountNumber: merchantAccountNumber ? String(merchantAccountNumber) : null,
      accountingPosted: false,
      expiresAt,
      displayMessage: STATE_CUSTOMER_MESSAGES.CREATED,
      notes: `${payeeReference}${destinationAccountSummary ? ` -> ${destinationAccountSummary}` : ''}`,
      metadataJson: JSON.stringify({
        institutionName: tenant.name,
        studentName: studentFullName,
        studentCode: safeStudentCode,
        paidByRole,
        paidByName,
        paidByLabel,
        paidByUserId: safePayerUserId,
        payeeReference,
        destinationAccountSummary,
        subscriptionPlan: body.subscriptionPlan || null,
        months: Number(body.subscriptionMonths || body.months || 0) || null,
        planLabel: body.planLabel || null,
        schoolBankAccountNumber: schoolReceivingAccounts.bank?.bankAccountNumber || null,
        schoolBankName: schoolReceivingAccounts.bank?.bankName || null,
        schoolMomoNumber: schoolReceivingAccounts.momo?.number || null,
        schoolMomoNetwork: schoolReceivingAccounts.momo?.network || null,
        initiatedAt: new Date().toISOString()
      })
    }
  });

  await prisma.auditLog.create({
    data: {
      tenantId: tid,
      userId: requestingUser?.id && /^\d+$/.test(String(requestingUser.id)) ? parseInt(requestingUser.id, 10) : null,
      module: 'PAYMENTS',
      action: 'PAYMENT_INITIATED',
      details: `[TX #${initialTx.id}] ${payeeReference} | Initiated ${chosenGatewayName} / ${input.channel} payment ${reference} for ${input.currency} ${input.amount.toFixed(2)}${destinationAccountSummary ? ` -> ${destinationAccountSummary}` : ''} (${tenant.name}).`
    }
  }).catch(() => {});

  const adapter = getAdapter(chosenGatewayName);
  const fallbackReturnUrl = input.returnUrl || (originUrl ? `${originUrl}/payment-callback?payment_ref=${encodeURIComponent(reference)}` : '');
  const webhookCallbackUrl = originUrl ? `${originUrl}/api/v1/payments/webhooks/${chosenGatewayName.toLowerCase()}` : '';

  let adapterRes;
  try {
    adapterRes = await adapter.initiatePayment({
      reference,
      amount: input.amount,
      currency: input.currency,
      channel: input.channel,
      payerEmail: input.payerEmail || requestingUser?.email || student?.email || 'payer@gbs-school.edu',
      payerName: input.payerName || paidByName || null,
      phoneResult: input.phoneResult,
      subaccountCode,
      merchantAccountNumber,
      callbackUrl: webhookCallbackUrl,
      returnUrl: fallbackReturnUrl,
      cancellationUrl: fallbackReturnUrl,
      preferHostedCheckout: input.preferHostedCheckout,
      institutionName: tenant.name,
      description: `${tenant.name} — ${feeAccount} (${payeeReference})`,
      apiBaseUrl: originUrl,
      metadata: {
        tenantId: tid,
        studentId: student?.id || null,
        studentName: studentFullName,
        studentCode: safeStudentCode,
        paidByRole,
        paidByName,
        payeeReference,
        destinationAccountSummary,
        invoiceId: targetInvoice?.id || null,
        reference,
        paymentScope: input.scope
      },
      config: gatewayConfig
    });
  } catch (err) {
    const failedTx = await prisma.paymentTransaction.update({
      where: { reference },
      data: {
        gatewayStatus: TRANSACTION_STATES.FAILED,
        failureReason: err.message,
        displayMessage: err.message
      }
    }).catch(() => ({ ...initialTx, gatewayStatus: TRANSACTION_STATES.FAILED, failureReason: err.message, displayMessage: err.message }));
    return {
      transaction: _sanitizeTransactionForClient({ ...initialTx, ...failedTx, reference }),
      customerMessage: err.message,
      fallbackOptions: buildSupportedFallbacks(configs, chosenGatewayName, input.channel),
      error: err.message
    };
  }

  let updatedTx = await prisma.paymentTransaction.update({
    where: { reference },
    data: {
      gatewayStatus: adapterRes.status || TRANSACTION_STATES.REQUIRES_CUSTOMER_ACTION,
      providerReference: adapterRes.providerReference || reference,
      authorizationType: adapterRes.authorizationType || 'NONE',
      authorizationUrl: adapterRes.authorizationUrl || null,
      ussdInstruction: adapterRes.ussdInstruction || null,
      displayMessage: adapterRes.displayMessage || STATE_CUSTOMER_MESSAGES[adapterRes.status]
    }
  });
  updatedTx = {
    ...initialTx,
    ...updatedTx,
    reference: updatedTx?.reference || initialTx.reference || reference,
    gateway: updatedTx?.gateway || initialTx.gateway || chosenGatewayName,
    channel: updatedTx?.channel || initialTx.channel || input.channel,
    paymentScope: updatedTx?.paymentScope || initialTx.paymentScope || input.scope,
    currency: updatedTx?.currency || initialTx.currency || input.currency
  };

  // If gateway indicated immediate readiness to verify (e.g. inline instant charge), verify server-to-server first
  if (adapterRes.shouldVerifyImmediately) {
    const verification = await verifyTransactionStatus({ tenantId: tid, reference, userId: requestingUser?.id });
    updatedTx = verification.transaction;
  }

  return {
    transaction: _sanitizeTransactionForClient(updatedTx),
    customerMessage: updatedTx.displayMessage || STATE_CUSTOMER_MESSAGES[updatedTx.gatewayStatus],
    fallbackOptions: buildSupportedFallbacks(configs, chosenGatewayName, input.channel),
    mode: gatewayConfig.mode
  };
}

async function submitAuthorizationStep({ tenantId, reference, otp, requestingUser }) {
  await ensurePaymentTables();
  const tid = parseInt(tenantId, 10) || 1;
  const tx = await prisma.paymentTransaction.findFirst({
    where: { tenantId: tid, reference }
  });
  if (!tx) throw new AppError('Payment transaction not found.', 404);
  if (tx.gatewayStatus === TRANSACTION_STATES.SUCCESSFUL) {
    return { transaction: _sanitizeTransactionForClient(tx), customerMessage: STATE_CUSTOMER_MESSAGES.SUCCESSFUL };
  }

  const configs = await getTenantGatewayConfigs(tid, { includeSecrets: true });
  const cfg = configs.find((c) => c.gateway === tx.gateway) || {};
  const adapter = getAdapter(tx.gateway);
  if (!adapter) throw new AppError(`Adapter for ${tx.gateway} unavailable.`, 400);

  const stepRes = await adapter.submitAuthorizationStep({
    reference: tx.reference,
    otp,
    config: cfg
  });

  const updated = await prisma.paymentTransaction.update({
    where: tx.reference ? { reference: tx.reference } : { id: tx.id },
    data: {
      gatewayStatus: stepRes.status,
      providerReference: stepRes.providerReference || tx.providerReference,
      authorizationType: stepRes.authorizationType || tx.authorizationType,
      authorizationUrl: stepRes.authorizationUrl || tx.authorizationUrl,
      ussdInstruction: stepRes.ussdInstruction || tx.ussdInstruction,
      displayMessage: stepRes.displayMessage || STATE_CUSTOMER_MESSAGES[stepRes.status]
    }
  });

  if (stepRes.shouldVerifyImmediately) {
    return verifyTransactionStatus({ tenantId: tid, reference, userId: requestingUser?.id });
  }

  return {
    transaction: _sanitizeTransactionForClient(updated),
    customerMessage: updated.displayMessage
  };
}

async function cancelPayment({ tenantId, reference, requestingUser }) {
  await ensurePaymentTables();
  const tid = parseInt(tenantId, 10) || 1;
  const tx = await prisma.paymentTransaction.findFirst({
    where: { tenantId: tid, reference }
  });
  if (!tx) throw new AppError('Payment transaction not found.', 404);

  if (tx.gatewayStatus === TRANSACTION_STATES.SUCCESSFUL || tx.accountingPosted) {
    throw new AppError('Completed payments cannot be cancelled; request a formal refund review if needed.', 400);
  }

  const outcome = await reconcileVerifiedOutcome({
    transaction: tx,
    verifiedStatus: TRANSACTION_STATES.CANCELLED,
    verifiedAmount: null,
    verifiedCurrency: tx.currency,
    providerReference: tx.providerReference,
    gatewayResponse: 'Cancelled by payer before completion.',
    source: 'USER_CANCEL',
    actorUserId: requestingUser?.id
  });

  return {
    transaction: _sanitizeTransactionForClient(outcome.transaction),
    customerMessage: STATE_CUSTOMER_MESSAGES.CANCELLED
  };
}

async function switchToFallbackMethod({ tenantId, reference, newGateway, newChannel, preferHostedCheckout, payerPhone, requestingUser, originUrl = '' }) {
  await ensurePaymentTables();
  const tid = parseInt(tenantId, 10) || 1;
  const oldTx = await prisma.paymentTransaction.findFirst({
    where: { tenantId: tid, reference }
  });
  if (!oldTx) throw new AppError('Original payment transaction not found.', 404);

  if (oldTx.gatewayStatus === TRANSACTION_STATES.SUCCESSFUL || oldTx.accountingPosted) {
    throw new AppError('Original transaction has already settled successfully.', 400);
  }

  // Cancel the previous un-settled attempt cleanly so two open prompts don't race without linkage
  if (!TERMINAL_STATES.has(oldTx.gatewayStatus)) {
    await cancelPayment({ tenantId: tid, reference, requestingUser });
  }

  return initiatePayment({
    tenantId: tid,
    requestingUser,
    originUrl,
    body: {
      paymentScope: oldTx.paymentScope,
      studentId: oldTx.studentId,
      studentIdentifier: oldTx.studentCode || (oldTx.studentId ? String(oldTx.studentId) : null),
      invoiceId: oldTx.invoiceId,
      amount: oldTx.expectedAmount || oldTx.amountPaid,
      currency: oldTx.currency,
      gateway: newGateway || (newChannel && String(newChannel).toUpperCase() !== String(oldTx.channel).toUpperCase() ? undefined : oldTx.gateway),
      channel: newChannel || oldTx.channel,
      payerPhone: payerPhone || undefined,
      payerEmail: oldTx.payerEmail || undefined,
      academicYear: oldTx.academicYear,
      term: oldTx.term,
      preferHostedCheckout: preferHostedCheckout !== undefined ? Boolean(preferHostedCheckout) : true
    }
  });
}

async function verifyTransactionStatus({ tenantId, reference, userId = null }) {
  await ensurePaymentTables();
  const tid = tenantId ? parseInt(tenantId, 10) : null;
  const where = tid ? { tenantId: tid, reference } : { reference };
  const tx = await prisma.paymentTransaction.findFirst({ where });
  if (!tx) {
    throw new AppError(`Transaction reference "${reference}" was not found.`, 404);
  }

  if (tx.gatewayStatus === TRANSACTION_STATES.SUCCESSFUL && tx.accountingPosted) {
    const existingReceipt = await prisma.paymentReceipt.findFirst({
      where: { paymentTransactionId: tx.id }
    }).catch(() => null);
    return {
      transaction: _sanitizeTransactionForClient(tx),
      receipt: existingReceipt,
      customerMessage: STATE_CUSTOMER_MESSAGES.SUCCESSFUL
    };
  }

  // Expiry check for open unconfirmed sessions
  if (
    tx.expiresAt &&
    new Date() > new Date(tx.expiresAt) &&
    [TRANSACTION_STATES.CREATED, TRANSACTION_STATES.PENDING, TRANSACTION_STATES.REQUIRES_CUSTOMER_ACTION].includes(tx.gatewayStatus)
  ) {
    const adapter = getAdapter(tx.gateway);
    const configs = await getTenantGatewayConfigs(tx.tenantId, { includeSecrets: true });
    const cfg = configs.find((c) => c.gateway === tx.gateway) || {};
    // Always verify with provider before expiring in case webhook got delayed!
    let providerCheck = null;
    if (adapter && cfg.effectiveEnabled) {
      providerCheck = await adapter.verifyTransaction({
        reference: tx.reference,
        merchantAccountNumber: tx.merchantAccountNumber,
        existingTransaction: tx,
        config: cfg
      }).catch(() => null);
    }
    if (!providerCheck || providerCheck.status !== TRANSACTION_STATES.SUCCESSFUL) {
      const expiredOutcome = await reconcileVerifiedOutcome({
        transaction: tx,
        verifiedStatus: TRANSACTION_STATES.EXPIRED,
        verifiedAmount: null,
        verifiedCurrency: tx.currency,
        providerReference: tx.providerReference,
        gatewayResponse: STATE_CUSTOMER_MESSAGES.EXPIRED,
        source: 'EXPIRY_CHECK',
        actorUserId: userId
      });
      return {
        transaction: _sanitizeTransactionForClient(expiredOutcome.transaction),
        receipt: null,
        customerMessage: STATE_CUSTOMER_MESSAGES.EXPIRED
      };
    }
  }

  const configs = await getTenantGatewayConfigs(tx.tenantId, { includeSecrets: true });
  const cfg = configs.find((c) => c.gateway === tx.gateway) || {};
  const adapter = getAdapter(tx.gateway);
  if (!adapter) {
    return {
      transaction: _sanitizeTransactionForClient(tx),
      receipt: null,
      customerMessage: STATE_CUSTOMER_MESSAGES[tx.gatewayStatus] || tx.displayMessage
    };
  }

  const verification = await adapter.verifyTransaction({
    reference: tx.reference,
    merchantAccountNumber: tx.merchantAccountNumber,
    existingTransaction: tx,
    config: cfg
  });

  const outcome = await reconcileVerifiedOutcome({
    transaction: tx,
    verifiedStatus: verification.status,
    verifiedAmount: verification.amount,
    verifiedCurrency: verification.currency,
    providerReference: verification.providerReference,
    gatewayResponse: verification.gatewayResponse,
    source: 'VERIFY_API',
    actorUserId: userId
  });

  return {
    transaction: _sanitizeTransactionForClient(outcome.transaction),
    receipt: outcome.receipt || null,
    customerMessage:
      outcome.transaction.displayMessage || STATE_CUSTOMER_MESSAGES[outcome.transaction.gatewayStatus]
  };
}

async function handleWebhook({ gateway, rawBody, headers = {}, payload = {} }) {
  await ensurePaymentTables();
  const gw = String(gateway || '').toUpperCase();
  const adapter = getAdapter(gw);
  if (!adapter) {
    throw new AppError(`Unknown webhook gateway: ${gateway}`, 400);
  }

  const parsedPayload =
    payload && Object.keys(payload).length > 0
      ? payload
      : (() => {
          try {
            return JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody || '{}'));
          } catch {
            return {};
          }
        })();

  const rawText = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : JSON.stringify(parsedPayload);
  const payloadHash = sha256Hex(rawText);

  const tentativeRef = parsedPayload?.data?.reference || parsedPayload?.reference || parsedPayload?.Data?.ClientReference || null;
  let webhookTid = 1;
  if (tentativeRef) {
    const tentativeTx = await prisma.paymentTransaction.findFirst({ where: { reference: String(tentativeRef) } }).catch(() => null);
    if (tentativeTx?.tenantId) webhookTid = tentativeTx.tenantId;
  }
  const webhookConfigs = await getTenantGatewayConfigs(webhookTid, { includeSecrets: true }).catch(() => []);
  const webhookCfg = webhookConfigs.find((c) => c.gateway === gw) || {};

  const signatureValid = adapter.verifyWebhookSignature({
    rawBody: rawText,
    headers,
    payload: parsedPayload,
    config: webhookCfg
  });

  if (!signatureValid) {
    await prisma.paymentWebhookEvent.create({
      data: {
        gateway: gw,
        eventType: 'INVALID_SIGNATURE',
        signatureValid: false,
        processingStatus: 'FAILED',
        errorMessage: 'Webhook signature check failed.',
        payloadHash,
        rawPayload: rawText.slice(0, 4000)
      }
    }).catch(() => {});
    throw new AppError('Invalid webhook signature.', 401);
  }

  const parsedEvent = adapter.parseWebhookEvent({ payload: parsedPayload });
  if (!parsedEvent || !parsedEvent.reference) {
    throw new AppError('Webhook event missing transaction reference.', 400);
  }

  // Deduplicate repeated webhooks
  const existingProcessed = await prisma.paymentWebhookEvent.findFirst({
    where: {
      gateway: gw,
      processingStatus: 'PROCESSED',
      OR: [
        ...(parsedEvent.eventId ? [{ eventId: parsedEvent.eventId }] : []),
        { payloadHash }
      ]
    }
  }).catch(() => null);

  if (existingProcessed) {
    await prisma.paymentWebhookEvent.create({
      data: {
        gateway: gw,
        eventId: parsedEvent.eventId,
        eventType: parsedEvent.eventType,
        transactionRef: parsedEvent.reference,
        providerReference: parsedEvent.providerReference,
        signatureValid: true,
        processingStatus: 'IGNORED_DUPLICATE',
        payloadHash,
        processedAt: new Date()
      }
    }).catch(() => {});
    return {
      status: 'IGNORED_DUPLICATE',
      reference: parsedEvent.reference
    };
  }

  const webhookRec = await prisma.paymentWebhookEvent.create({
    data: {
      gateway: gw,
      eventId: parsedEvent.eventId,
      eventType: parsedEvent.eventType,
      transactionRef: parsedEvent.reference,
      providerReference: parsedEvent.providerReference,
      signatureValid: true,
      processingStatus: 'RECEIVED',
      payloadHash,
      rawPayload: rawText.slice(0, 4000)
    }
  });

  try {
    const tx = await prisma.paymentTransaction.findFirst({
      where: { reference: parsedEvent.reference }
    });
    if (!tx) {
      await prisma.paymentWebhookEvent.update({
        where: { id: webhookRec.id },
        data: {
          processingStatus: 'FAILED',
          errorMessage: `No transaction found for reference ${parsedEvent.reference}`
        }
      });
      throw new AppError(`Transaction ${parsedEvent.reference} not found.`, 404);
    }

    let finalStatus = parsedEvent.mappedStatus;
    let finalAmount = parsedEvent.amount;
    let finalCurrency = parsedEvent.currency;
    let finalProviderRef = parsedEvent.providerReference;

    // Cross-verify server-to-server whenever provider requires verification or for live Paystack/Hubtel confirmations
    if (gw !== GATEWAYS.SANDBOX_PSP && parsedEvent.mappedStatus === TRANSACTION_STATES.SUCCESSFUL) {
      const configs = await getTenantGatewayConfigs(tx.tenantId, { includeSecrets: true });
      const cfg = configs.find((c) => c.gateway === gw) || {};
      if (adapter.isConfigured(cfg)) {
        const s2s = await adapter.verifyTransaction({
          reference: tx.reference,
          merchantAccountNumber: tx.merchantAccountNumber,
          existingTransaction: tx,
          config: cfg
        });
        finalStatus = s2s.status;
        finalAmount = s2s.amount ?? finalAmount;
        finalCurrency = s2s.currency || finalCurrency;
        finalProviderRef = s2s.providerReference || finalProviderRef;
      }
    }

    const reconciled = await reconcileVerifiedOutcome({
      transaction: tx,
      verifiedStatus: finalStatus,
      verifiedAmount: finalAmount,
      verifiedCurrency: finalCurrency,
      providerReference: finalProviderRef,
      gatewayResponse: `Verified via ${gw} webhook (${parsedEvent.eventType})`,
      source: 'WEBHOOK'
    });

    await prisma.paymentWebhookEvent.update({
      where: { id: webhookRec.id },
      data: {
        processingStatus: 'PROCESSED',
        processedAt: new Date()
      }
    });

    return {
      status: 'PROCESSED',
      reference: tx.reference,
      transactionStatus: reconciled.transaction.gatewayStatus,
      receiptNumber: reconciled.receipt?.receiptNumber || null
    };
  } catch (err) {
    await prisma.paymentWebhookEvent.update({
      where: { id: webhookRec.id },
      data: {
        processingStatus: 'RETRYING',
        retryCount: 1,
        nextRetryAt: new Date(Date.now() + 60 * 1000),
        errorMessage: err.message
      }
    }).catch(() => {});
    throw err;
  }
}

async function retryFailedWebhooks() {
  await ensurePaymentTables();
  const candidates = await prisma.paymentWebhookEvent.findMany({
    where: {
      signatureValid: true,
      processingStatus: { in: ['RETRYING', 'FAILED'] }
    }
  }).catch(() => []);

  const results = [];
  for (const evt of candidates) {
    if ((evt.retryCount || 0) >= 5 || !evt.transactionRef) continue;
    try {
      const verification = await verifyTransactionStatus({ reference: evt.transactionRef });
      await prisma.paymentWebhookEvent.update({
        where: { id: evt.id },
        data: {
          processingStatus: 'PROCESSED',
          processedAt: new Date(),
          retryCount: (evt.retryCount || 0) + 1
        }
      });
      results.push({ id: evt.id, reference: evt.transactionRef, outcome: verification.transaction.gatewayStatus });
    } catch (err) {
      await prisma.paymentWebhookEvent.update({
        where: { id: evt.id },
        data: {
          retryCount: (evt.retryCount || 0) + 1,
          errorMessage: err.message,
          nextRetryAt: new Date(Date.now() + 5 * 60 * 1000)
        }
      }).catch(() => {});
      results.push({ id: evt.id, reference: evt.transactionRef, error: err.message });
    }
  }
  return results;
}

async function reconcilePendingTransactions(tenantId = null) {
  await ensurePaymentTables();
  const where = {
    gatewayStatus: {
      in: [
        TRANSACTION_STATES.CREATED,
        TRANSACTION_STATES.PENDING,
        TRANSACTION_STATES.REQUIRES_CUSTOMER_ACTION,
        TRANSACTION_STATES.PROCESSING
      ]
    }
  };
  if (tenantId) where.tenantId = parseInt(tenantId, 10);

  const pending = await prisma.paymentTransaction.findMany({ where }).catch(() => []);
  const reconciled = [];
  for (const tx of pending) {
    if (!tx.reference) continue;
    try {
      const res = await verifyTransactionStatus({ tenantId: tx.tenantId, reference: tx.reference });
      reconciled.push({ reference: tx.reference, status: res.transaction.gatewayStatus });
    } catch (err) {
      reconciled.push({ reference: tx.reference, error: err.message });
    }
  }
  return { checked: pending.length, reconciled };
}

async function adminManualOrBankReconcile({ tenantId, reference, action, reason = '', actorUserId }) {
  await ensurePaymentTables();
  const tid = parseInt(tenantId, 10) || 1;
  const tx = await prisma.paymentTransaction.findFirst({ where: { tenantId: tid, reference } });
  if (!tx) throw new AppError(`Transaction ${reference} not found in institution #${tid}.`, 404);

  const act = String(action || '').toUpperCase();
  if (act === 'APPROVE_BANK_DEPOSIT') {
    if (tx.gateway !== GATEWAYS.BANK_DIRECT) {
      throw new AppError('Only BANK_DIRECT transfers require finance-office slip approval. Online gateway payments must confirm via provider webhook/API.', 400);
    }
    return reconcileVerifiedOutcome({
      transaction: tx,
      verifiedStatus: TRANSACTION_STATES.SUCCESSFUL,
      verifiedAmount: tx.expectedAmount || tx.amountPaid,
      verifiedCurrency: tx.currency,
      providerReference: tx.providerReference || `BANK-${Date.now()}`,
      gatewayResponse: reason || 'Commercial bank transfer verified by institution finance office.',
      source: 'FINANCE_BANK_VERIFICATION',
      actorUserId
    });
  }

  if (act === 'REFUND' || act === 'REVERSED' || act === 'UNDER_REVIEW' || act === 'FAILED') {
    const statusMap = {
      REFUND: TRANSACTION_STATES.REFUNDED,
      REVERSED: TRANSACTION_STATES.REVERSED,
      UNDER_REVIEW: TRANSACTION_STATES.UNDER_REVIEW,
      FAILED: TRANSACTION_STATES.FAILED
    };
    return reconcileVerifiedOutcome({
      transaction: tx,
      verifiedStatus: statusMap[act],
      verifiedAmount: tx.amountPaid,
      verifiedCurrency: tx.currency,
      providerReference: tx.providerReference,
      gatewayResponse: reason || `Marked ${statusMap[act]} by authorized finance administrator.`,
      source: 'FINANCE_ADMIN_ACTION',
      actorUserId
    });
  }

  throw new AppError(`Unsupported payment admin action: ${action}`, 400);
}

async function listTransactions({ tenantId, studentId, status, gateway, scope }) {
  await ensurePaymentTables();
  const where = {};
  if (tenantId !== null && tenantId !== undefined && tenantId !== 'ALL') {
    where.tenantId = parseInt(tenantId, 10) || 1;
  }
  if (studentId) where.studentId = parseInt(studentId, 10);
  if (status) where.gatewayStatus = String(status).toUpperCase();
  if (gateway) where.gateway = String(gateway).toUpperCase();
  if (scope) where.paymentScope = String(scope).toUpperCase();

  const list = await prisma.paymentTransaction.findMany({ where }).catch(() => []);
  list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  const userMap = await _buildUsersLookupMap(list);
  return list.map((tx) => _sanitizeTransactionForClient(tx, userMap));
}

async function getReceipt({ tenantId, receiptOrRef }) {
  await ensurePaymentTables();
  const where = {
    OR: [{ receiptNumber: receiptOrRef }, { transactionRef: receiptOrRef }]
  };
  if (tenantId) where.tenantId = parseInt(tenantId, 10) || 1;
  const receipt = await prisma.paymentReceipt.findFirst({ where }).catch(() => null);
  if (!receipt) throw new AppError(`Official receipt "${receiptOrRef}" not found.`, 404);
  return receipt;
}

async function triggerSandboxConfirmation({ reference, outcome = 'SUCCESSFUL' }) {
  await ensurePaymentTables();
  const tx = await prisma.paymentTransaction.findFirst({ where: { reference } });
  if (!tx) throw new AppError('Sandbox transaction not found.', 404);
  if (tx.gateway !== GATEWAYS.SANDBOX_PSP) {
    throw new AppError('Sandbox webhook simulator can only be invoked on SANDBOX_PSP test transactions.', 403);
  }
  const adapter = getAdapter(GATEWAYS.SANDBOX_PSP);
  const webhookPayload = {
    eventId: `sbx_evt_${reference}_${Date.now()}`,
    reference,
    outcome: String(outcome || 'SUCCESSFUL').toUpperCase(),
    amount: tx.expectedAmount || tx.amountPaid,
    currency: tx.currency || 'GHS',
    providerReference: `SBX-AUTH-${reference.slice(-6)}`
  };
  const rawBody = JSON.stringify(webhookPayload);
  const signature = adapter.signWebhookPayload(rawBody);

  return handleWebhook({
    gateway: GATEWAYS.SANDBOX_PSP,
    rawBody,
    headers: { 'x-sandbox-signature': signature },
    payload: webhookPayload
  });
}

async function getAdminOverview(tenantId = null) {
  await ensurePaymentTables();
  const [configs, transactions, webhooks, receipts, auditLogs] = await Promise.all([
    getTenantGatewayConfigs(tenantId || 1),
    prisma.paymentTransaction.findMany(tenantId ? { where: { tenantId: parseInt(tenantId, 10) } } : {}).catch(() => []),
    prisma.paymentWebhookEvent.findMany({}).catch(() => []),
    prisma.paymentReceipt.findMany(tenantId ? { where: { tenantId: parseInt(tenantId, 10) } } : {}).catch(() => []),
    prisma.auditLog.findMany({
      where: {
        module: 'PAYMENTS',
        ...(tenantId ? { tenantId: parseInt(tenantId, 10) } : {})
      },
      orderBy: { createdAt: 'desc' },
      take: 60
    }).catch(() => [])
  ]);

  transactions.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  webhooks.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

  const userMap = await _buildUsersLookupMap(transactions);
  const enrichedAllTx = transactions.map((t) => _sanitizeTransactionForClient(t, userMap));
  const successfulFeeTx = enrichedAllTx.filter(
    (t) => t.gatewayStatus === TRANSACTION_STATES.SUCCESSFUL && t.paymentScope !== PAYMENT_SCOPES.SUBSCRIPTION
  );
  const studentSelfTx = successfulFeeTx.filter((t) => t.paidByRole === 'STUDENT');
  const parentPaidTx = successfulFeeTx.filter((t) => t.paidByRole === 'PARENT');
  const schoolReceivingAccounts = extractSchoolReceivingAccounts(configs);

  const gatewayHealth = configs.map((c) => ({
    gateway: c.gateway,
    mode: c.mode,
    configured: Boolean(c.adapterConfigured),
    active: Boolean(c.effectiveEnabled),
    channelsCount: (c.supportedChannels || []).length,
    supportedChannels: c.supportedChannels || [],
    hasSecretKey: Boolean(c.hasSecretKey),
    status: c.effectiveEnabled ? 'OPERATIONAL' : c.adapterConfigured ? 'STANDBY_DISABLED' : 'CREDENTIALS_REQUIRED'
  }));

  // Developer Subscription Revenue & Per-School Subscription Tracker
  const subscriptionTx = enrichedAllTx.filter((t) => t.paymentScope === PAYMENT_SCOPES.SUBSCRIPTION);
  const allTenants = !tenantId
    ? await prisma.tenant.findMany({ where: { isDeleted: false }, select: { id: true, name: true, code: true, status: true } }).catch(() => [])
    : [];
  const allDbSubs = !tenantId
    ? await prisma.subscription.findMany({}).catch(() => [])
    : await prisma.subscription.findMany({ where: { tenantId: parseInt(tenantId, 10) } }).catch(() => []);
  const tenantNameMap = new Map(allTenants.map((t) => [t.id, t]));

  const subscriptionTracker = {
    developerPaymentDestination: DEVELOPER_PAYMENT_DESTINATION,
    confirmedRevenueTotal: roundMoney(
      subscriptionTx
        .filter((t) => t.gatewayStatus === TRANSACTION_STATES.SUCCESSFUL)
        .reduce((sum, t) => sum + Number(t.amountPaid || 0), 0)
    ),
    pendingSubscriptionsCount: subscriptionTx.filter((t) =>
      [TRANSACTION_STATES.CREATED, TRANSACTION_STATES.PENDING, TRANSACTION_STATES.REQUIRES_CUSTOMER_ACTION, TRANSACTION_STATES.PROCESSING, TRANSACTION_STATES.UNDER_REVIEW].includes(t.gatewayStatus)
    ).length,
    failedSubscriptionsCount: subscriptionTx.filter((t) =>
      [TRANSACTION_STATES.FAILED, TRANSACTION_STATES.CANCELLED, TRANSACTION_STATES.EXPIRED].includes(t.gatewayStatus)
    ).length,
    refundedSubscriptionsTotal: roundMoney(
      subscriptionTx
        .filter((t) => [TRANSACTION_STATES.REFUNDED, TRANSACTION_STATES.REVERSED].includes(t.gatewayStatus))
        .reduce((sum, t) => sum + Number(t.amountPaid || 0), 0)
    ),
    expiredTenantsCount: allTenants.filter((t) => ['EXPIRED', 'SUSPENDED', 'LOCKED'].includes(String(t.status || '').toUpperCase())).length,
    records: subscriptionTx.slice(0, 100).map((t) => {
      const tInfo = tenantNameMap.get(Number(t.tenantId)) || {};
      const dbSub = allDbSubs.find((s) => Number(s.tenantId) === Number(t.tenantId));
      return {
        reference: t.reference,
        tenantId: t.tenantId,
        schoolName: tInfo.name || t.studentName || `Institution #${t.tenantId}`,
        schoolCode: tInfo.code || `GBS-${t.tenantId}`,
        subscriptionPlan: t.term || dbSub?.planName || t.feeAccount || 'GBS Platform Subscription',
        expectedAmount: Number(t.expectedAmount || t.amountPaid || 0),
        amountPaid: Number(t.amountPaid || 0),
        currency: t.currency || 'GHS',
        gateway: t.gateway,
        channel: t.channel,
        gatewayStatus: t.gatewayStatus,
        paymentDate: t.paidAt || t.createdAt,
        confirmed: t.gatewayStatus === TRANSACTION_STATES.SUCCESSFUL,
        receiptNumber: t.receiptNumber || null
      };
    })
  };

  return {
    configs,
    schoolReceivingAccounts,
    developerPaymentDestination: DEVELOPER_PAYMENT_DESTINATION,
    subscriptionTracker,
    gatewayHealth,
    transactions: enrichedAllTx.slice(0, 100),
    webhooks: webhooks.slice(0, 100),
    receipts: receipts.slice(0, 50),
    auditLogs: Array.isArray(auditLogs) ? auditLogs.slice(0, 60) : [],
    stats: {
      totalTransactions: transactions.length,
      successful: transactions.filter((t) => t.gatewayStatus === TRANSACTION_STATES.SUCCESSFUL).length,
      pendingOrActionRequired: transactions.filter((t) =>
        [TRANSACTION_STATES.CREATED, TRANSACTION_STATES.PENDING, TRANSACTION_STATES.REQUIRES_CUSTOMER_ACTION, TRANSACTION_STATES.PROCESSING].includes(t.gatewayStatus)
      ).length,
      failedOrCancelled: transactions.filter((t) =>
        [TRANSACTION_STATES.FAILED, TRANSACTION_STATES.CANCELLED, TRANSACTION_STATES.EXPIRED].includes(t.gatewayStatus)
      ).length,
      underReviewOrReversed: transactions.filter((t) =>
        [TRANSACTION_STATES.UNDER_REVIEW, TRANSACTION_STATES.REVERSED, TRANSACTION_STATES.REFUNDED].includes(t.gatewayStatus)
      ).length,
      failedWebhooks: webhooks.filter((w) => w.processingStatus === 'FAILED' || w.processingStatus === 'RETRYING').length,
      schoolFeeSettledTotal: roundMoney(
        successfulFeeTx.reduce((sum, t) => sum + Number(t.amountPaid || 0), 0)
      ),
      subscriptionSettledTotal: roundMoney(
        transactions
          .filter((t) => t.gatewayStatus === TRANSACTION_STATES.SUCCESSFUL && t.paymentScope === PAYMENT_SCOPES.SUBSCRIPTION)
          .reduce((sum, t) => sum + Number(t.amountPaid || 0), 0)
      ),
      studentSelfPaidCount: studentSelfTx.length,
      studentSelfPaidTotal: roundMoney(studentSelfTx.reduce((sum, t) => sum + Number(t.amountPaid || 0), 0)),
      parentPaidCount: parentPaidTx.length,
      parentPaidTotal: roundMoney(parentPaidTx.reduce((sum, t) => sum + Number(t.amountPaid || 0), 0))
    }
  };
}

function _resolveDestinationAccountSummary(receivingAccounts, channel, gateway, scope = 'SCHOOL_FEES', tenantName = 'School') {
  if (scope === PAYMENT_SCOPES.SUBSCRIPTION) {
    return `GBS Developer Collection (${DEVELOPER_PAYMENT_DESTINATION.primaryNetwork}: ${DEVELOPER_PAYMENT_DESTINATION.momoNumber} via Official Gateway)`;
  }
  const ch = String(channel || '').toUpperCase();
  if (gateway === GATEWAYS.BANK_DIRECT || ch === CHANNELS.BANK_TRANSFER) {
    if (receivingAccounts?.bank?.configured) {
      return `${receivingAccounts.bank.bankName} • A/C ${receivingAccounts.bank.bankAccountNumber} (${receivingAccounts.bank.bankAccountName})`;
    }
    return `${tenantName} Official Bank Account`;
  }
  if ([CHANNELS.MTN_MOMO, CHANNELS.TELECEL_CASH, CHANNELS.AT_MONEY].includes(ch)) {
    if (receivingAccounts?.momo?.configured) {
      return `${receivingAccounts.momo.network || 'Official School MoMo'} • ${receivingAccounts.momo.number} (${receivingAccounts.momo.accountName})`;
    }
    if (receivingAccounts?.hubtelMerchantAccount) {
      return `${tenantName} Hubtel Merchant #${receivingAccounts.hubtelMerchantAccount}`;
    }
    if (receivingAccounts?.paystackSubaccountCode) {
      return `${tenantName} Paystack Subaccount ${receivingAccounts.paystackSubaccountCode}`;
    }
    return `${tenantName} Official School MoMo Account`;
  }
  if (receivingAccounts?.paystackSubaccountCode) {
    return `${tenantName} Card Settlement (${receivingAccounts.paystackSubaccountCode})`;
  }
  if (receivingAccounts?.bank?.configured) {
    return `${receivingAccounts.bank.bankName} • A/C ${receivingAccounts.bank.bankAccountNumber}`;
  }
  return `${tenantName} Official School Collection Account`;
}

async function _buildUsersLookupMap(transactions = []) {
  const userIds = [
    ...new Set(
      (transactions || [])
        .flatMap((t) => [t?.studentId, t?.payerUserId, t?.receivedById])
        .filter((id) => Number.isInteger(Number(id)) && Number(id) > 0)
        .map((id) => Number(id))
    )
  ];
  if (userIds.length === 0) return {};
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, firstName: true, lastName: true, username: true, email: true, role: true }
  }).catch(() => []);
  const map = {};
  users.forEach((u) => { map[u.id] = u; });
  return map;
}

function _sanitizeTransactionForClient(tx, userMap = {}) {
  if (!tx) return null;
  const copy = { ...tx };
  // Ensure no sensitive secrets ever leak
  delete copy.rawResponse;

  let meta = {};
  try {
    meta = copy.metadataJson ? JSON.parse(copy.metadataJson) : {};
  } catch { }

  const stuUser = copy.studentId ? userMap[copy.studentId] : null;
  const payerUser = copy.payerUserId ? userMap[copy.payerUserId] : (copy.receivedById ? userMap[copy.receivedById] : null);

  const studentName =
    copy.studentName ||
    meta.studentName ||
    (stuUser ? `${stuUser.firstName || ''} ${stuUser.lastName || ''}`.trim() : null) ||
    (copy.paymentScope === PAYMENT_SCOPES.SUBSCRIPTION ? (meta.institutionName || 'School Institution') : null);
  const studentCode =
    meta.studentCode ||
    copy.studentCode ||
    stuUser?.username ||
    (copy.studentId ? `STU-${copy.tenantId || 1}-${copy.studentId}` : null);
  const paidByRole = String(
    copy.paidByRole ||
    meta.paidByRole ||
    payerUser?.role ||
    (copy.paymentScope === PAYMENT_SCOPES.SUBSCRIPTION
      ? 'ADMIN'
      : (copy.payerUserId && copy.studentId && Number(copy.payerUserId) === Number(copy.studentId) ? 'STUDENT' : 'PARENT'))
  ).toUpperCase();
  const paidByName =
    copy.paidByName ||
    meta.paidByName ||
    (payerUser ? `${payerUser.firstName || ''} ${payerUser.lastName || ''}`.trim() || payerUser.email : null) ||
    (paidByRole === 'STUDENT' ? studentName : copy.payerEmail || 'Verified Payer');
  const paidByLabel =
    copy.paidByLabel ||
    meta.paidByLabel ||
    (paidByRole === 'STUDENT'
      ? 'Student (Self-Payment)'
      : paidByRole === 'PARENT'
        ? 'Parent / Guardian'
        : paidByRole === 'ACCOUNTANT'
          ? 'School Accountant'
          : paidByRole);
  const payeeReference =
    copy.payeeReference ||
    meta.payeeReference ||
    (copy.paymentScope === PAYMENT_SCOPES.SUBSCRIPTION
      ? `${meta.institutionName || 'School'} — Subscription`
      : paidByRole === 'STUDENT'
        ? `${studentName || 'Student'}${studentCode ? ` (${studentCode})` : ''} — Paid by Student (Self)`
        : paidByRole === 'PARENT'
          ? `${studentName || 'Student'}${studentCode ? ` (${studentCode})` : ''} — Paid by Parent: ${paidByName}`
          : `${studentName || 'Student'}${studentCode ? ` (${studentCode})` : ''} — ${paidByLabel}`);

  return {
    ...copy,
    studentName,
    studentCode,
    paidByRole,
    paidByName,
    paidByLabel,
    payeeReference,
    destinationAccountSummary: copy.destinationAccountSummary || meta.destinationAccountSummary || null
  };
}

module.exports = {
  getStudentFeeStatement,
  getStudentAccessClearance,
  submitBankDepositProof,
  initiatePayment,
  submitAuthorizationStep,
  switchToFallbackMethod,
  cancelPayment,
  verifyTransactionStatus,
  handleWebhook,
  retryFailedWebhooks,
  reconcilePendingTransactions,
  adminManualOrBankReconcile,
  listTransactions,
  getReceipt,
  getFinancialReports,
  exportFinancialReportCsv,
  getTenantGatewayConfigs,
  upsertTenantGatewayConfig,
  resolveGatewayAndChannels,
  testGatewayConnectivity,
  triggerSandboxConfirmation,
  getAdminOverview
};
