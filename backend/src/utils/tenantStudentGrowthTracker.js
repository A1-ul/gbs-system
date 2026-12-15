'use strict';

const {
  readPersistentStore,
  getCachedReadOnlyStore,
  writePersistentStore,
  isPermanentlyDeleted
} = require('../core/database/persistentStore');
const {
  resolveCountryNorm,
  convertGhsToCountryCurrency
} = require('./countryLanguageNorms');

/**
 * GBS Official Student-Based Policy Rates & Real-Time Tenant Student Growth / Billing Tracker
 *
 * Single authoritative source of truth for:
 *  - Active per-student monthly policy rates (updatable live by Developer Policy Broadcast)
 *  - Per-tenant onboarding student baseline vs live active student count & growth delta
 *  - Exact payable amounts (Monthly, 4-Month Term/Semester, 3/6/9/12-Month discounted plans)
 *  - Real-time Socket.IO notification to Developer Control Center when any tenant adds/admits students
 */

const DEFAULT_POLICY_RATES = Object.freeze({
  JHS: 3,        // Nursery - JHS: GH₵ 3 / student / month (GH₵ 12 / 4-month term)
  SHS: 5,        // Senior High School: GH₵ 5 / student / month (GH₵ 20 / 4-month term)
  TVET: 10,      // Technical / TVET: GH₵ 10 / student / month (GH₵ 40 / 4-month semester)
  UNIVERSITY: 10 // University / Tertiary: GH₵ 10 / student / month (GH₵ 40 / 4-month semester)
});

function round2(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}

function resolveInstitutionTierKey(tierInput = 'JHS') {
  const norm = String(tierInput || 'JHS').trim().toUpperCase();
  if (norm.includes('UNI') || norm.includes('TERTIARY') || norm.includes('COLLEGE')) {
    return 'UNIVERSITY';
  }
  if (norm.includes('TECH') || norm.includes('TVET') || norm.includes('VOCAT') || norm.includes('POLYTECH')) {
    return 'TVET';
  }
  if (norm.includes('SHS') || norm.includes('SENIOR') || norm.includes('SECONDARY') || norm.includes('HIGH')) {
    return 'SHS';
  }
  return 'JHS';
}

function getTierDisplayLabel(tierKey) {
  switch (resolveInstitutionTierKey(tierKey)) {
    case 'UNIVERSITY': return 'University / Tertiary';
    case 'TVET': return 'Technical / TVET';
    case 'SHS': return 'Senior High School (SHS)';
    default: return 'Nursery – JHS';
  }
}

function normalizeRatesObject(raw = {}, fallback = DEFAULT_POLICY_RATES) {
  const toPositive = (v, fb) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? round2(n) : fb;
  };
  return {
    JHS: toPositive(raw?.JHS ?? raw?.NURSERY_TO_JHS, fallback.JHS),
    SHS: toPositive(raw?.SHS, fallback.SHS),
    TVET: toPositive(raw?.TVET ?? raw?.TECHNICAL, fallback.TVET),
    UNIVERSITY: toPositive(raw?.UNIVERSITY, fallback.UNIVERSITY)
  };
}

function getRatePerStudentForTier(tierInput = 'JHS') {
  const policy = getActiveStudentPricingPolicy();
  const tierKey = resolveInstitutionTierKey(tierInput);
  return Number(policy?.rates?.[tierKey] ?? DEFAULT_POLICY_RATES[tierKey] ?? DEFAULT_POLICY_RATES.JHS);
}

function getActiveStudentPricingPolicy() {
  const store = getCachedReadOnlyStore();
  const savedRates = store.platformSettings?.onboardingRates || {};
  const meta = store.platformSettings?.pricingPolicyMeta || {};
  const rates = normalizeRatesObject(savedRates, DEFAULT_POLICY_RATES);
  const history = Array.isArray(store.pricingPolicyHistory) ? store.pricingPolicyHistory : [];

  return {
    rates,
    termRates: {
      JHS: round2(rates.JHS * 4),
      SHS: round2(rates.SHS * 4),
      TVET: round2(rates.TVET * 4),
      UNIVERSITY: round2(rates.UNIVERSITY * 4)
    },
    currency: 'GHS',
    currencySymbol: 'GH₵',
    freeTrialMonths: 4,
    freeTrialDays: 120,
    policyVersion: meta.policyVersion || 'v2026.1',
    effectiveDate: meta.effectiveDate || '2026-01-01',
    updatedAt: meta.updatedAt || store.platformSettings?.updatedAt || null,
    updatedBy: meta.updatedBy || store.platformSettings?.updatedBy || 'DEVELOPER',
    lastIncrementSummary: meta.lastIncrementSummary || null,
    history: history.slice(0, 20)
  };
}

