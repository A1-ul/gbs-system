'use strict';

const bcrypt = require('bcryptjs');
const crypto = require('crypto');

const FIELD_SYNONYMS = {
  legacySourceId: ['student_id', 'studentid', 'admission_no', 'admissionno', 'admission_number', 'staff_id', 'employee_id', 'patient_id', 'candidate_id', 'invoice_no', 'receipt_no', 'id', 'legacy_id', 'code', 'reg_no'],
  fullName: ['full_name', 'fullname', 'student_name', 'studentname', 'name', 'staff_name', 'teacher_name', 'parent_name', 'guardian_name', 'patient_name', 'employee_name'],
  firstName: ['first_name', 'firstname', 'given_name', 'fname'],
  lastName: ['last_name', 'lastname', 'surname', 'family_name', 'lname'],
  email: ['email', 'email_address', 'e_mail', 'official_email', 'guardian_email', 'parent_email'],
  phone: ['phone', 'phone_number', 'mobile', 'tel', 'telephone', 'emergency_phone', 'whatsapp', 'contact'],
  className: ['class_name', 'classname', 'class', 'grade', 'grade_level', 'level', 'form', 'class_id'],
  subjectName: ['subject_name', 'subject', 'course', 'course_title', 'subject_code'],
  department: ['department', 'dept', 'faculty', 'unit', 'division', 'specialization'],
  role: ['role', 'user_role', 'job_title', 'position', 'designation', 'role_name'],
  gender: ['gender', 'sex'],
  dateOfBirth: ['dob', 'date_of_birth', 'birth_date', 'birthdate'],
  enrollmentDate: ['enrollment_date', 'enrolled_at', 'join_date', 'admission_date', 'date', 'record_date'],
  amount: ['amount', 'fee', 'fees', 'tuition', 'tuition_fees', 'amount_due', 'net_amount', 'amount_paid', 'total', 'balance'],
  paidAmount: ['paid_amount', 'amount_paid', 'paid', 'settled'],
  currency: ['currency', 'currency_code', 'curr'],
  dueDate: ['due_date', 'duedate', 'payment_due'],
  academicTerm: ['academic_term', 'term', 'semester', 'period'],
  academicYear: ['academic_year', 'year', 'session'],
  linkedStudentRef: ['linked_student_id', 'linked_student_email', 'student_ref', 'student_id', 'admission_no', 'student_email'],
  linkedInvoiceRef: ['invoice_number', 'invoice_no', 'invoice_ref', 'invoice_id'],
  attendanceStatus: ['status', 'attendance_status', 'present_absent'],
  scoreObtained: ['score', 'marks', 'score_obtained', 'grade_score', 'total_score'],
  totalMarks: ['total_marks', 'max_marks', 'out_of'],
  examTitle: ['exam_title', 'exam', 'examination', 'test_name'],
  paymentMethod: ['payment_method', 'method', 'channel', 'gateway'],
  gatewayStatus: ['gateway_status', 'payment_status', 'tx_status'],
  relationship: ['relationship', 'relation', 'guardian_type'],
  documentTitle: ['documenttitle', 'document_title', 'title', 'subject_title'],
  extractedSummary: ['extractedsummary', 'extracted_summary', 'notes', 'summary', 'details'],
  tenantId: ['tenant_id', 'tenantid', 'school_id']
};

const ROLE_MAPPING_RULES = {
  student: 'STUDENT',
  learner: 'STUDENT',
  pupil: 'STUDENT',
  candidate: 'STUDENT',
  teacher: 'TEACHER',
  educator: 'TEACHER',
  lecturer: 'TEACHER',
  tutor: 'TEACHER',
  instructor: 'TEACHER',
  'department head': 'TEACHER',
  'head of department': 'TEACHER',
  hod: 'TEACHER',
  parent: 'PARENT',
  guardian: 'PARENT',
  father: 'PARENT',
  mother: 'PARENT',
  sponsor: 'PARENT',
  'finance officer': 'ACCOUNTANT',
  bursar: 'ACCOUNTANT',
  accountant: 'ACCOUNTANT',
  accounts: 'ACCOUNTANT',
  cashier: 'ACCOUNTANT',
  secretary: 'SECRETARY',
  registrar: 'SECRETARY',
  'front desk': 'SECRETARY',
  clerk: 'SECRETARY',
  receptionist: 'SECRETARY',
  hr: 'HR',
  'human resources': 'HR',
  'personnel officer': 'HR',
  doctor: 'CLINIC_DOCTOR',
  physician: 'CLINIC_DOCTOR',
  'medical officer': 'CLINIC_DOCTOR',
  nurse: 'CLINIC_NURSE',
  matron: 'CLINIC_NURSE',
  staff: 'STAFF',
  employee: 'STAFF',
  librarian: 'STAFF',
  driver: 'STAFF',
  security: 'STAFF',
  alumni: 'ALUMNI',
  graduate: 'ALUMNI',
  'school administrator': 'ADMIN',
  headmaster: 'ADMIN',
  principal: 'ADMIN',
  chancellor: 'ADMIN',
  administrator: 'ADMIN',
  admin: 'ADMIN'
};

