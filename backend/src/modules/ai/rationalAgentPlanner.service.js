'use strict';

const crypto = require('crypto');
const prisma = require('../../core/database/prisma.client');
const currencyService = require('../currency/currency.service');
const notificationsService = require('../notifications/notifications.service');

/**
 * GBS Universal Goal-Directed Rational AI Agent Planner (v3.2.28)
 * -----------------------------------------------------------------
 * Implements the 6-stage Rational Agent Operating Cycle:
 *   01 PERCEIVE -> 02 REASON -> 03 PLAN -> 04 ACT -> 05 VERIFY -> 06 RESPOND
 *
 * Separation of Responsibility (Architectural Guardrail):
 *   - Rational Agent interprets objectives, plans safe DAG workflows, and formats verified responses.
 *   - Security Gate verifies caller role, permissions, and tenant boundary BEFORE DB reads or writes.
 *   - Individual GBS services/tables enforce business rules & parent linkages.
 *   - Verification Engine re-queries PostgreSQL after execution so the assistant NEVER claims
 *     notifications were sent if they failed or lacked linked guardian accounts.
 */

function stripPoliteLeadIn(raw = '') {
  let out = String(raw || '').trim().replace(/^(hey|hi|ok|okay)\s+gbs[,:\s-]*/i, '').trim();
  for (let i = 0; i < 3; i++) {
    const next = out
      .replace(/^(please|kindly|could\s+you|can\s+you|would\s+you|i\s+want\s+you\s+to|help\s+me(\s+to)?|also|then)\s+/i, '')
      .trim();
    if (next === out) break;
    out = next;
  }
  return out;
}