function updateActiveStudentPricingPolicy(newRatesRaw, metaInput = {}) {
  const prevPolicy = getActiveStudentPricingPolicy();
  const nextRates = normalizeRatesObject(newRatesRaw, prevPolicy.rates);
  const nowIso = new Date().toISOString();
  const effectiveDate = String(metaInput.effectiveDate || nowIso.slice(0, 10)).trim();
  const updatedBy = String(metaInput.updatedBy || 'DEVELOPER').trim();
  const reason = String(metaInput.reason || metaInput.title || 'Developer Student-Based Pricing Policy Update').trim();

  const changes = ['JHS', 'SHS', 'TVET', 'UNIVERSITY']
    .filter((k) => Number(prevPolicy.rates[k]) !== Number(nextRates[k]))
    .map((k) => ({
      tier: k,
      label: getTierDisplayLabel(k),
      previousRate: prevPolicy.rates[k],
      newRate: nextRates[k],
      delta: round2(nextRates[k] - prevPolicy.rates[k]),
      previousTermRate: round2(prevPolicy.rates[k] * 4),
      newTermRate: round2(nextRates[k] * 4)
    }));

  const historyEntry = {
    id: `POL-RATE-${Date.now()}`,
    previousRates: prevPolicy.rates,
    newRates: nextRates,
    changes,
    effectiveDate,
    reason,
    updatedBy,
    updatedAt: nowIso
  };

  const nextVersion = `v${new Date().getFullYear()}.${(prevPolicy.history.length || 0) + 2}`;

  writePersistentStore((curr) => ({
    ...curr,
    platformSettings: {
      ...(curr.platformSettings || {}),
      onboardingRates: nextRates,
      pricingPolicyMeta: {
        policyVersion: nextVersion,
        effectiveDate,
        updatedAt: nowIso,
        updatedBy,
        lastIncrementSummary: reason
      },
      updatedAt: nowIso,
      updatedBy
    },
    pricingPolicyHistory: [
      historyEntry,
      ...(Array.isArray(curr.pricingPolicyHistory) ? curr.pricingPolicyHistory : [])
    ].slice(0, 50)
  }));

  try {
    const socketServer = require('../core/socket/socketServer');
    const io = typeof socketServer.getIO === 'function' ? socketServer.getIO() : null;
    if (io) {
      io.emit('gbs_pricing_policy_updated', {
        rates: nextRates,
        previousRates: prevPolicy.rates,
        changes,
        effectiveDate,
        policyVersion: nextVersion,
        reason,
        updatedAt: nowIso
      });
    }
  } catch { }

  return {
    previousRates: prevPolicy.rates,
    rates: nextRates,
    changes,
    effectiveDate,
    policyVersion: nextVersion,
    updatedAt: nowIso,
    historyEntry
  };
}

function computeStudentBasedBill(studentCount = 0, tierInput = 'JHS', customRates = null) {
  const count = Math.max(0, parseInt(studentCount, 10) || 0);
  const tierKey = resolveInstitutionTierKey(tierInput);
  const rates = customRates ? normalizeRatesObject(customRates) : getActiveStudentPricingPolicy().rates;
  const ratePerStudentMonthly = rates[tierKey] || DEFAULT_POLICY_RATES[tierKey];
  const ratePerStudentTerm = round2(ratePerStudentMonthly * 4);

  const monthlyAmount = round2(count * ratePerStudentMonthly);
  const term4MonthsAmount = round2(monthlyAmount * 4);
  const threeMonthsAmount = round2(monthlyAmount * 3 * 0.97);  // 3% discount
  const sixMonthsAmount = round2(monthlyAmount * 6 * 0.95);    // 5% discount
  const nineMonthsAmount = round2(monthlyAmount * 9 * 0.93);   // 7% discount
  const annual12MonthsAmount = round2(monthlyAmount * 12 * 0.90); // 10% discount

  return {
    studentCount: count,
    tierKey,
    tierLabel: getTierDisplayLabel(tierKey),
    ratePerStudentMonthly,
    ratePerStudentTerm,
    monthlyAmount,
    term4MonthsAmount,
    threeMonthsAmount,
    sixMonthsAmount,
    nineMonthsAmount,
    annual12MonthsAmount
  };
}