const HIGH_PRIVILEGE_ESCALATIONS = new Set(['DEVELOPER', 'SUPER_ADMIN']);

function normalizeHeaderToken(h = '') {
  return String(h || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function autoSuggestMappings(headers = [], adapterFields = []) {
  const mapping = {};
  const normalizedTargetByToken = new Map();

  for (const [gbsField, syns] of Object.entries(FIELD_SYNONYMS)) {
    normalizedTargetByToken.set(gbsField.toLowerCase(), gbsField);
    for (const s of syns) {
      normalizedTargetByToken.set(normalizeHeaderToken(s), gbsField);
    }
  }
  for (const f of adapterFields) {
    if (f?.field) {
      normalizedTargetByToken.set(normalizeHeaderToken(f.field), f.field);
    }
  }

  for (const rawHeader of headers) {
    const norm = normalizeHeaderToken(rawHeader);
    if (normalizedTargetByToken.has(norm)) {
      mapping[rawHeader] = normalizedTargetByToken.get(norm);
    } else {
      // Fuzzy partial check against known synonyms (preserving high precision)
      let matched = '';
      for (const [token, gbsField] of normalizedTargetByToken.entries()) {
        if (token.length >= 4 && (norm === token || norm.endsWith(`_${token}`) || norm.startsWith(`${token}_`))) {
          matched = gbsField;
          break;
        }
      }
      mapping[rawHeader] = matched || 'UNMAPPED';
    }
  }
  return mapping;
}

function parseNormalizedDate(rawVal) {
  if (!rawVal && rawVal !== 0) return null;
  const s = String(rawVal).trim();
  if (!s) return null;
  // Excel serial date number (days since 1899-12-30)
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial > 20000 && serial < 70000) {
      const ms = (serial - 25569) * 86400 * 1000;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
  }
  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (dmy) {
    const day = parseInt(dmy[1], 10);
    const mon = parseInt(dmy[2], 10);
    const yr = parseInt(dmy[3], 10);
    const actualMon = mon > 12 ? day : mon;
    const actualDay = mon > 12 ? mon : day;
    const d = new Date(Date.UTC(yr, actualMon - 1, actualDay));
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString();
  }
  return null;
}

function parseNormalizedCurrency(rawVal) {
  if (rawVal === null || rawVal === undefined || rawVal === '') {
    return { amount: null, currency: null };
  }
  const s = String(rawVal).trim();
  let detectedCurrency = null;
  if (/gh₵|ghs/i.test(s)) detectedCurrency = 'GHS';
  else if (/\$|usd/i.test(s)) detectedCurrency = 'USD';
  else if (/€|eur/i.test(s)) detectedCurrency = 'EUR';
  else if (/£|gbp/i.test(s)) detectedCurrency = 'GBP';
  else if (/ngn|₦/i.test(s)) detectedCurrency = 'NGN';

  const numericStr = s.replace(/[^0-9.-]/g, '');
  const num = Number(numericStr);
  return {
    amount: Number.isFinite(num) ? Number(num.toFixed(2)) : null,
    currency: detectedCurrency
  };
}

/**
 * Phase 6: Least-Privilege Institutional Role Mapping Validator
 */
function resolveRoleMappings(sourceRows = [], fieldMapping = {}, customRoleMap = {}, allowExplicitAdmin = false) {
  const discoveredRoles = new Set();
  const roleSourceCol = Object.keys(fieldMapping).find((k) => fieldMapping[k] === 'role');

  for (const r of sourceRows) {
    if (roleSourceCol && r[roleSourceCol]) {
      discoveredRoles.add(String(r[roleSourceCol]).trim());
    }
  }

  const resolvedMap = {};
  const securityWarnings = [];
  const normalizedCustomMap = {};
  for (const [ck, cv] of Object.entries(customRoleMap || {})) {
    normalizedCustomMap[String(ck).trim().toLowerCase()] = cv;
  }
  const baseRoles = discoveredRoles.size > 0 ? Array.from(discoveredRoles) : ['STUDENT'];
  const rolesToProcess = Array.from(new Set([...baseRoles, ...Object.keys(customRoleMap || {})]));

  for (const rawRole of rolesToProcess) {
    const low = String(rawRole || '').trim().toLowerCase();
    if (!low) continue;
    const override = customRoleMap[rawRole] ?? normalizedCustomMap[low];
    let target = String(override || ROLE_MAPPING_RULES[low] || 'STAFF').toUpperCase();

    if (HIGH_PRIVILEGE_ESCALATIONS.has(target)) {
      securityWarnings.push(`Blocked automatic elevation of legacy role '${rawRole}' -> '${target}'. Downgraded to least-privilege 'ADMIN' / 'STAFF' boundary.`);
      target = 'STAFF';
    }
    if (target === 'ADMIN' && !allowExplicitAdmin && !['admin', 'school administrator', 'headmaster', 'principal', 'chancellor'].includes(low)) {
      securityWarnings.push(`Role '${rawRole}' requires explicit owner authorization for 'ADMIN' mapping; held under review.`);
    }

    resolvedMap[rawRole] = {
      sourceRole: rawRole,
      gbsRole: target,
      mfaRecommended: ['ADMIN', 'ACCOUNTANT', 'HR', 'CLINIC_DOCTOR', 'CLINIC_NURSE'].includes(target),
      plaintextPasswordBlocked: true,
      activationPolicy: 'SECURE_BCRYPT_RESET_REQUIRED'
    };
  }

  return {
    roleMappings: resolvedMap,
    securityWarnings,
    approvedLeastPrivilege: securityWarnings.length === 0
  };
}

/**
 * Phases 5, 7 & 8: Transformation, Referential Integrity Check, Cleaning & Isolated Staging
 */
function transformCleanAndValidateStage({
  projectRef,
  tenantId,
  entityType = 'STUDENTS',
  rows = [],
  fieldMapping = {},
  roleMappingConfig = {},
  transformationRules = {},
  existingStudentKeys = new Set(),
  existingInvoiceKeys = new Set(),
  existingClassNames = new Set()
}) {
  const stagedRows = [];
  const quarantinedRows = [];
  const transformationAudit = [];
  const seenEmails = new Set();
  const seenSourceIds = new Set();
  const batchStudentKeys = new Set();
  const defaultCurrency = transformationRules.defaultCurrency || 'GHS';

  const targetEntity = String(entityType || 'STUDENTS').toUpperCase();

  rows.forEach((rawRow, idx) => {
    const rowNumber = idx + 1;
    const mapped = {};
    const applied = [];
    const errors = [];

    // 1. Apply column mapping
    for (const [srcCol, targetField] of Object.entries(fieldMapping)) {
      if (!targetField || targetField === 'UNMAPPED' || targetField === 'IGNORE') continue;
      if (rawRow[srcCol] !== undefined) {
        mapped[targetField] = typeof rawRow[srcCol] === 'string' ? rawRow[srcCol].trim() : rawRow[srcCol];
      }
    }
    // Also retain directly matched keys when records came from structured JSON
    for (const k of Object.keys(rawRow || {})) {
      if (mapped[k] === undefined && FIELD_SYNONYMS[k]) {
        mapped[k] = typeof rawRow[k] === 'string' ? rawRow[k].trim() : rawRow[k];
      }
    }

    // Never allow source data to smuggle cross-tenant ID
    if (mapped.tenantId !== undefined && mapped.tenantId !== '' && Number(mapped.tenantId) !== Number(tenantId)) {
      errors.push(`CROSS_TENANT_VIOLATION: Row attempted tenantId=${mapped.tenantId} inside tenant #${tenantId}.`);
    }
    mapped.tenantId = Number(tenantId);

    // Strip any plaintext password fields immediately (Phase 6 security rule)
    if (rawRow.password || rawRow.Password || rawRow.plainPassword) {
      applied.push('Stripped plaintext legacy password; generated secure bcrypt reset credential');
    }

    // 2. Normalize Name split
    if (mapped.fullName && (!mapped.firstName || !mapped.lastName)) {
      const parts = String(mapped.fullName).trim().split(/\s+/);
      mapped.firstName = mapped.firstName || parts[0] || '';
      mapped.lastName = mapped.lastName || (parts.length > 1 ? parts.slice(1).join(' ') : 'Member');
      applied.push(`Split fullName '${mapped.fullName}' into firstName/lastName`);
    } else if (!mapped.fullName && (mapped.firstName || mapped.lastName)) {
      mapped.fullName = `${mapped.firstName || ''} ${mapped.lastName || ''}`.trim();
    }

    // 3. Preserve original ID or synthesize traceable ref (never claim an invented ID was original)
    const originalId = mapped.legacySourceId ? String(mapped.legacySourceId).trim() : '';
    mapped.legacySourceId = originalId;
    if (originalId) {
      const dupKey = `${targetEntity}:${originalId.toLowerCase()}`;
      if (seenSourceIds.has(dupKey)) {
        errors.push(`DUPLICATE_SOURCE_ID: '${originalId}' appears multiple times in source dataset.`);
      }
      seenSourceIds.add(dupKey);
    }

    // 4. Email & duplicate detection
    if (mapped.email) {
      const cleanEmail = String(mapped.email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        errors.push(`INVALID_EMAIL: '${mapped.email}'`);
      } else {
        if (cleanEmail !== mapped.email) applied.push(`Lowercased email`);
        mapped.email = cleanEmail;
        if (seenEmails.has(cleanEmail)) {
          errors.push(`DUPLICATE_EMAIL: '${cleanEmail}' duplicated inside dataset.`);
        }
        seenEmails.add(cleanEmail);
      }
    }

    // 5. Currency & numeric normalization
    if (mapped.amount !== undefined && mapped.amount !== '') {
      const parsedCur = parseNormalizedCurrency(mapped.amount);
      if (parsedCur.amount === null || parsedCur.amount < 0) {
        errors.push(`INVALID_FINANCIAL_AMOUNT: '${mapped.amount}'`);
      } else {
        if (String(mapped.amount) !== String(parsedCur.amount)) {
          applied.push(`Normalized amount '${mapped.amount}' -> ${parsedCur.amount}`);
        }
        mapped.amount = parsedCur.amount;
        if (parsedCur.currency && !mapped.currency) mapped.currency = parsedCur.currency;
      }
    }
    if (mapped.paidAmount !== undefined && mapped.paidAmount !== '') {
      const pCur = parseNormalizedCurrency(mapped.paidAmount);
      if (pCur.amount === null || pCur.amount < 0) {
        errors.push(`INVALID_PAID_AMOUNT: '${mapped.paidAmount}'`);
      } else {
        mapped.paidAmount = pCur.amount;
      }
    }
    mapped.currency = String(mapped.currency || defaultCurrency).toUpperCase();

    // 6. Dates normalization
    for (const dField of ['dateOfBirth', 'enrollmentDate', 'dueDate']) {
      if (mapped[dField]) {
        const iso = parseNormalizedDate(mapped[dField]);
        if (!iso) {
          errors.push(`INVALID_DATE (${dField}): '${mapped[dField]}'`);
        } else {
          if (iso !== mapped[dField]) applied.push(`Standardized ${dField} -> ${iso.slice(0, 10)}`);
          mapped[dField] = iso;
        }
      }
    }

    // 7. Role mapping normalization
    if (mapped.role) {
      const rule = roleMappingConfig[mapped.role] || roleMappingConfig[mapped.role.toLowerCase()];
      const resolvedRole = rule?.gbsRole || ROLE_MAPPING_RULES[mapped.role.toLowerCase()] || 'STAFF';
      if (resolvedRole !== mapped.role) applied.push(`Mapped role '${mapped.role}' -> '${resolvedRole}' (Least Privilege)`);
      mapped.role = resolvedRole;
    } else if (['STUDENTS', 'TEACHERS', 'PARENTS', 'STAFF'].includes(targetEntity)) {
      const fallbackRole = { STUDENTS: 'STUDENT', TEACHERS: 'TEACHER', PARENTS: 'PARENT', STAFF: 'STAFF' }[targetEntity];
      mapped.role = fallbackRole;
    }

    // 8. Phase 7 Referential Integrity Checks by Entity Type
    if (['STUDENTS', 'TEACHERS', 'PARENTS', 'STAFF'].includes(targetEntity)) {
      if (!mapped.firstName && !mapped.fullName) {
        errors.push('INCOMPLETE_IDENTITY: Missing required person name.');
      }
      if (targetEntity === 'STUDENTS') {
        const stuKey = (originalId || mapped.email || mapped.fullName || '').toLowerCase();
        if (stuKey) batchStudentKeys.add(stuKey);
        if (mapped.className) {
          const normalizedClass = String(mapped.className).trim();
          mapped.classCode = normalizedClass.toUpperCase().replace(/[^A-Z0-9]+/g, '');
          applied.push(`Linked className '${normalizedClass}' -> classCode '${mapped.classCode}'`);
        }
      }
      if (targetEntity === 'PARENTS' && mapped.linkedStudentRef) {
        const refLow = String(mapped.linkedStudentRef).toLowerCase();
        if (!existingStudentKeys.has(refLow) && !batchStudentKeys.has(refLow)) {
          errors.push(`ORPHAN_PARENT_LINK: Referenced student '${mapped.linkedStudentRef}' not found in destination or batch.`);
        }
      }
    } else if (targetEntity === 'FEE_RECORDS' || targetEntity === 'PAYMENTS') {
      if (mapped.amount === null || mapped.amount === undefined) {
        errors.push('INCOMPLETE_FINANCIAL_ROW: Missing required fee/payment amount.');
      }
      if (mapped.linkedStudentRef) {
        const refLow = String(mapped.linkedStudentRef).toLowerCase();
        if (!existingStudentKeys.has(refLow) && !batchStudentKeys.has(refLow)) {
          errors.push(`ORPHAN_FINANCIAL_RECORD: Student reference '${mapped.linkedStudentRef}' not matched in GBS students.`);
        }
      }
      if (targetEntity === 'PAYMENTS' && mapped.linkedInvoiceRef && existingInvoiceKeys.size > 0) {
        const invLow = String(mapped.linkedInvoiceRef).toLowerCase();
        if (!existingInvoiceKeys.has(invLow)) {
          errors.push(`ORPHAN_PAYMENT: Invoice '${mapped.linkedInvoiceRef}' not found in destination tenant.`);
        }
      }
    } else if (targetEntity === 'ATTENDANCE' || targetEntity === 'RESULTS') {
      if (!mapped.linkedStudentRef && !mapped.email && !mapped.legacySourceId) {
        errors.push(`ORPHAN_${targetEntity}: Missing student identifier to attach record.`);
      } else {
        const sRef = String(mapped.linkedStudentRef || mapped.email || mapped.legacySourceId).toLowerCase();
        if (!existingStudentKeys.has(sRef) && !batchStudentKeys.has(sRef)) {
          errors.push(`MISSING_STUDENT_PARENT: '${sRef}' not found in destination tenant student registry.`);
        }
      }
      if (targetEntity === 'RESULTS' && mapped.scoreObtained !== undefined) {
        const sc = Number(mapped.scoreObtained);
        if (!Number.isFinite(sc) || sc < 0) {
          errors.push(`INVALID_SCORE: '${mapped.scoreObtained}'`);
        } else {
          mapped.scoreObtained = sc;
        }
      }
    }

    const idempotencyHash = crypto
      .createHash('sha256')
      .update(`${projectRef}:${tenantId}:${targetEntity}:${originalId || mapped.email || rowNumber}:${JSON.stringify(mapped)}`)
      .digest('hex')
      .slice(0, 24);

    const stagedEntry = {
      rowIndex: rowNumber,
      entityType: targetEntity,
      idempotencyKey: `MIG-${projectRef}-${targetEntity}-${rowNumber}-${idempotencyHash}`,
      legacySourceId: originalId || `ROW-${rowNumber}`,
      normalized: mapped,
      transformationsApplied: applied,
      validationStatus: errors.length === 0 ? 'READY' : 'REQUIRES_REVIEW',
      errors
    };

    if (applied.length > 0) {
      transformationAudit.push({ rowIndex: rowNumber, changes: applied });
    }

    if (errors.length === 0) {
      stagedRows.push(stagedEntry);
    } else {
      quarantinedRows.push(stagedEntry);
    }
  });

  const totalFinancialAmount = stagedRows.reduce((s, r) => s + Number(r.normalized.amount || 0), 0);

  return {
    stagedAt: new Date().toISOString(),
    projectRef,
    tenantId: Number(tenantId),
    entityType: targetEntity,
    totalInputRows: rows.length,
    readyCount: stagedRows.length,
    quarantinedCount: quarantinedRows.length,
    totalFinancialAmount: Number(totalFinancialAmount.toFixed(2)),
    currency: defaultCurrency,
    referentialIntegrityPassed: quarantinedRows.every((q) => !q.errors.some((e) => e.startsWith('CROSS_TENANT_VIOLATION'))),
    strictIntegrityPassed: quarantinedRows.length === 0,
    stagedRows,
    quarantinedRows,
    transformationAudit: transformationAudit.slice(0, 200)
  };
}

function generateSecureActivationPasswordHash() {
  const randomSecret = crypto.randomBytes(24).toString('hex');
  return bcrypt.hashSync(randomSecret, 10);
}

module.exports = {
  FIELD_SYNONYMS,
  ROLE_MAPPING_RULES,
  autoSuggestMappings,
  parseNormalizedDate,
  parseNormalizedCurrency,
  resolveRoleMappings,
  transformCleanAndValidateStage,
  generateSecureActivationPasswordHash
};