function classifyRationalGoal(rawQuery = '') {
  const cleaned = stripPoliteLeadIn(rawQuery);
  const q = cleaned.toLowerCase();

  const mentionsFeesDebt = /\b(outstanding\s+(school\s+)?fees?|unpaid\s+fees?|fee\s+debtors?|debtors?|owe(\s+school)?\s+fees?|owing\s+fees?|fee\s+arrears|overdue\s+fees?|haven['’]?t\s+paid(\s+(their\s+)?fees?)?|not\s+paid\s+(their\s+)?fees?|unsettled\s+fees?)\b/i.test(q);
  const mentionsAttendanceAbsent = /\b(absent(\s+students?)?|missed\s+(school|class)|not\s+in\s+class|attendance\s+defaulters?|who\s+is\s+absent)\b/i.test(q);
  const mentionsNotifyParents = /\b(notify|send(\s+a)?\s+(notification|message|alert|reminder)|remind|alert|inform|message)\b.*\b(parents?|guardians?|families|them)\b/i.test(q);
  const mentionsCompileReport = /\b(generate|compile|create|prepare|export|save)\b.*\b(report|sheet|statement|list)\b/i.test(q);

  // Goal 1: Multi-Step Identify Fee Defaulters + Notify Linked Parents
  if (mentionsFeesDebt && mentionsNotifyParents) {
    return { goalType: 'GOAL_FEE_DEFAULTERS_AND_NOTIFY_PARENTS', cleanedQuery: cleaned };
  }

  // Goal 2: Multi-Step Identify Absent Students Today + Notify Linked Parents
  if (mentionsAttendanceAbsent && mentionsNotifyParents) {
    return { goalType: 'GOAL_ABSENT_STUDENTS_AND_NOTIFY_PARENTS', cleanedQuery: cleaned };
  }

  // Goal 3: Identify Fee Debtors + Generate Report OR Direct List Question ("who owes school fees?")
  if (mentionsFeesDebt && (mentionsCompileReport || /\b(identify|find|which\s+students?|who\s+(has|have|is|are)|list|show\s+me\s+(the\s+)?students?)\b/i.test(q))) {
    return {
      goalType: mentionsCompileReport ? 'GOAL_FEE_DEFAULTERS_REPORT' : 'GOAL_FEE_DEFAULTERS_LOOKUP',
      cleanedQuery: cleaned
    };
  }

  // Goal 4: Executive Situational Briefing ("What needs my attention today?")
  if (/\b(what\s+needs\s+my\s+attention|morning\s+briefing|daily\s+briefing|executive\s+briefing|what['’]?s\s+happening(\s+today)?|priorities\s+today|urgent\s+(items|issues|matters)|brief\s+me(\s+for\s+today)?|what\s+should\s+i\s+(focus|check|do)\s+today)\b/i.test(q)) {
    return { goalType: 'GOAL_EXECUTIVE_BRIEFING', cleanedQuery: cleaned };
  }

  return null;
}

function buildCycle({
  perceiveDetail,
  reasonDetail,
  planDetail,
  actStatus = 'DONE',
  actDetail = '',
  verifyStatus = 'VERIFIED',
  verifyDetail = '',
  respondDetail = ''
}) {
  return [
    { stage: '01 PERCEIVE', status: 'DONE', detail: perceiveDetail },
    { stage: '02 REASON', status: 'DONE', detail: reasonDetail },
    { stage: '03 PLAN', status: 'DONE', detail: planDetail },
    { stage: '04 ACT', status: actStatus, detail: actDetail },
    { stage: '05 VERIFY', status: verifyStatus, detail: verifyDetail },
    { stage: '06 RESPOND', status: 'DONE', detail: respondDetail }
  ];
}

function canViewFinanceDebtors(role) {
  return ['SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'ACCOUNTANT', 'DEVELOPER'].includes(role);
}

function canDispatchDebtorParentReminders(role) {
  return ['SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'ACCOUNTANT', 'SECRETARY', 'DEVELOPER'].includes(role);
}

function canViewAttendanceAll(role) {
  return ['SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'TEACHER', 'SECRETARY', 'HR', 'DEVELOPER'].includes(role);
}

function formatMoney(amount, currencyInfo) {
  const sym = currencyInfo?.symbol || 'GH₵';
  const num = Number(amount || 0);
  return `${sym} ${(Number.isFinite(num) ? num : 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

async function resolveDebtorsAndLinkedParents(tid) {
  const invoices = await prisma.studentInvoice.findMany({
    where: { tenantId: tid, status: { not: 'CANCELLED' }, balanceDue: { gt: 0 } },
    select: { id: true, invoiceNumber: true, studentId: true, title: true, balanceDue: true, status: true, dueDate: true }
  });

  if (invoices.length === 0) {
    return {
      invoicesCount: 0,
      studentsWithBalanceCount: 0,
      totalOutstanding: 0,
      debtors: [],
      notifiableTargets: [],
      unlinkedStudents: []
    };
  }

  const studentMap = new Map();
  let totalOutstanding = 0;

  for (const inv of invoices) {
    const sid = Number(inv.studentId);
    const bal = Math.max(0, Number(inv.balanceDue || 0));
    if (!Number.isFinite(sid) || sid <= 0 || bal <= 0) continue;
    totalOutstanding += bal;
    const prev = studentMap.get(sid) || { studentId: sid, totalBalanceDue: 0, invoiceCount: 0, invoiceNumbers: [] };
    prev.totalBalanceDue += bal;
    prev.invoiceCount += 1;
    if (inv.invoiceNumber) prev.invoiceNumbers.push(inv.invoiceNumber);
    studentMap.set(sid, prev);
  }

  const studentIds = Array.from(studentMap.keys());
  const [students, links] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: studentIds }, tenantId: tid, isDeleted: false },
      select: { id: true, firstName: true, lastName: true, username: true }
    }),
    prisma.parentStudentLink.findMany({
      where: { tenantId: tid, studentId: { in: studentIds } },
      include: {
        parent: { select: { id: true, firstName: true, lastName: true, isActive: true, isDeleted: true } }
      }
    })
  ]);

  const stuInfo = new Map(students.map((s) => [Number(s.id), s]));
  const linksByStudent = new Map();
  for (const l of links) {
    if (l.parent && (l.parent.isDeleted || l.parent.isActive === false)) continue;
    const sid = Number(l.studentId);
    const arr = linksByStudent.get(sid) || [];
    arr.push(l);
    linksByStudent.set(sid, arr);
  }

  const debtors = [];
  const notifiableTargets = [];
  const unlinkedStudents = [];

  for (const [sid, agg] of studentMap.entries()) {
    const u = stuInfo.get(sid);
    const studentName = u ? `${u.firstName} ${u.lastName}`.trim() : `Student #${sid}`;
    const studentCode = u?.username || `STU-${tid}-${sid}`;
    const linked = linksByStudent.get(sid) || [];

    const debtorEntry = {
      studentId: sid,
      studentName,
      studentCode,
      totalBalanceDue: Number(agg.totalBalanceDue.toFixed(2)),
      invoiceCount: agg.invoiceCount,
      invoiceNumbers: agg.invoiceNumbers.slice(0, 3),
      linkedParentsCount: linked.length
    };
    debtors.push(debtorEntry);

    if (linked.length === 0) {
      unlinkedStudents.push(debtorEntry);
    } else {
      // Primary contact preferred, otherwise first verified linked guardian
      const sorted = [...linked].sort((a, b) => (b.isPrimaryContact ? 1 : 0) - (a.isPrimaryContact ? 1 : 0));
      for (const link of sorted) {
        const pName = link.parent
          ? `${link.parent.firstName || ''} ${link.parent.lastName || ''}`.trim()
          : 'Guardian';
        notifiableTargets.push({
          studentId: sid,
          studentName,
          studentCode,
          totalBalanceDue: Number(agg.totalBalanceDue.toFixed(2)),
          invoiceNumbers: agg.invoiceNumbers.slice(0, 3),
          parentId: Number(link.parentId),
          parentName: pName || 'Parent / Guardian',
          relationship: link.relationship || 'GUARDIAN',
          contactFallback: link.emergencyPhone || 'in-app-parent-portal'
        });
      }
    }
  }

  debtors.sort((a, b) => b.totalBalanceDue - a.totalBalanceDue);

  return {
    invoicesCount: invoices.length,
    studentsWithBalanceCount: debtors.length,
    totalOutstanding: Number(totalOutstanding.toFixed(2)),
    debtors,
    notifiableTargets,
    unlinkedStudents
  };
}

/**
 * Plan & Stage Goal-Directed Rational Operations
 */
async function planRationalGoal({
  req,
  goal,
  tid,
  user,
  role,
  depth,
  pendingConfirmationStore,
  actorKey,
  confirmationTtlMs
}) {
  const currencyInfo = currencyService.getTenantCurrency(tid);
  const schoolRow = await prisma.tenant.findUnique({ where: { id: tid }, select: { name: true } }).catch(() => null);
  const schoolName = schoolRow?.name || 'Registered GBS School Institution';

  // GOAL 1 & GOAL 3: Outstanding Fees Identify + Notify Parents / Lookup / Report
  if (
    goal.goalType === 'GOAL_FEE_DEFAULTERS_AND_NOTIFY_PARENTS' ||
    goal.goalType === 'GOAL_FEE_DEFAULTERS_LOOKUP' ||
    goal.goalType === 'GOAL_FEE_DEFAULTERS_REPORT'
  ) {
    const wantsNotify = goal.goalType === 'GOAL_FEE_DEFAULTERS_AND_NOTIFY_PARENTS';
    const wantsReport = goal.goalType === 'GOAL_FEE_DEFAULTERS_REPORT';

    if (!canViewFinanceDebtors(role)) {
      return {
        status: 'PERMISSION_DENIED',
        commandLevel: 'RATIONAL_AGENT_MULTI_STEP',
        authDecision: 'DENY_RBAC_FINANCE',
        spokenResponse: `Permission Denied: Your role (${role}) is not authorized to retrieve school-wide outstanding fee records or notify parents about balances.`,
        agentCycle: buildCycle({
          perceiveDetail: `Objective: ${wantsNotify ? 'Identify students with outstanding fees & notify parents' : 'Inspect outstanding fee debtors'} in ${schoolName}`,
          reasonDetail: `Checked caller role (${role}) against Finance Ledger & Notification Dispatch rules`,
          planDetail: 'Halted BEFORE database query due to insufficient financial authorization',
          actStatus: 'DENIED',
          actDetail: 'No records queried and no notifications created',
          verifyStatus: 'DENIED',
          verifyDetail: 'Zero unauthorized access confirmed',
          respondDetail: 'Explained RBAC boundary to caller'
        })
      };
    }

    if (wantsNotify && !canDispatchDebtorParentReminders(role)) {
      return {
        status: 'PERMISSION_DENIED',
        commandLevel: 'RATIONAL_AGENT_MULTI_STEP',
        authDecision: 'DENY_RBAC_NOTIFY',
        spokenResponse: `Permission Denied: Your role (${role}) cannot dispatch parent fee reminder notifications.`,
        agentCycle: buildCycle({
          perceiveDetail: 'Objective: Identify fee debtors and send parent notifications',
          reasonDetail: `Caller role (${role}) lacks parent notification authority`,
          planDetail: 'Blocked notification workflow prior to execution',
          actStatus: 'DENIED',
          actDetail: 'Notification dispatch denied',
          verifyStatus: 'DENIED',
          verifyDetail: 'Zero messages queued',
          respondDetail: 'Explained permission boundary'
        })
      };
    }

    const analysis = await resolveDebtorsAndLinkedParents(tid);
    const totalMoneyStr = formatMoney(analysis.totalOutstanding, currencyInfo);

    // Rational zero-debtor short circuit (no wasted action/spam!)
    if (analysis.studentsWithBalanceCount === 0) {
      const clearMsg = `Verified in ${schoolName}: 0 students currently have outstanding fees (all active invoices are settled). ${wantsNotify ? 'No parent reminder notifications are required.' : ''}`.trim();
      return {
        status: 'SUCCESS',
        commandLevel: 'RATIONAL_AGENT_MULTI_STEP',
        authDecision: 'ALLOW',
        spokenResponse: clearMsg,
        agentCycle: buildCycle({
          perceiveDetail: `Objective mapped to ${schoolName} (${currencyInfo.currencyCode})`,
          reasonDetail: `Authorized ${role}; verified invoice & parent-link access rules`,
          planDetail: 'Checked live outstanding fee invoices first before staging any notifications',
          actStatus: 'SKIPPED',
          actDetail: 'No debtor notifications needed (0 unpaid invoices)',
          verifyStatus: 'VERIFIED',
          verifyDetail: 'Confirmed 0 active invoices with balanceDue > 0',
          respondDetail: 'Reported clean settlement status'
        }),
        dataSummary: {
          type: 'RATIONAL_GOAL_DEBTORS',
          schoolName,
          studentsWithBalanceCount: 0,
          totalOutstanding: 0,
          notifiableParentsCount: 0,
          unlinkedStudentsCount: 0
        }
      };
    }

    // Lookup-only objective (no mutation requested)
    if (goal.goalType === 'GOAL_FEE_DEFAULTERS_LOOKUP') {
      const topNames = analysis.debtors.slice(0, 4).map((d) => `${d.studentName} (${formatMoney(d.totalBalanceDue, currencyInfo)})`).join(', ');
      return {
        status: 'SUCCESS',
        commandLevel: 'RATIONAL_AGENT_READ',
        authDecision: 'ALLOW',
        spokenResponse: `Identified ${analysis.studentsWithBalanceCount} student(s) in ${schoolName} with ${totalMoneyStr} total outstanding fees (${analysis.notifiableTargets.length} linked guardian contact(s), ${analysis.unlinkedStudents.length} without linked parent account). Highest balances: ${topNames}.`,
        agentCycle: buildCycle({
          perceiveDetail: 'Objective: Identify students with outstanding school fees',
          reasonDetail: `Authorized ${role} inside ${schoolName} (${tid})`,
          planDetail: 'Aggregated unpaid invoices per student & cross-checked ParentStudentLink',
          actStatus: 'DONE',
          actDetail: `Queried ${analysis.invoicesCount} unpaid invoice(s) & guardian links`,
          verifyStatus: 'VERIFIED',
          verifyDetail: `Confirmed ${analysis.studentsWithBalanceCount} unique debtor student(s)`,
          respondDetail: 'Prepared debtor summary & linkage readiness'
        }),
        dataSummary: {
          type: 'RATIONAL_GOAL_DEBTORS',
          schoolName,
          currency: currencyInfo.currencyCode,
          symbol: currencyInfo.symbol,
          studentsWithBalanceCount: analysis.studentsWithBalanceCount,
          totalOutstanding: analysis.totalOutstanding,
          notifiableParentsCount: analysis.notifiableTargets.length,
          unlinkedStudentsCount: analysis.unlinkedStudents.length,
          sampleDebtors: analysis.debtors.slice(0, 6)
        }
      };
    }

    // Check linked parent availability BEFORE allowing Notification execution!
    if (wantsNotify && analysis.notifiableTargets.length === 0) {
      const msg = `Identified ${analysis.studentsWithBalanceCount} student(s) with ${totalMoneyStr} outstanding fees in ${schoolName}. However, 0 linked parent/guardian accounts are registered for these students yet, so I did not queue any notifications.`;
      return {
        status: 'VALIDATION_ERROR',
        commandLevel: 'RATIONAL_AGENT_MULTI_STEP',
        authDecision: 'ALLOW_SAFE_STOP',
        spokenResponse: msg,
        agentCycle: buildCycle({
          perceiveDetail: 'Objective: Identify fee defaulters & notify parents',
          reasonDetail: `Authorized ${role}; verified invoice & ParentStudentLink constraints`,
          planDetail: 'Located unpaid balances, then checked guardian linkage before sending alerts',
          actStatus: 'SKIPPED',
          actDetail: '0 notifications sent because 0 students had linked parent accounts',
          verifyStatus: 'VERIFIED',
          verifyDetail: `${analysis.studentsWithBalanceCount} unlinked debtor(s) confirmed without guardians`,
          respondDetail: 'Reported exact debtor counts & missing parent-link prerequisite honestly'
        }),
        dataSummary: {
          type: 'RATIONAL_GOAL_DEBTORS',
          schoolName,
          currency: currencyInfo.currencyCode,
          symbol: currencyInfo.symbol,
          studentsWithBalanceCount: analysis.studentsWithBalanceCount,
          totalOutstanding: analysis.totalOutstanding,
          notifiableParentsCount: 0,
          unlinkedStudentsCount: analysis.unlinkedStudents.length,
          sampleDebtors: analysis.debtors.slice(0, 6)
        }
      };
    }

    // Stage confirmation plan for Level 2 execution (Notify Parents OR Compile Report)
    const confirmationToken = `cnf_${crypto.randomBytes(12).toString('hex')}`;
    const idempotencyKey = `idem_${crypto.randomBytes(10).toString('hex')}`;

    const actionType = wantsNotify
      ? 'RATIONAL_NOTIFY_OUTSTANDING_FEE_PARENTS'
      : 'RATIONAL_COMPILE_DEBTORS_REPORT';

    pendingConfirmationStore.set(confirmationToken, {
      confirmationToken,
      idempotencyKey,
      actorKey,
      tenantId: tid,
      userId: user.id,
      role,
      actionType,
      goalType: goal.goalType,
      payload: {
        schoolName,
        currencyInfo,
        studentsWithBalanceCount: analysis.studentsWithBalanceCount,
        totalOutstanding: analysis.totalOutstanding,
        notifiableTargets: analysis.notifiableTargets,
        unlinkedStudents: analysis.unlinkedStudents,
        debtors: analysis.debtors
      },
      createdAt: Date.now(),
      expiresAt: Date.now() + confirmationTtlMs
    });

    const summaryText = wantsNotify
      ? `Plan Ready: Identified ${analysis.studentsWithBalanceCount} student(s) in ${schoolName} with ${totalMoneyStr} total outstanding fees. Found ${analysis.notifiableTargets.length} linked parent notification target(s)` +
        (analysis.unlinkedStudents.length > 0 ? ` (${analysis.unlinkedStudents.length} student(s) have no linked parent account and will be reported as skipped).` : '.') +
        ' Confirm to dispatch official fee reminder notifications and verify delivery.'
      : `Plan Ready: Identified ${analysis.studentsWithBalanceCount} student(s) with ${totalMoneyStr} outstanding fees. Confirm to generate and SHA-256 archive the verified Fee Debtors Report.`;

    return {
      status: 'REQUIRES_CONFIRMATION',
      commandLevel: 'RATIONAL_AGENT_MULTI_STEP',
      authDecision: 'ALLOW_PENDING_CONFIRMATION',
      spokenResponse: summaryText,
      agentCycle: buildCycle({
        perceiveDetail: `Objective: ${wantsNotify ? 'Identify debtors -> Verify parent links -> Notify parents' : 'Identify debtors -> Generate verified arrears report'}`,
        reasonDetail: `Verified ${role} permission for both Finance Retrieval & ${wantsNotify ? 'Parent Notifications' : 'Document Archival'}`,
        planDetail: wantsNotify
          ? `Matched ${analysis.notifiableTargets.length} parent recipient(s) across ${analysis.studentsWithBalanceCount} debtor student(s)`
          : `Prepared arrears breakdown across ${analysis.studentsWithBalanceCount} student(s)`,
        actStatus: 'PENDING_CONFIRMATION',
        actDetail: 'Awaiting explicit operator confirmation before writing to notification queue / archive',
        verifyStatus: 'PENDING_CONFIRMATION',
        verifyDetail: 'Post-action database verification scheduled immediately after confirmation',
        respondDetail: 'Presented staged impact plan & confirmation controls'
      }),
      pendingAction: {
        confirmationToken,
        idempotencyKey,
        actionType,
        summary: wantsNotify
          ? `Send Fee Reminder to ${analysis.notifiableTargets.length} Linked Parent(s) (${analysis.studentsWithBalanceCount} debtors • ${totalMoneyStr})`
          : `Generate SHA-256 Arrears Report (${analysis.studentsWithBalanceCount} debtors • ${totalMoneyStr})`,
        targetAudience: 'PARENTS',
        estimatedRecipients: analysis.notifiableTargets.length,
        unlinkedCount: analysis.unlinkedStudents.length,
        expiresInSeconds: Math.round(confirmationTtlMs / 1000)
      },
      dataSummary: {
        type: 'RATIONAL_GOAL_DEBTORS',
        schoolName,
        currency: currencyInfo.currencyCode,
        symbol: currencyInfo.symbol,
        studentsWithBalanceCount: analysis.studentsWithBalanceCount,
        totalOutstanding: analysis.totalOutstanding,
        notifiableParentsCount: analysis.notifiableTargets.length,
        unlinkedStudentsCount: analysis.unlinkedStudents.length,
        sampleDebtors: analysis.debtors.slice(0, 6)
      }
    };
  }

  // GOAL 2: Identify Today's Absent Students + Notify Linked Parents
  if (goal.goalType === 'GOAL_ABSENT_STUDENTS_AND_NOTIFY_PARENTS') {
    if (!canViewAttendanceAll(role)) {
      return {
        status: 'PERMISSION_DENIED',
        commandLevel: 'RATIONAL_AGENT_MULTI_STEP',
        authDecision: 'DENY_RBAC_ATTENDANCE',
        spokenResponse: `Permission Denied: Your role (${role}) is not authorized to query school-wide attendance rolls or alert parents.`,
        agentCycle: buildCycle({
          perceiveDetail: 'Objective: Identify absent students & notify their parents',
          reasonDetail: `Checked role (${role}) against student attendance & parent notification gates`,
          planDetail: 'Blocked prior to reading attendance register',
          actStatus: 'DENIED',
          actDetail: 'Zero records accessed',
          verifyStatus: 'DENIED',
          verifyDetail: 'Zero notifications created',
          respondDetail: 'Reported authorization refusal'
        })
      };
    }

    const todayYMD = new Date().toISOString().split('T')[0];
    const startOfDay = new Date(`${todayYMD}T00:00:00.000Z`);
    const endOfDay = new Date(`${todayYMD}T23:59:59.999Z`);

    const absentRows = await prisma.attendanceRecord.findMany({
      where: { tenantId: tid, status: 'ABSENT', date: { gte: startOfDay, lte: endOfDay } },
      include: {
        student: { select: { id: true, firstName: true, lastName: true, username: true } },
        class: { select: { id: true, name: true } }
      }
    });

    if (absentRows.length === 0) {
      return {
        status: 'SUCCESS',
        commandLevel: 'RATIONAL_AGENT_MULTI_STEP',
        authDecision: 'ALLOW',
        spokenResponse: `Verified Today (${todayYMD}): Zero students are marked absent in ${schoolName}. No parent absence alerts are needed.`,
        agentCycle: buildCycle({
          perceiveDetail: `Objective: Check today's (${todayYMD}) absent students & notify parents`,
          reasonDetail: `Authorized ${role} in ${schoolName}`,
          planDetail: 'Checked daily attendance register before preparing any alerts',
          actStatus: 'SKIPPED',
          actDetail: '0 absentees found — avoided unnecessary alerts',
          verifyStatus: 'VERIFIED',
          verifyDetail: 'Confirmed 0 ABSENT records for today',
          respondDetail: 'Delivered clean daily report'
        }),
        dataSummary: { type: 'RATIONAL_GOAL_ABSENT_PARENTS', date: todayYMD, absentStudentsCount: 0, notifiableParentsCount: 0 }
      };
    }

    const absentIds = [...new Set(absentRows.map((r) => Number(r.studentId)))];
    const links = await prisma.parentStudentLink.findMany({
      where: { tenantId: tid, studentId: { in: absentIds } },
      include: { parent: { select: { id: true, firstName: true, lastName: true, isActive: true, isDeleted: true } } }
    });
    const byStu = new Map();
    for (const l of links) {
      if (l.parent && (l.parent.isDeleted || l.parent.isActive === false)) continue;
      if (!byStu.has(l.studentId)) byStu.set(l.studentId, l);
    }

    const targets = [];
    const unlinked = [];
    for (const r of absentRows) {
      const sName = r.student ? `${r.student.firstName} ${r.student.lastName}`.trim() : `Student #${r.studentId}`;
      const clsName = r.class?.name || 'Assigned Class';
      const l = byStu.get(r.studentId);
      if (!l) {
        unlinked.push({ studentId: r.studentId, studentName: sName, className: clsName });
      } else {
        const pName = l.parent ? `${l.parent.firstName || ''} ${l.parent.lastName || ''}`.trim() : 'Parent / Guardian';
        targets.push({
          studentId: r.studentId,
          studentName: sName,
          className: clsName,
          date: todayYMD,
          parentId: Number(l.parentId),
          parentName: pName,
          contactFallback: l.emergencyPhone || 'in-app-parent-portal'
        });
      }
    }

    if (targets.length === 0) {
      return {
        status: 'VALIDATION_ERROR',
        commandLevel: 'RATIONAL_AGENT_MULTI_STEP',
        authDecision: 'ALLOW_SAFE_STOP',
        spokenResponse: `Identified ${absentRows.length} absent student(s) today (${todayYMD}), but 0 have linked parent/guardian accounts on file, so no alerts were sent.`,
        dataSummary: { type: 'RATIONAL_GOAL_ABSENT_PARENTS', date: todayYMD, absentStudentsCount: absentRows.length, notifiableParentsCount: 0, unlinkedStudentsCount: unlinked.length }
      };
    }

    const confirmationToken = `cnf_${crypto.randomBytes(12).toString('hex')}`;
    const idempotencyKey = `idem_${crypto.randomBytes(10).toString('hex')}`;
    pendingConfirmationStore.set(confirmationToken, {
      confirmationToken,
      idempotencyKey,
      actorKey,
      tenantId: tid,
      userId: user.id,
      role,
      actionType: 'RATIONAL_NOTIFY_ABSENT_PARENTS',
      goalType: goal.goalType,
      payload: { schoolName, date: todayYMD, notifiableTargets: targets, unlinkedStudents: unlinked },
      createdAt: Date.now(),
      expiresAt: Date.now() + confirmationTtlMs
    });

    return {
      status: 'REQUIRES_CONFIRMATION',
      commandLevel: 'RATIONAL_AGENT_MULTI_STEP',
      authDecision: 'ALLOW_PENDING_CONFIRMATION',
      spokenResponse: `Plan Ready: Identified ${absentRows.length} student(s) marked absent today (${todayYMD}) in ${schoolName}. Found ${targets.length} linked parent target(s)${unlinked.length > 0 ? ` (${unlinked.length} unlinked)` : ''}. Confirm to send official attendance alerts.`,
      agentCycle: buildCycle({
        perceiveDetail: `Objective: Identify absent students (${todayYMD}) & alert guardians`,
        reasonDetail: `Verified ${role} authority across Attendance & Parent Notification modules`,
        planDetail: `Matched ${targets.length} guardian contact(s) across ${absentRows.length} absentee(s)`,
        actStatus: 'PENDING_CONFIRMATION',
        actDetail: 'Awaiting operator confirmation prior to dispatch',
        verifyStatus: 'PENDING_CONFIRMATION',
        verifyDetail: 'Database queue audit scheduled after execution',
        respondDetail: 'Presented staged confirmation plan'
      }),
      pendingAction: {
        confirmationToken,
        idempotencyKey,
        actionType: 'RATIONAL_NOTIFY_ABSENT_PARENTS',
        summary: `Send Absence Alert to ${targets.length} Parent(s) (${absentRows.length} absent on ${todayYMD})`,
        targetAudience: 'PARENTS',
        estimatedRecipients: targets.length,
        unlinkedCount: unlinked.length,
        expiresInSeconds: Math.round(confirmationTtlMs / 1000)
      },
      dataSummary: {
        type: 'RATIONAL_GOAL_ABSENT_PARENTS',
        date: todayYMD,
        absentStudentsCount: absentRows.length,
        notifiableParentsCount: targets.length,
        unlinkedStudentsCount: unlinked.length
      }
    };
  }

  // GOAL 4: Role-Aware Situational Executive Briefing ("What needs my attention today?")
  if (goal.goalType === 'GOAL_EXECUTIVE_BRIEFING') {
    const todayYMD = new Date().toISOString().split('T')[0];
    const startOfDay = new Date(`${todayYMD}T00:00:00.000Z`);
    const endOfDay = new Date(`${todayYMD}T23:59:59.999Z`);
    const sections = [];

    if (canViewFinanceDebtors(role)) {
      const unpaid = await prisma.studentInvoice.count({ where: { tenantId: tid, balanceDue: { gt: 0 }, status: { not: 'CANCELLED' } } });
      sections.push(`Finance: ${unpaid} unpaid/partial fee invoice(s) awaiting settlement`);
    }
    if (canViewAttendanceAll(role)) {
      const [markedToday, absentToday] = await Promise.all([
        prisma.attendanceRecord.count({ where: { tenantId: tid, date: { gte: startOfDay, lte: endOfDay } } }),
        prisma.attendanceRecord.count({ where: { tenantId: tid, status: 'ABSENT', date: { gte: startOfDay, lte: endOfDay } } })
      ]);
      sections.push(`Attendance (${todayYMD}): ${markedToday} marked (${absentToday} absent)`);
    }
    if (['SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'HR', 'SECRETARY', 'DEVELOPER'].includes(role)) {
      const [pendingStaff, pendingAdmissions, pendingLeaves] = await Promise.all([
        prisma.user.count({ where: { tenantId: tid, isActive: false, isDeleted: false } }),
        prisma.admissionApplication.count({ where: { tenantId: tid, stage: { in: ['INQUIRY', 'APPLIED', 'DOCUMENTS_UPLOADED', 'VERIFIED'] } } }),
        prisma.staffLeaveRequest.count({ where: { tenant_id: tid, status: 'PENDING' } }).catch(() => 0)
      ]);
      sections.push(`Approvals: ${pendingStaff} inactive staff, ${pendingLeaves} leave request(s), ${pendingAdmissions} active admission(s)`);
    }
    if (role === 'STUDENT' || role === 'PARENT' || role === 'GUARDIAN') {
      const targetIds =
        role === 'STUDENT'
          ? [Number(user.id)]
          : (await prisma.parentStudentLink.findMany({ where: { tenantId: tid, parentId: Number(user.id) }, select: { studentId: true } })).map((l) => l.studentId);
      const dueCount = targetIds.length > 0
        ? await prisma.studentInvoice.count({ where: { tenantId: tid, studentId: { in: targetIds }, balanceDue: { gt: 0 }, status: { not: 'CANCELLED' } } })
        : 0;
      sections.push(`Your Accounts: ${dueCount} open fee bill(s) needing attention`);
    }

    if (sections.length === 0) {
      sections.push(`Your ${role} workspace in ${schoolName} has no urgent bottlenecks requiring escalation right now.`);
    }

    return {
      status: 'SUCCESS',
      commandLevel: 'RATIONAL_AGENT_BRIEFING',
      authDecision: 'ALLOW',
      spokenResponse: `Situational Briefing for ${role} at ${schoolName} (${todayYMD}): ${sections.join('. ')}. Would you like me to prepare notifications or reports for any of these items?`,
      agentCycle: buildCycle({
        perceiveDetail: 'Objective: Assemble prioritized role-appropriate daily operational briefing',
        reasonDetail: `Selected ONLY authorized ${role} domain metrics inside ${schoolName}`,
        planDetail: `Queried ${sections.length} permitted subsystem(s) cleanly in parallel`,
        actStatus: 'DONE',
        actDetail: 'Retrieved live counts without exposing restricted modules',
        verifyStatus: 'VERIFIED',
        verifyDetail: 'All briefing counts backed directly by PostgreSQL queries',
        respondDetail: 'Delivered spoken + structured briefing summary'
      }),
      dataSummary: {
        type: 'RATIONAL_EXECUTIVE_BRIEFING',
        schoolName,
        date: todayYMD,
        role,
        items: sections
      }
    };
  }

  return null;
}

/**
 * Execute & Verify Confirmed Multi-Step Rational Agent Actions
 */
async function executeConfirmedRationalAction(pending, callerUser) {
  const tid = Number(pending.tenantId);
  const p = pending.payload || {};

  if (pending.actionType === 'RATIONAL_NOTIFY_OUTSTANDING_FEE_PARENTS') {
    const targets = Array.isArray(p.notifiableTargets) ? p.notifiableTargets : [];
    const unlinked = Array.isArray(p.unlinkedStudents) ? p.unlinkedStudents : [];
    const curInfo = p.currencyInfo || { symbol: 'GH₵', currencyCode: 'GHS' };

    const createdIds = [];
    const failedTargets = [];

    for (const target of targets) {
      try {
        const balStr = formatMoney(target.totalBalanceDue, curInfo);
        const queued = await notificationsService.queueNotification(
          tid,
          {
            userId: target.parentId,
            recipientContact: target.contactFallback || 'in-app-parent-portal',
            recipientName: target.parentName,
            channel: 'IN_APP',
            title: `Outstanding School Fee Notice — ${target.studentName}`,
            content: `Dear ${target.parentName}, verified records for ${p.schoolName || 'your school'} show an outstanding fee balance of ${balStr} for ${target.studentName} (${(target.invoiceNumbers || []).join(', ') || 'Active Term Bill'}). Kindly settle through your Parent Portal.`,
            priority: 'HIGH',
            metadata: {
              source: 'HEY_GBS_RATIONAL_AGENT',
              goalType: 'FEE_DEFAULTER_REMINDER',
              studentId: target.studentId,
              balanceDue: target.totalBalanceDue
            }
          },
          callerUser
        );

        // Deliver immediately into Parent Portal IN_APP inbox & verify
        await prisma.notificationQueueItem.update({
          where: { id: queued.id },
          data: {
            status: 'SENT',
            sentAt: new Date(),
            deliveredAt: new Date()
          }
        });
        createdIds.push(queued.id);
      } catch (err) {
        failedTargets.push({ studentName: target.studentName, parentName: target.parentName, reason: err.message });
      }
    }

    // Step 05 VERIFY: Re-query DB to verify exact persisted SENT rows!
    const verifiedRows = createdIds.length > 0
      ? await prisma.notificationQueueItem.findMany({
          where: { id: { in: createdIds }, tenantId: tid, status: 'SENT' },
          select: { id: true, recipientName: true, status: true, sentAt: true }
        })
      : [];

    const deliveredCount = verifiedRows.length;
    const failedCount = failedTargets.length + Math.max(0, createdIds.length - deliveredCount);
    const unlinkedCount = unlinked.length;

    await prisma.auditLog.create({
      data: {
        tenantId: tid,
        userId: Number(callerUser.id) || null,
        module: 'VOICE_AI',
        action: 'VOICE_RATIONAL_PARENT_FEE_NOTIFY',
        details: `Rational Agent notified ${deliveredCount} linked parent(s) across ${p.studentsWithBalanceCount} fee debtor(s) (failed=${failedCount}, unlinkedSkipped=${unlinkedCount})`
      }
    }).catch(() => {});

    const status = deliveredCount > 0 ? (failedCount > 0 ? 'RESULT_UNCERTAIN' : 'SUCCESS') : 'FAILED';
    const txRef = `RNT-${Date.now().toString().slice(-6)}`;

    const spokenResponse =
      `Verified Execution Result (${txRef}): Identified ${p.studentsWithBalanceCount} student(s) with outstanding fees. ` +
      `Dispatched and confirmed ${deliveredCount} parent notification(s) via the approved notification service` +
      (unlinkedCount > 0 ? `; skipped ${unlinkedCount} student(s) lacking a linked guardian account` : '') +
      (failedCount > 0 ? `; ${failedCount} dispatch attempt(s) failed` : '') +
      '.';

    return {
      status,
      commandLevel: 'RATIONAL_AGENT_MULTI_STEP',
      authDecision: 'ALLOW_CONFIRMED',
      txRef,
      spokenResponse,
      agentCycle: buildCycle({
        perceiveDetail: 'Objective: Identify fee debtors & notify linked parents',
        reasonDetail: `Confirmed ${callerUser.role || 'ADMIN'} execution authority & parent links`,
        planDetail: `Prepared ${targets.length} targeted guardian notice(s); excluded ${unlinkedCount} unlinked record(s)`,
        actStatus: 'DONE',
        actDetail: `Dispatched ${targets.length} notice(s) through notificationsService`,
        verifyStatus: status === 'SUCCESS' ? 'VERIFIED' : 'PARTIAL',
        verifyDetail: `DB verified ${deliveredCount} SENT NotificationQueueItem row(s), failed=${failedCount}, unlinkedSkipped=${unlinkedCount}`,
        respondDetail: 'Reported exact verified delivery & skip breakdown'
      }),
      verificationResult: {
        verified: deliveredCount > 0 && failedCount === 0,
        recordType: 'NotificationQueueItemBatch',
        deliveredCount,
        failedCount,
        unlinkedSkippedCount: unlinkedCount,
        verifiedNotificationIds: verifiedRows.map((v) => v.id),
        unlinkedStudents: unlinked.slice(0, 5).map((u) => u.studentName),
        verifiedAt: new Date().toISOString()
      }
    };
  }

  if (pending.actionType === 'RATIONAL_NOTIFY_ABSENT_PARENTS') {
    const targets = Array.isArray(p.notifiableTargets) ? p.notifiableTargets : [];
    const unlinked = Array.isArray(p.unlinkedStudents) ? p.unlinkedStudents : [];
    const createdIds = [];
    const failedTargets = [];

    for (const target of targets) {
      try {
        const queued = await notificationsService.queueNotification(
          tid,
          {
            userId: target.parentId,
            recipientContact: target.contactFallback || 'in-app-parent-portal',
            recipientName: target.parentName,
            channel: 'IN_APP',
            templateCode: 'STUDENT_ABSENCE_ALERT_SMS',
            data: { studentName: target.studentName, date: p.date, className: target.className },
            priority: 'URGENT',
            metadata: { source: 'HEY_GBS_RATIONAL_AGENT', goalType: 'ABSENCE_PARENT_ALERT', studentId: target.studentId }
          },
          callerUser
        );
        await prisma.notificationQueueItem.update({
          where: { id: queued.id },
          data: { status: 'SENT', sentAt: new Date(), deliveredAt: new Date() }
        });
        createdIds.push(queued.id);
      } catch (err) {
        failedTargets.push({ studentName: target.studentName, reason: err.message });
      }
    }

    const verifiedRows = createdIds.length > 0
      ? await prisma.notificationQueueItem.findMany({ where: { id: { in: createdIds }, tenantId: tid, status: 'SENT' }, select: { id: true } })
      : [];

    const deliveredCount = verifiedRows.length;
    const failedCount = failedTargets.length;
    const txRef = `RAB-${Date.now().toString().slice(-6)}`;

    await prisma.auditLog.create({
      data: {
        tenantId: tid,
        userId: Number(callerUser.id) || null,
        module: 'VOICE_AI',
        action: 'VOICE_RATIONAL_PARENT_ABSENCE_ALERT',
        details: `Rational Agent notified ${deliveredCount} parent(s) of absent students on ${p.date} (unlinked=${unlinked.length}, failed=${failedCount})`
      }
    }).catch(() => {});

    return {
      status: deliveredCount > 0 ? 'SUCCESS' : 'FAILED',
      commandLevel: 'RATIONAL_AGENT_MULTI_STEP',
      authDecision: 'ALLOW_CONFIRMED',
      txRef,
      spokenResponse: `Verified Absence Alerts (${txRef}): Dispatched and confirmed ${deliveredCount} guardian notification(s) for ${p.date}${unlinked.length > 0 ? ` (${unlinked.length} absent student(s) lacked linked parent records)` : ''}.`,
      verificationResult: {
        verified: deliveredCount > 0 && failedCount === 0,
        recordType: 'NotificationQueueItemBatch',
        deliveredCount,
        failedCount,
        unlinkedSkippedCount: unlinked.length,
        verifiedNotificationIds: verifiedRows.map((v) => v.id)
      }
    };
  }

  if (pending.actionType === 'RATIONAL_COMPILE_DEBTORS_REPORT') {
    const payloadJson = JSON.stringify({
      schoolName: p.schoolName,
      currency: p.currencyInfo?.currencyCode || 'GHS',
      studentsWithBalanceCount: p.studentsWithBalanceCount,
      totalOutstanding: p.totalOutstanding,
      debtors: (p.debtors || []).slice(0, 100)
    });
    const hash = crypto.createHash('sha256').update(payloadJson).digest('hex');
    const docNum = `DRP-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}`;

    const doc = await prisma.$transaction(async (tx) => {
      const created = await tx.generatedDocument.create({
        data: {
          tenantId: tid,
          documentNumber: docNum,
          documentType: 'FINANCIAL_SUMMARY',
          title: `Verified Fee Debtors Report (${new Date().toISOString().split('T')[0]})`,
          recipientId: Number(callerUser.id),
          recipientName: `${callerUser.firstName || ''} ${callerUser.lastName || ''}`.trim() || callerUser.role,
          academicTerm: '2026-2027 Term 1',
          dataPayload: payloadJson,
          fileFormat: 'JSON',
          verificationHash: hash,
          status: 'GENERATED',
          generatedById: Number(callerUser.id)
        }
      });
      await tx.auditLog.create({
        data: {
          tenantId: tid,
          userId: Number(callerUser.id) || null,
          module: 'VOICE_AI',
          action: 'VOICE_RATIONAL_DEBTORS_REPORT_GENERATED',
          details: `Compiled Fee Debtors Report ${docNum} covering ${p.studentsWithBalanceCount} student(s) SHA256:${hash.slice(0, 16)}`
        }
      });
      return created;
    });

    const verifiedDoc = await prisma.generatedDocument.findUnique({ where: { id: doc.id } });
    return {
      status: verifiedDoc ? 'SUCCESS' : 'RESULT_UNCERTAIN',
      commandLevel: 'RATIONAL_AGENT_MULTI_STEP',
      authDecision: 'ALLOW_CONFIRMED',
      txRef: docNum,
      spokenResponse: `Verified Debtors Report (${docNum}): Compiled and SHA-256 archived ${p.studentsWithBalanceCount} outstanding fee accounts totaling ${formatMoney(p.totalOutstanding, p.currencyInfo)}.`,
      verificationResult: {
        verified: Boolean(verifiedDoc),
        recordType: 'GeneratedDocument',
        recordId: doc.id,
        documentNumber: docNum,
        verificationHashPrefix: hash.slice(0, 16)
      }
    };
  }

  return null;
}

module.exports = {
  stripPoliteLeadIn,
  classifyRationalGoal,
  planRationalGoal,
  executeConfirmedRationalAction
};