function recordTenantOnboardingBaseline({
  tenantId,
  tenantCode = '',
  institutionName = '',
  institutionType = 'NURSERY_TO_JHS',
  initialStudentCount = 0,
  source = 'ONBOARDING'
} = {}) {
  const key = String(tenantId || tenantCode || '').trim();
  if (!key) return null;
  const count = Math.max(0, parseInt(initialStudentCount, 10) || 0);
  const nowIso = new Date().toISOString();
  let saved = null;

  writePersistentStore((curr) => {
    const map = curr.tenantBillingBaselines && typeof curr.tenantBillingBaselines === 'object'
      ? { ...curr.tenantBillingBaselines }
      : {};
    const existing = map[key];
    // Preserve earliest onboarding baseline if already captured and positive
    const baselineCount = existing && Number(existing.initialStudentCount) > 0
      ? Number(existing.initialStudentCount)
      : count;

    saved = {
      ...(existing || {}),
      tenantId: tenantId || existing?.tenantId || null,
      tenantCode: tenantCode || existing?.tenantCode || '',
      institutionName: institutionName || existing?.institutionName || '',
      institutionType: institutionType || existing?.institutionType || 'NURSERY_TO_JHS',
      initialStudentCount: baselineCount,
      trackedAdditionsCount: Number(existing?.trackedAdditionsCount || 0),
      onboardedAt: existing?.onboardedAt || nowIso,
      updatedAt: nowIso,
      source: existing?.source || source
    };
    map[key] = saved;
    return { ...curr, tenantBillingBaselines: map };
  });

  return saved;
}

function recordTenantStudentAddition({
  tenantId,
  tenantCode = '',
  studentId = null,
  studentName = '',
  studentEmail = '',
  source = 'ADMISSION_ENROLLED'
} = {}) {
  const tidNum = parseInt(tenantId, 10);
  const key = Number.isFinite(tidNum) && tidNum > 0 ? String(tidNum) : String(tenantCode || '').trim();
  if (!key) return null;

  const dedupeKey = String(studentEmail || studentId || `${studentName}_${Date.now()}`).trim().toLowerCase();
  const nowIso = new Date().toISOString();
  let insertedEvent = null;
  let totalTrackedAdditions = 0;

  writePersistentStore((curr) => {
    const eventsByTenant = curr.tenantStudentGrowthEvents && typeof curr.tenantStudentGrowthEvents === 'object'
      ? { ...curr.tenantStudentGrowthEvents }
      : {};
    const existingEvents = Array.isArray(eventsByTenant[key]) ? eventsByTenant[key] : [];

    // Prevent double-counting the same student if synced from multiple hooks
    const alreadyRecorded = existingEvents.some(
      (ev) => String(ev.dedupeKey || '').toLowerCase() === dedupeKey
    );
    if (alreadyRecorded) {
      totalTrackedAdditions = existingEvents.length;
      return curr;
    }

    insertedEvent = {
      id: `STG-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`,
      dedupeKey,
      tenantId: Number.isFinite(tidNum) ? tidNum : null,
      tenantCode: String(tenantCode || '').trim(),
      studentId: studentId || null,
      studentName: String(studentName || 'Enrolled Student').trim(),
      source: String(source || 'STUDENT_ADDED').toUpperCase(),
      addedAt: nowIso
    };

    const nextEvents = [insertedEvent, ...existingEvents].slice(0, 500);
    eventsByTenant[key] = nextEvents;
    totalTrackedAdditions = nextEvents.length;

    const baselines = curr.tenantBillingBaselines && typeof curr.tenantBillingBaselines === 'object'
      ? { ...curr.tenantBillingBaselines }
      : {};
    const prevBase = baselines[key] || {
      tenantId: Number.isFinite(tidNum) ? tidNum : null,
      tenantCode: String(tenantCode || '').trim(),
      initialStudentCount: 0,
      onboardedAt: nowIso
    };
    baselines[key] = {
      ...prevBase,
      trackedAdditionsCount: totalTrackedAdditions,
      lastStudentAddedAt: nowIso,
      updatedAt: nowIso
    };

    return {
      ...curr,
      tenantStudentGrowthEvents: eventsByTenant,
      tenantBillingBaselines: baselines
    };
  });

  if (insertedEvent) {
    try {
      const socketServer = require('../core/socket/socketServer');
      const io = typeof socketServer.getIO === 'function' ? socketServer.getIO() : null;
      if (io) {
        io.emit('gbs_tenant_student_growth', {
          tenantId: Number.isFinite(tidNum) ? tidNum : null,
          tenantCode: String(tenantCode || '').trim(),
          trackedAdditionsCount: totalTrackedAdditions,
          source: insertedEvent.source,
          addedAt: nowIso
        });
      }
    } catch { }
  }

  return { insertedEvent, totalTrackedAdditions };
}

/**
 * Compute authoritative live student counts, onboarding baseline, growth delta,
 * and exact payable amounts for ALL active/onboarded tenants for Developer Control Center.
 */
async function buildAllTenantsBillingLedger({ prisma, authService } = {}) {
  const policy = getActiveStudentPricingPolicy();
  const store = readPersistentStore();
  const dynamicList = authService && typeof authService.getDynamicInstitutions === 'function'
    ? authService.getDynamicInstitutions()
    : [];

  let dbTenants = [];
  try {
    dbTenants = await prisma.tenant.findMany({
      where: { isDeleted: false },
      include: {
        subscriptions: { orderBy: { createdAt: 'desc' }, take: 3 },
        institutionRegistrations: { orderBy: { createdAt: 'desc' }, take: 1 },
        users: {
          where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] }, isDeleted: false },
          select: { id: true, email: true, firstName: true, lastName: true, role: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
  } catch { }

  // Fetch live active student users from PostgreSQL grouped per tenant (deduplicated)
  const dbStudentSetsByTenant = new Map();
  const addStudentKey = (tid, key) => {
    const k = Number(tid);
    if (!Number.isFinite(k) || k <= 0 || !key) return;
    if (!dbStudentSetsByTenant.has(k)) dbStudentSetsByTenant.set(k, new Set());
    dbStudentSetsByTenant.get(k).add(String(key).trim().toLowerCase());
  };

  try {
    const dbStudentUsers = await prisma.user.findMany({
      where: { role: 'STUDENT', isDeleted: false, isActive: true },
      select: { id: true, tenantId: true, email: true, username: true }
    });
    for (const u of dbStudentUsers || []) {
      addStudentKey(u.tenantId, u.email || u.username || `u_${u.id}`);
    }
  } catch { }

  try {
    if (prisma.admissionApplication && typeof prisma.admissionApplication.findMany === 'function') {
      const enrolledApps = await prisma.admissionApplication.findMany({
        where: { stage: { in: ['ENROLLED', 'APPROVED'] } },
        select: { id: true, tenantId: true, applicationNumber: true, studentFirstName: true, studentLastName: true }
      });
      for (const a of enrolledApps || []) {
        const keyVal = a.applicationNumber || `${a.studentFirstName || ''}_${a.studentLastName || ''}_adm_${a.id}`;
        if (keyVal) addStudentKey(a.tenantId, keyVal);
      }
    }
  } catch { }

  // Also include persistentStore active registered student users (standby / hybrid resilience, deduplicated by email)
  const regUsers = Array.isArray(store.registeredUsers) ? store.registeredUsers : [];
  for (const ru of regUsers) {
    if (!ru || String(ru.role || '').toUpperCase() !== 'STUDENT') continue;
    if (ru.isDeleted === true || ru.isActive === false) continue;
    const status = String(ru.status || 'ACTIVE').toUpperCase();
    if (['INACTIVE', 'DELETED', 'ARCHIVED', 'GRADUATED', 'ALUMNI', 'WITHDRAWN', 'REJECTED'].includes(status)) continue;
    const tid = parseInt(ru.tenantId, 10) || 1;
    addStudentKey(tid, ru.email || ru.username || `ru_${ru.id}`);
  }

  // Merge verified payments from store.subscriptions by tenantId / tenantCode / institutionName
  const verifiedSubs = Array.isArray(store.subscriptions) ? store.subscriptions : [];
  const tenantLocaleMap = store.tenantLocalePreferences && typeof store.tenantLocalePreferences === 'object'
    ? store.tenantLocalePreferences
    : {};
  const baselinesMap = store.tenantBillingBaselines && typeof store.tenantBillingBaselines === 'object'
    ? store.tenantBillingBaselines
    : {};
  const growthEventsMap = store.tenantStudentGrowthEvents && typeof store.tenantStudentGrowthEvents === 'object'
    ? store.tenantStudentGrowthEvents
    : {};

  // Build deduplicated tenant catalog from Prisma tenants + approved dynamic institutions
  const mergedTenants = [];
  const seenKeySet = new Set();

  for (const t of dbTenants || []) {
    if (!t || (!t.name && !t.code)) continue;
    if (isPermanentlyDeleted(t.id) || isPermanentlyDeleted(t.code)) continue;
    const codeKey = String(t.code || `ID_${t.id}`).trim().toUpperCase();
    seenKeySet.add(codeKey);
    mergedTenants.push({ source: 'PRISMA', tenant: t });
  }

  for (const d of dynamicList || []) {
    if (!d || (!d.institutionName && !d.tenantCode)) continue;
    const isApproved = d.status === 'APPROVED' || d.status === 'ACTIVE' || d.isApproved === true;
    if (!isApproved) continue;
    if (isPermanentlyDeleted(d.id) || isPermanentlyDeleted(d.tenantCode)) continue;
    const codeKey = String(d.tenantCode || `DYN_${d.id}`).trim().toUpperCase();
    if (seenKeySet.has(codeKey)) continue;
    seenKeySet.add(codeKey);
    mergedTenants.push({
      source: 'DYNAMIC',
      tenant: {
        id: Number(d.tenantId) || d.id || 0,
        name: d.institutionName || 'Registered Institution',
        code: d.tenantCode || codeKey,
        institutionType: d.institutionType || 'NURSERY_TO_JHS',
        status: d.status || 'ACTIVE',
        createdAt: d.createdAt || new Date().toISOString(),
        totalStudentsEnrolled: Number(d.totalStudentsEnrolled || d.studentCount || 0),
        subscriptions: [],
        institutionRegistrations: [d],
        users: []
      }
    });
  }

  const rows = mergedTenants.map(({ tenant: t }) => {
    const tid = Number(t.id) || 0;
    const dynMatch = dynamicList.find(
      (d) =>
        (tid > 0 && Number(d.tenantId) === tid) ||
        (d.tenantCode && t.code && String(d.tenantCode).toUpperCase() === String(t.code).toUpperCase()) ||
        (d.institutionName && t.name && String(d.institutionName).toLowerCase() === String(t.name).toLowerCase())
    );
    const regRel = Array.isArray(t.institutionRegistrations) ? t.institutionRegistrations[0] : null;
    const adminUser = Array.isArray(t.users) ? t.users[0] : null;
    const latestSub = Array.isArray(t.subscriptions) ? t.subscriptions[0] : null;

    const baselineEntry = baselinesMap[String(tid)] || baselinesMap[String(t.code || '').trim()] || null;
    const growthEvents = [
      ...(Array.isArray(growthEventsMap[String(tid)]) ? growthEventsMap[String(tid)] : []),
      ...(t.code && Array.isArray(growthEventsMap[String(t.code).trim()]) ? growthEventsMap[String(t.code).trim()] : [])
    ];
    // Deduplicate growthEvents by id
    const uniqueGrowthEvents = [];
    const evSeen = new Set();
    for (const ev of growthEvents) {
      if (!ev || evSeen.has(ev.id)) continue;
      evSeen.add(ev.id);
      uniqueGrowthEvents.push(ev);
    }

    const liveDbStudents = tid > 0 && dbStudentSetsByTenant.has(tid)
      ? dbStudentSetsByTenant.get(tid).size
      : 0;

    const declaredAtOnboarding = Math.max(
      0,
      parseInt(
        baselineEntry?.initialStudentCount ??
        regRel?.totalStudentsEnrolled ??
        dynMatch?.totalStudentsEnrolled ??
        t.totalStudentsEnrolled ??
        0,
        10
      ) || 0
    );

    const onboardedStudents = declaredAtOnboarding > 0
      ? declaredAtOnboarding
      : Math.max(0, liveDbStudents - uniqueGrowthEvents.length);

    const trackedAdditionsCount = uniqueGrowthEvents.length;
    const currentBillableStudents = Math.max(
      liveDbStudents,
      onboardedStudents + trackedAdditionsCount
    );
    const studentGrowthDelta = Math.max(0, currentBillableStudents - onboardedStudents);
    const growthPercent = onboardedStudents > 0
      ? round2((studentGrowthDelta / onboardedStudents) * 100)
      : (studentGrowthDelta > 0 ? 100 : 0);

    const institutionTypeRaw =
      t.institutionType ||
      regRel?.institutionType ||
      dynMatch?.institutionType ||
      baselineEntry?.institutionType ||
      'NURSERY_TO_JHS';

    const onboardingBill = computeStudentBasedBill(onboardedStudents, institutionTypeRaw, policy.rates);
    const currentBill = computeStudentBasedBill(currentBillableStudents, institutionTypeRaw, policy.rates);
    const growthAdditionalMonthlyGhs = round2(Math.max(0, currentBill.monthlyAmount - onboardingBill.monthlyAmount));
    const growthAdditionalTermGhs = round2(Math.max(0, currentBill.term4MonthsAmount - onboardingBill.term4MonthsAmount));

    const localeOverride = tid > 0 ? tenantLocaleMap[String(tid)] : null;
    const countryInput = dynMatch?.countryCode || dynMatch?.country || regRel?.country || localeOverride?.countryCode || 'GH';
    const countryProfile = resolveCountryNorm(countryInput);
    const localTermConverted = convertGhsToCountryCurrency(currentBill.term4MonthsAmount, countryProfile.code);

    // Sum verified payments for this tenant
    let totalPaidGhs = 0;
    for (const sub of t.subscriptions || []) {
      totalPaidGhs += Number(sub.amountPaid || 0);
    }
    for (const s of verifiedSubs) {
      const matchesTenant =
        (tid > 0 && Number(s.tenantId) === tid) ||
        (t.code && s.tenantCode && String(s.tenantCode).toUpperCase() === String(t.code).toUpperCase()) ||
        (t.name && (s.institutionName || s.tenantName) && String(s.institutionName || s.tenantName).toLowerCase() === String(t.name).toLowerCase());
      if (matchesTenant && (s.paymentVerified || s.status === 'VERIFIED_AND_UNLOCKED')) {
        totalPaidGhs += Number(s.convertedGhsAmount || s.amountDueNow || s.amount || 0);
      }
    }
    totalPaidGhs = round2(totalPaidGhs);

    const planName = latestSub?.planName || dynMatch?.subscriptionPlan || '4-Month Full Term Free Trial (120 Days)';
    const isTrial = String(planName).toLowerCase().includes('trial');
    const outstandingTermDueGhs = isTrial
      ? 0
      : round2(Math.max(0, currentBill.term4MonthsAmount - totalPaidGhs));

    const hmName =
      t.headmasterName ||
      dynMatch?.adminName ||
      regRel?.adminName ||
      (adminUser ? `${adminUser.firstName || ''} ${adminUser.lastName || ''}`.trim() : '') ||
      'Headmaster / Admin';
    const hmEmail =
      t.headmasterEmail ||
      dynMatch?.adminEmail ||
      regRel?.adminEmail ||
      adminUser?.email ||
      '';
    const hmPhone =
      t.headmasterPhone ||
      dynMatch?.adminPhone ||
      dynMatch?.officialPhone ||
      regRel?.adminPhone ||
      '';

    return {
      tenantId: tid,
      tenantCode: t.code || `GBS-${tid}`,
      tenantName: t.name || 'Registered School',
      institutionType: institutionTypeRaw,
      tierKey: currentBill.tierKey,
      tierLabel: currentBill.tierLabel,
      status: String(t.status || dynMatch?.status || 'ACTIVE').toUpperCase(),
      subscriptionPlan: planName,
      isTrial,
      countryCode: countryProfile.code,
      countryName: countryProfile.name,
      countryFlag: countryProfile.flag,
      currencyCode: localTermConverted.currencyCode,
      currencySymbol: localTermConverted.currencySymbol,
      headmasterName: hmName,
      headmasterEmail: hmEmail,
      headmasterPhone: hmPhone,
      onboardedAt: baselineEntry?.onboardedAt || t.createdAt || null,
      lastStudentAddedAt: baselineEntry?.lastStudentAddedAt || uniqueGrowthEvents[0]?.addedAt || null,
      // Student population & growth metrics
      onboardedStudents,
      liveDbStudents,
      trackedAdditionsCount,
      currentBillableStudents,
      studentGrowthDelta,
      growthPercent,
      // Active Student-Based Policy Rates
      ratePerStudentMonthlyGhs: currentBill.ratePerStudentMonthly,
      ratePerStudentTermGhs: currentBill.ratePerStudentTerm,
      // Exact Payable Amounts (Onboarding Baseline vs Live Current)
      onboardingMonthlyAmountGhs: onboardingBill.monthlyAmount,
      onboardingTermAmountGhs: onboardingBill.term4MonthsAmount,
      currentMonthlyAmountGhs: currentBill.monthlyAmount,
      currentTerm4MonthsAmountGhs: currentBill.term4MonthsAmount,
      current3MonthsAmountGhs: currentBill.threeMonthsAmount,
      current6MonthsAmountGhs: currentBill.sixMonthsAmount,
      current9MonthsAmountGhs: currentBill.nineMonthsAmount,
      currentAnnual12MonthsAmountGhs: currentBill.annual12MonthsAmount,
      growthAdditionalMonthlyGhs,
      growthAdditionalTermGhs,
      // Tenant local currency conversion
      formattedTermLocalAmount: localTermConverted.formattedLocalAmount,
      formattedTermGhsAmount: `GH₵ ${currentBill.term4MonthsAmount.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      totalPaidGhs,
      outstandingTermDueGhs,
      recentStudentGrowthEvents: uniqueGrowthEvents.slice(0, 5)
    };
  });

  const summary = rows.reduce(
    (acc, r) => {
      acc.totalTenants += 1;
      if (r.status === 'ACTIVE') acc.activeTenants += 1;
      if (r.isTrial) acc.trialTenants += 1;
      acc.totalOnboardedStudents += r.onboardedStudents;
      acc.totalLiveDbStudents += r.liveDbStudents;
      acc.totalBillableStudents += r.currentBillableStudents;
      acc.totalStudentGrowth += r.studentGrowthDelta;
      acc.totalMonthlyPayableGhs = round2(acc.totalMonthlyPayableGhs + r.currentMonthlyAmountGhs);
      acc.totalTerm4MonthsPayableGhs = round2(acc.totalTerm4MonthsPayableGhs + r.currentTerm4MonthsAmountGhs);
      acc.totalAnnualPayableGhs = round2(acc.totalAnnualPayableGhs + r.currentAnnual12MonthsAmountGhs);
      acc.totalGrowthMonthlyAdditionalGhs = round2(acc.totalGrowthMonthlyAdditionalGhs + r.growthAdditionalMonthlyGhs);
      acc.totalGrowthTermAdditionalGhs = round2(acc.totalGrowthTermAdditionalGhs + r.growthAdditionalTermGhs);
      acc.totalVerifiedPaidGhs = round2(acc.totalVerifiedPaidGhs + r.totalPaidGhs);
      return acc;
    },
    {
      totalTenants: 0,
      activeTenants: 0,
      trialTenants: 0,
      totalOnboardedStudents: 0,
      totalLiveDbStudents: 0,
      totalBillableStudents: 0,
      totalStudentGrowth: 0,
      totalMonthlyPayableGhs: 0,
      totalTerm4MonthsPayableGhs: 0,
      totalAnnualPayableGhs: 0,
      totalGrowthMonthlyAdditionalGhs: 0,
      totalGrowthTermAdditionalGhs: 0,
      totalVerifiedPaidGhs: 0
    }
  );

  return {
    policy,
    summary,
    tenants: rows,
    generatedAt: new Date().toISOString()
  };
}

module.exports = {
  DEFAULT_POLICY_RATES,
  resolveInstitutionTierKey,
  getTierDisplayLabel,
  normalizeRatesObject,
  getRatePerStudentForTier,
  getActiveStudentPricingPolicy,
  updateActiveStudentPricingPolicy,
  computeStudentBasedBill,
  recordTenantOnboardingBaseline,
  recordTenantStudentAddition,
  buildAllTenantsBillingLedger
};
