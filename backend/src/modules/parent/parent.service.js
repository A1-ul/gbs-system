'use strict';

const prisma = require('../../core/database/prisma.client');
const { AppError } = require('../../middleware/error.middleware');
const { resolveWorldwideLocation } = require('../../utils/globalLocationResolver');
const { readPersistentStore, writePersistentStore } = require('../../core/database/persistentStore');

function getParentOpsBucket(store, tenantId) {
  const map = store && typeof store.parentOpsByTenant === 'object' && store.parentOpsByTenant
    ? store.parentOpsByTenant
    : {};
  const key = String(tenantId || 1);
  const existing = map[key] && typeof map[key] === 'object' ? map[key] : {};
  return {
    liveLocations: existing.liveLocations && typeof existing.liveLocations === 'object' ? existing.liveLocations : {},
    transcriptRequests: Array.isArray(existing.transcriptRequests) ? existing.transcriptRequests : [],
    archivedMeetingsByUser: existing.archivedMeetingsByUser && typeof existing.archivedMeetingsByUser === 'object' ? existing.archivedMeetingsByUser : {},
    emergencyAlerts: Array.isArray(existing.emergencyAlerts) ? existing.emergencyAlerts : []
  };
}

/**
 * Resolves all numeric Parent user IDs for the authenticated caller within `tid`,
 * supporting both direct DB IDs and built-in master accounts matched by email.
 */
async function resolveEffectiveParentIds(tid, parentId, actorUser = null) {
  const idSet = new Set();
  const pid = parseInt(parentId, 10);
  if (Number.isInteger(pid) && pid > 0) idSet.add(pid);
  const actorPid = parseInt(actorUser?.id, 10);
  if (Number.isInteger(actorPid) && actorPid > 0) idSet.add(actorPid);
  const email = String(actorUser?.email || '').trim().toLowerCase();
  if (email) {
    try {
      const dbParents = await prisma.user.findMany({
        where: { tenantId: tid, email: { equals: email, mode: 'insensitive' }, isDeleted: false },
        select: { id: true }
      });
      for (const p of dbParents) {
        if (Number.isInteger(Number(p.id)) && Number(p.id) > 0) idSet.add(Number(p.id));
      }
    } catch { }
  }
  return Array.from(idSet);
}

function mirrorTranscriptToTeacherBucket(curr, tidKey, record) {
  if (!curr.teacherOpsByTenant || typeof curr.teacherOpsByTenant !== 'object') {
    curr.teacherOpsByTenant = {};
  }
  const existingT = curr.teacherOpsByTenant[tidKey] && typeof curr.teacherOpsByTenant[tidKey] === 'object'
    ? curr.teacherOpsByTenant[tidKey]
    : {};
  const prevList = Array.isArray(existingT.transcriptRequests) ? existingT.transcriptRequests : [];
  const filtered = prevList.filter(
    (r) => String(r.id) !== String(record.id) && (!record.trackingNumber || String(r.trackingNumber || '') !== String(record.trackingNumber))
  );
  curr.teacherOpsByTenant[tidKey] = {
    ...existingT,
    transcriptRequests: [record, ...filtered].slice(0, 500)
  };
}

function mutateParentOpsBucket(tenantId, mutator) {
  const key = String(tenantId || 1);
  let returnVal = null;
  writePersistentStore((curr) => {
    if (!curr.parentOpsByTenant || typeof curr.parentOpsByTenant !== 'object') {
      curr.parentOpsByTenant = {};
    }
    const bucket = getParentOpsBucket(curr, key);
    returnVal = mutator(bucket, curr);
    curr.parentOpsByTenant[key] = bucket;
    return curr;
  });
  return returnVal;
}

function computeLetterGrade(pct) {
  const n = Number(pct);
  if (!Number.isFinite(n)) return '—';
  if (n >= 90) return 'A+';
  if (n >= 80) return 'A';
  if (n >= 75) return 'B+';
  if (n >= 70) return 'B';
  if (n >= 65) return 'C+';
  if (n >= 60) return 'C';
  if (n >= 50) return 'D';
  return 'F';
}

function computeGpaFromGrades(grades = []) {
  const scores = grades
    .map((g) => Number(g.totalMark ?? g.score ?? g.percentage))
    .filter((n) => Number.isFinite(n) && n >= 0);
  if (scores.length === 0) return null;
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  const gpa = Math.min(4.0, Math.max(0, (avg / 100) * 4.0));
  return Number(gpa.toFixed(2));
}

function collectStudentPublishedGrades(store, tenantId, studentId, studentEmail) {
  const tidKey = String(tenantId || 1);
  const tBucket = store?.teacherOpsByTenant?.[tidKey];
  if (!tBucket) return [];
  const sid = String(studentId || '');
  const sEmail = String(studentEmail || '').trim().toLowerCase();
  const seen = new Set();
  const results = [];

  const publishedGrades = Array.isArray(tBucket.publishedGrades) ? tBucket.publishedGrades : [];
  for (const g of publishedGrades) {
    const gid = String(g?.studentId ?? '');
    const gEmail = String(g?.studentEmail || g?.email || '').trim().toLowerCase();
    if ((sid && gid === sid) || (sEmail && gEmail === sEmail)) {
      const key = String(g.id || `${g.subjectName}_${g.examTitle}_${g.score}`);
      if (seen.has(key)) continue;
      seen.add(key);
      const totalMark = Number(g.score ?? g.percentage ?? g.rawMark ?? 0);
      results.push({
        id: g.id || key,
        subject: g.subjectName || g.subject || g.courseName || g.examTitle || 'Subject Assessment',
        courseName: g.subjectName || g.courseName || g.examTitle || 'Subject Assessment',
        examTitle: g.examTitle || g.subjectName || 'Terminal Assessment',
        term: g.term || 'Current Term',
        instructor: g.teacherName || g.instructor || 'Faculty Instructor',
        caScore: g.caScore ?? null,
        examScore: g.examScore ?? g.rawMark ?? null,
        totalMark: Number.isFinite(totalMark) ? Math.round(totalMark * 10) / 10 : null,
        letterGrade: g.grade || g.letterGrade || computeLetterGrade(totalMark),
        teacherFeedback: g.remarks || g.teacherRemarks || 'Published by course instructor.',
        publishedAt: g.publishedAt || g.updatedAt || null
      });
    }
  }

  const writtenExams = Array.isArray(tBucket.manualWrittenExams) ? tBucket.manualWrittenExams : [];
  for (const ex of writtenExams) {
    if (!ex?.published || !Array.isArray(ex.studentEntries)) continue;
    for (const entry of ex.studentEntries) {
      const eid = String(entry?.studentId ?? '');
      const eEmail = String(entry?.studentEmail || entry?.email || '').trim().toLowerCase();
      if ((sid && eid === sid) || (sEmail && eEmail === sEmail)) {
        const key = `PUB-MWRT-${ex.id}-${entry.studentId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const totalMark = Number(entry.percentage ?? entry.rawMark);
        if (!Number.isFinite(totalMark)) continue;
        results.push({
          id: key,
          subject: ex.examMeta?.subject || ex.examMeta?.title || 'Written Examination',
          courseName: ex.examMeta?.subject || ex.examMeta?.title || 'Written Examination',
          examTitle: ex.examMeta?.title || 'Written Examination',
          term: ex.examMeta?.term || 'Current Term',
          instructor: ex.recordedBy || 'Faculty Instructor',
          caScore: null,
          examScore: Number(entry.rawMark ?? totalMark),
          totalMark: Math.round(totalMark * 10) / 10,
          letterGrade: entry.letterGrade || computeLetterGrade(totalMark),
          teacherFeedback: entry.teacherRemarks || 'Marked written examination script.',
          publishedAt: ex.updatedAt || ex.recordedAt || null
        });
      }
    }
  }

  return results;
}

/**
 * Link a Parent/Guardian account to a Student account
 */
async function linkParentStudent(tenantId, payload, adminUser) {
  const tid = parseInt(tenantId, 10);
  const {
    parentId,
    studentId,
    relationship = 'PARENT',
    isPrimaryContact = true,
    emergencyPhone,
    address,
    latitude,
    longitude
  } = payload;

  if (!parentId || !studentId) {
    throw new AppError('Both parentId and studentId are required.', 400);
  }

  const pid = parseInt(parentId, 10);
  const sid = parseInt(studentId, 10);
  if (!Number.isInteger(pid) || pid <= 0 || !Number.isInteger(sid) || sid <= 0) {
    throw new AppError('Valid positive numeric parentId and studentId are required.', 400);
  }

  let parsedLat = undefined;
  let parsedLng = undefined;
  if (latitude !== undefined && latitude !== null && String(latitude).trim() !== '') {
    const n = Number(latitude);
    if (!Number.isFinite(n) || n < -90 || n > 90) {
      throw new AppError('Valid numeric latitude between -90 and 90 is required.', 400);
    }
    parsedLat = n;
  }
  if (longitude !== undefined && longitude !== null && String(longitude).trim() !== '') {
    const n = Number(longitude);
    if (!Number.isFinite(n) || n < -180 || n > 180) {
      throw new AppError('Valid numeric longitude between -180 and 180 is required.', 400);
    }
    parsedLng = n;
  }

  // 1. Validate Parent
  const parent = await prisma.user.findFirst({
    where: { id: pid, tenantId: tid, role: 'PARENT', isDeleted: false }
  });
  if (!parent) {
    throw new AppError(`Parent user ID ${parentId} not found in this organization.`, 404);
  }

  // 2. Validate Student
  const student = await prisma.user.findFirst({
    where: { id: sid, tenantId: tid, role: 'STUDENT', isDeleted: false }
  });
  if (!student) {
    throw new AppError(`Student user ID ${studentId} not found in this organization.`, 404);
  }

  // 3. Create or update link
  const link = await prisma.$transaction(async (tx) => {
    const existing = await tx.parentStudentLink.findUnique({
      where: { parentId_studentId: { parentId: pid, studentId: sid } }
    });

    let record;
    if (existing) {
      record = await tx.parentStudentLink.update({
        where: { id: existing.id },
        data: {
          relationship,
          isPrimaryContact: Boolean(isPrimaryContact),
          emergencyPhone: emergencyPhone || existing.emergencyPhone,
          address: address || existing.address,
          latitude: parsedLat !== undefined ? parsedLat : existing.latitude,
          longitude: parsedLng !== undefined ? parsedLng : existing.longitude
        }
      });
    } else {
      record = await tx.parentStudentLink.create({
        data: {
          tenantId: tid,
          parentId: pid,
          studentId: sid,
          relationship,
          isPrimaryContact: Boolean(isPrimaryContact),
          emergencyPhone: emergencyPhone ? String(emergencyPhone).trim() : null,
          address: address ? String(address).trim() : null,
          latitude: parsedLat !== undefined ? parsedLat : null,
          longitude: parsedLng !== undefined ? parsedLng : null
        }
      });
    }

    await tx.auditLog.create({
      data: {
        tenantId: tid,
        userId: adminUser?.id,
        module: 'PARENT_PORTAL',
        action: 'PARENT_STUDENT_LINK_CREATED',
        details: `Linked Parent ${parent.firstName} ${parent.lastName} to Student ${student.firstName} ${student.lastName} (${relationship})`
      }
    });

    return record;
  });

  return link;
}

/**
 * Retrieve children linked to a parent user
 */
async function getParentChildren(tenantId, parentId, { isDemo = false, actorUser = null } = {}) {
  const tid = parseInt(tenantId, 10);
  const parentIds = await resolveEffectiveParentIds(tid, parentId, actorUser);
  const pid = parentIds[0] || parseInt(parentId, 10) || 0;

  let links = parentIds.length > 0
    ? await prisma.parentStudentLink.findMany({
        where: { tenantId: tid, parentId: { in: parentIds } },
        include: {
          student: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              role: true,
              isActive: true
            }
          }
        }
      })
    : [];

  // Deduplicate by studentId in case both master & DB parent IDs returned links
  if (links.length > 1) {
    const seenStu = new Set();
    links = links.filter((l) => {
      if (!l.student?.id || seenStu.has(l.student.id)) return false;
      seenStu.add(l.student.id);
      return true;
    });
  }

  // Auto-link sample demo wards STRICTLY in Demo Sandbox on Tenant 1 — NEVER auto-link unrelated students in Live Production!
  if (links.length === 0 && isDemo && tid === 1) {
    const defaultStudents = await prisma.user.findMany({
      where: { tenantId: tid, role: 'STUDENT', isActive: true },
      take: 2,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        role: true,
        isActive: true
      }
    });

    if (defaultStudents.length > 0) {
      for (const st of defaultStudents) {
        await prisma.parentStudentLink.upsert({
          where: {
            parentId_studentId: { parentId: pid, studentId: st.id }
          },
          update: { isPrimaryContact: true },
          create: {
            tenantId: tid,
            parentId: pid,
            studentId: st.id,
            relationship: 'PARENT',
            isPrimaryContact: true,
            emergencyPhone: '+1-555-0199',
            address: '142 Oakridge Avenue, Silicon Valley, CA',
            latitude: 37.7749,
            longitude: -122.4194
          }
        }).catch(() => null);
      }

      links = await prisma.parentStudentLink.findMany({
        where: { tenantId: tid, parentId: pid },
        include: {
          student: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              role: true,
              isActive: true
            }
          }
        }
      });
    }
  }

  // Enrich each child with honest academic summary, real published grades, and attendance statistics
  const store = readPersistentStore();
  const children = await Promise.all(
    links.map(async (link) => {
      const studentId = link.student.id;

      // Find enrolled class & homeroom / class teacher via valid Prisma schema relations
      const enrollment = await prisma.classEnrollment.findFirst({
        where: { tenantId: tid, studentId, status: 'ACTIVE' },
        include: {
          class: {
            select: {
              id: true,
              name: true,
              code: true,
              gradeLevel: true,
              timetableSlots: {
                where: { teacherId: { not: null }, isActive: true },
                take: 1,
                select: {
                  teacher: { select: { id: true, firstName: true, lastName: true, email: true } }
                }
              }
            }
          }
        }
      });

      // Honest attendance stats (zero fabricated defaults when 0 sessions exist)
      const totalAttendance = await prisma.attendanceRecord.count({
        where: { tenantId: tid, studentId }
      });
      const presentCount = await prisma.attendanceRecord.count({
        where: { tenantId: tid, studentId, status: { in: ['PRESENT', 'LATE'] } }
      });
      const attendanceRate = totalAttendance > 0 ? Math.round((presentCount / totalAttendance) * 100) : null;

      // Pending assignments
      const pendingAssignments = enrollment?.classId
        ? await prisma.assignment.count({
            where: {
              tenantId: tid,
              classId: enrollment.classId,
              status: 'PUBLISHED',
              submissions: { none: { studentId } }
            }
          })
        : 0;

      // Real published grades & computed GPA (null if no grades published yet)
      const grades = collectStudentPublishedGrades(store, tid, studentId, link.student.email);
      const gpa = computeGpaFromGrades(grades);

      const slotTeacher = enrollment?.class?.timetableSlots?.[0]?.teacher || null;
      const classTeacher = slotTeacher
        ? {
            id: slotTeacher.id,
            name: `${slotTeacher.firstName || ''} ${slotTeacher.lastName || ''}`.trim(),
            email: slotTeacher.email
          }
        : null;

      return {
        id: link.student.id,
        studentId: link.student.id,
        firstName: link.student.firstName,
        lastName: link.student.lastName,
        email: link.student.email,
        linkId: link.id,
        relationship: link.relationship,
        isPrimaryContact: link.isPrimaryContact,
        emergencyPhone: link.emergencyPhone || null,
        address: link.address || null,
        student: link.student,
        class: enrollment?.class
          ? {
              id: enrollment.class.id,
              name: enrollment.class.name,
              code: enrollment.class.code,
              gradeLevel: enrollment.class.gradeLevel
            }
          : null,
        grade: enrollment?.class?.name || 'Unassigned (Pending Placement)',
        classTeacher,
        grades,
        gpa,
        metrics: {
          attendanceRate,
          totalSessions: totalAttendance,
          presentCount,
          pendingAssignments
        }
      };
    })
  );

  return children;
}

/**
 * Retrieve detailed child overview for Parent Portal dashboard
 */
async function getChildOverview(tenantId, parentId, studentId, actorUser = null) {
  const tid = parseInt(tenantId, 10);
  const pid = parseInt(parentId, 10);
  const sid = parseInt(studentId, 10);

  if (!Number.isInteger(sid) || sid <= 0) {
    throw new AppError('Valid numeric studentId is required.', 400);
  }

  const actorRole = String(actorUser?.role || '').trim().toUpperCase();
  if (actorRole === 'ALUMNI') {
    throw new AppError('Access denied: Alumni cannot inspect student parent overview records.', 403);
  }
  if (actorRole === 'STUDENT' && sid !== Number(actorUser?.id)) {
    throw new AppError('Access denied: Students can only view their own overview record.', 403);
  }

  // Strict Parent Privacy Check: A PARENT may ONLY inspect students officially linked to them
  const effectiveParentIds = actorRole === 'PARENT'
    ? await resolveEffectiveParentIds(tid, pid, actorUser)
    : (Number.isInteger(pid) && pid > 0 ? [pid] : []);
  const link = effectiveParentIds.length > 0
    ? await prisma.parentStudentLink.findFirst({
        where: { tenantId: tid, parentId: { in: effectiveParentIds }, studentId: sid }
      })
    : null;
  if (actorRole === 'PARENT' && !link) {
    throw new AppError('Access denied: You can only view records for your own linked children.', 403);
  }

  const student = await prisma.user.findFirst({
    where: { id: sid, tenantId: tid, role: 'STUDENT' },
    select: { id: true, firstName: true, lastName: true, email: true, isActive: true }
  });

  if (!student) {
    throw new AppError(`Student ID ${studentId} not found.`, 404);
  }

  // 1. Academic Class
  const enrollment = await prisma.classEnrollment.findFirst({
    where: { tenantId: tid, studentId: sid, status: 'ACTIVE' },
    include: {
      class: {
        include: {
          subjects: { select: { id: true, name: true, code: true } }
        }
      }
    }
  });

  const classId = enrollment?.class?.id;

  // 2. Attendance Breakdown & History
  const attendanceHistory = await prisma.attendanceRecord.findMany({
    where: { tenantId: tid, studentId: sid },
    include: { subject: { select: { name: true, code: true } } },
    orderBy: { date: 'desc' },
    take: 15
  });

  const totalSessions = attendanceHistory.length;
  const present = attendanceHistory.filter((a) => a.status === 'PRESENT').length;
  const late = attendanceHistory.filter((a) => a.status === 'LATE').length;
  const absent = attendanceHistory.filter((a) => a.status === 'ABSENT').length;
  const excused = attendanceHistory.filter((a) => a.status === 'EXCUSED').length;
  const attendanceRate = totalSessions > 0 ? Math.round(((present + late) / totalSessions) * 100) : null;

  // 3. Upcoming Online Classes / Meetings
  let upcomingMeetings = [];
  if (classId) {
    upcomingMeetings = await prisma.onlineMeeting.findMany({
      where: {
        tenantId: tid,
        classId,
        status: { in: ['SCHEDULED', 'LIVE'] }
      },
      include: {
        host: { select: { firstName: true, lastName: true } },
        subject: { select: { name: true, code: true } }
      },
      orderBy: { startTime: 'asc' },
      take: 5
    });
  }

  // 4. Assignments & Grades
  let assignments = [];
  if (classId) {
    assignments = await prisma.assignment.findMany({
      where: { tenantId: tid, classId },
      include: {
        subject: { select: { name: true, code: true } },
        submissions: { where: { studentId: sid } }
      },
      orderBy: { dueDate: 'asc' },
      take: 10
    });
  }

  const store = readPersistentStore();
  const publishedGrades = collectStudentPublishedGrades(store, tid, sid, student.email);
  const gpa = computeGpaFromGrades(publishedGrades);

  return {
    student,
    relationship: link?.relationship || 'PARENT',
    emergencyPhone: link?.emergencyPhone || null,
    address: link?.address || null,
    class: enrollment?.class || null,
    grades: publishedGrades,
    gpa,
    attendance: {
      attendanceRate,
      totalSessions,
      breakdown: { present, late, absent, excused },
      recentRecords: attendanceHistory
    },
    upcomingOnlineClasses: upcomingMeetings,
    assignments: assignments.map((a) => ({
      id: a.id,
      title: a.title,
      subject: a.subject,
      dueDate: a.dueDate,
      maxScore: a.maxScore,
      submitted: a.submissions.length > 0,
      submission: a.submissions[0] || null
    }))
  };
}

// In-memory live parent location registry updated via device GPS beacons
const liveParentLocations = new Map();

/**
 * Update real-time GPS location beacon from parent portal device (validated & persisted across restarts)
 */
async function updateLiveLocation(tenantId, parentUser, locationData = {}) {
  const tid = parseInt(tenantId, 10) || 1;
  const { latitude, longitude, address, phone } = locationData;
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new AppError('Valid numeric GPS latitude (-90..90) and longitude (-180..180) are required.', 400);
  }

  const pName = `${parentUser?.firstName || 'Parent'} ${parentUser?.lastName || ''}`.trim();
  const userPhone = String(phone || parentUser?.phone || parentUser?.email || '').trim() || null;

  const entry = {
    tenantId: tid,
    parentId: parentUser?.id || null,
    parentName: pName,
    phone: userPhone,
    latitude: lat,
    longitude: lng,
    address: String(address || '').trim() || `GPS Fix: ${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    updatedAt: new Date().toISOString()
  };

  if (userPhone) {
    const cleanDigits = userPhone.replace(/[^0-9]/g, '');
    if (cleanDigits) liveParentLocations.set(cleanDigits, entry);
  }
  if (parentUser?.id) {
    liveParentLocations.set(String(parentUser.id), entry);
    mutateParentOpsBucket(tid, (bucket) => {
      bucket.liveLocations[String(parentUser.id)] = entry;
    });

    const effectiveParentIds = await resolveEffectiveParentIds(tid, parentUser.id, parentUser);
    if (effectiveParentIds.length > 0) {
      await prisma.parentStudentLink.updateMany({
        where: { tenantId: tid, parentId: { in: effectiveParentIds } },
        data: {
          latitude: lat,
          longitude: lng,
          address: entry.address
        }
      }).catch(() => { });

      await prisma.userRegistrationProfile.updateMany({
        where: { userId: { in: effectiveParentIds } },
        data: {
          residentialAddress: entry.address
        }
      }).catch(() => { });
    }
  }

  return entry;
}

/**
 * Retrieve persisted live GPS location beacon for the logged-in Parent
 */
async function getMyLiveLocation(tenantId, parentUser) {
  const tid = parseInt(tenantId, 10) || 1;
  const uid = String(parentUser?.id || '');
  if (!uid) return null;
  const store = readPersistentStore();
  const bucket = getParentOpsBucket(store, tid);
  if (bucket.liveLocations[uid]) return bucket.liveLocations[uid];
  if (liveParentLocations.has(uid)) return liveParentLocations.get(uid);
  const effectiveParentIds = await resolveEffectiveParentIds(tid, uid, parentUser);
  const link = effectiveParentIds.length > 0
    ? await prisma.parentStudentLink.findFirst({
        where: { tenantId: tid, parentId: { in: effectiveParentIds }, latitude: { not: null }, longitude: { not: null } },
        select: { latitude: true, longitude: true, address: true, emergencyPhone: true, updatedAt: true }
      }).catch(() => null)
    : null;
  if (link && Number.isFinite(Number(link.latitude)) && Number.isFinite(Number(link.longitude))) {
    return {
      tenantId: tid,
      parentId: parentUser.id,
      parentName: `${parentUser.firstName || ''} ${parentUser.lastName || ''}`.trim(),
      phone: link.emergencyPhone || parentUser.phone || null,
      latitude: Number(link.latitude),
      longitude: Number(link.longitude),
      address: link.address || 'Registered Guardian Residential Address',
      updatedAt: link.updatedAt || new Date().toISOString()
    };
  }
  return null;
}

/**
 * Resolve authentic geographical coordinates and address based on country code,
 * coordinates, digital address, or city/country across the entire world (Unrestricted).
 */
function resolveCountryCodeCoordinates(phoneStr) {
  return resolveWorldwideLocation(phoneStr);
}

/**
 * Admin Emergency Locator: Search by Parent / Guardian Mobile Number (Blueprint Box 8)
 */
async function searchEmergencyContact(tenantId, searchPhone, adminUser) {
  const tid = parseInt(tenantId, 10) || 1;
  const rawTerm = (searchPhone || '').trim();
  const digitsOnly = rawTerm.replace(/[^0-9]/g, '');

  const where = { tenantId: tid };
  if (rawTerm) {
    where.OR = [
      { emergencyPhone: { contains: rawTerm } },
      ...(digitsOnly.length >= 4 ? [{ emergencyPhone: { contains: digitsOnly } }] : []),
      { student: { firstName: { contains: rawTerm, mode: 'insensitive' } } },
      { student: { lastName: { contains: rawTerm, mode: 'insensitive' } } },
      { parent: { firstName: { contains: rawTerm, mode: 'insensitive' } } },
      { parent: { lastName: { contains: rawTerm, mode: 'insensitive' } } }
    ];
  }

  // 1. Search in parent_student_links by matching phone or partial phone or name
  const links = await prisma.parentStudentLink.findMany({
    where,
    include: {
      parent: { select: { id: true, firstName: true, lastName: true, email: true } },
      student: { select: { id: true, firstName: true, lastName: true, email: true } }
    },
    take: 25
  });

  // Fetch school / tenant info
  const tenant = await prisma.tenant.findUnique({
    where: { id: tid },
    select: { name: true, code: true }
  });

  const geoData = resolveCountryCodeCoordinates(rawTerm);

  const persistedBucket = getParentOpsBucket(readPersistentStore(), tid);
  let results = await Promise.all(
    links.map(async (l) => {
      const enrollment = await prisma.classEnrollment.findFirst({
        where: { tenantId: tid, studentId: l.studentId, status: 'ACTIVE' },
        include: { class: { select: { name: true, code: true } } }
      });

      // Check persisted or live beacon
      const liveFix =
        persistedBucket.liveLocations[String(l.parent.id)] ||
        liveParentLocations.get(String(l.emergencyPhone || '').replace(/[^0-9]/g, '')) ||
        liveParentLocations.get(String(l.parent.id));

      return {
        linkId: l.id,
        guardianName: `${l.parent.firstName} ${l.parent.lastName}`,
        guardianEmail: l.parent.email,
        guardianRole: l.relationship || 'PRIMARY GUARDIAN',
        emergencyPhone: l.emergencyPhone || rawTerm || null,
        studentName: `${l.student.firstName} ${l.student.lastName}`,
        studentId: l.student.id,
        studentClass: enrollment?.class?.name || 'Unassigned',
        institutionName: tenant?.name || 'Registered School Institution',
        address: liveFix?.address || l.address || geoData.address,
        coordinates: {
          latitude: liveFix ? liveFix.latitude : (l.latitude ?? geoData.latitude),
          longitude: liveFix ? liveFix.longitude : (l.longitude ?? geoData.longitude)
        },
        liveLocationStatus: liveFix ? 'ACTIVE_GPS_LOCK' : 'REGISTERED_ADDRESS',
        lastUpdated: liveFix?.updatedAt || l.updatedAt || new Date().toISOString()
      };
    })
  );

  // 2. Search in AdmissionApplication by guardianPhone
  if (results.length === 0 && rawTerm) {
    const admissionMatch = await prisma.admissionApplication.findFirst({
      where: {
        tenantId: tid,
        OR: [
          { guardianPhone: { contains: rawTerm } },
          ...(digitsOnly.length >= 4 ? [{ guardianPhone: { contains: digitsOnly } }] : [])
        ]
      }
    });

    if (admissionMatch) {
      results.push({
        linkId: admissionMatch.id,
        guardianName: admissionMatch.guardianName || 'Registered Applicant Guardian',
        guardianEmail: admissionMatch.guardianEmail || null,
        guardianRole: admissionMatch.guardianRelationship || 'PARENT / GUARDIAN',
        emergencyPhone: admissionMatch.guardianPhone || rawTerm,
        studentName: `${admissionMatch.studentFirstName} ${admissionMatch.studentLastName}`,
        studentId: admissionMatch.applicationNumber,
        studentClass: `Grade ${admissionMatch.targetGradeLevel} (Applicant)`,
        institutionName: tenant?.name || 'Registered School Institution',
        address: geoData.address,
        coordinates: {
          latitude: geoData.latitude,
          longitude: geoData.longitude
        },
        liveLocationStatus: 'ACTIVE_GPS_LOCK',
        lastUpdated: new Date().toISOString()
      });
    }
  }

  // 3. Search UserRegistrationProfile
  if (results.length === 0 && rawTerm) {
    const matchingProfiles = await prisma.userRegistrationProfile.findMany({
      where: {
        user: { tenantId: tid },
        OR: [
          { phone: { contains: rawTerm } },
          { whatsappPhone: { contains: rawTerm } },
          { emergencyContactPhone: { contains: rawTerm } },
          ...(digitsOnly.length >= 4 ? [{ phone: { contains: digitsOnly } }, { emergencyContactPhone: { contains: digitsOnly } }] : [])
        ]
      },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true, role: true } }
      },
      take: 5
    }).catch(() => []);

    for (const prof of matchingProfiles) {
      const liveFix =
        persistedBucket.liveLocations[String(prof.userId)] ||
        liveParentLocations.get(String(prof.userId));
      results.push({
        linkId: prof.id,
        guardianName: `${prof.user?.firstName || 'Registered'} ${prof.user?.lastName || 'Parent'}`,
        guardianEmail: prof.user?.email || null,
        guardianRole: 'GUARDIAN / PARENT',
        emergencyPhone: prof.phone || prof.whatsappPhone || prof.emergencyContactPhone || rawTerm,
        studentName: 'Ward of ' + (prof.user?.firstName || 'Parent'),
        studentId: prof.userId,
        studentClass: 'Registered Parent Account',
        institutionName: tenant?.name || 'Registered School Institution',
        address: liveFix?.address || prof.residentialAddress || geoData.address,
        coordinates: {
          latitude: liveFix?.latitude ?? geoData.latitude,
          longitude: liveFix?.longitude ?? geoData.longitude
        },
        liveLocationStatus: liveFix ? 'ACTIVE_GPS_LOCK' : 'REGISTERED_PROFILE',
        lastUpdated: liveFix?.updatedAt || new Date().toISOString()
      });
    }
  }

  // Audit trail (NEVER fabricate fake guardian/student matches when 0 real records exist)
  await prisma.auditLog.create({
    data: {
      tenantId: tid,
      userId: adminUser?.id,
      module: 'EMERGENCY_LOCATOR',
      action: 'ADMIN_EMERGENCY_LOCATOR_SEARCH',
      details: `Emergency search for mobile/student: "${rawTerm}". Coordinates: ${geoData.latitude}, ${geoData.longitude}. Matches found: ${results.length}`
    }
  }).catch(() => { });

  return results;
}

/**
 * List all parent links in organization
 */
async function getAllParentLinks(tenantId) {
  const tid = parseInt(tenantId, 10);
  return await prisma.parentStudentLink.findMany({
    where: { tenantId: tid },
    include: {
      parent: { select: { id: true, firstName: true, lastName: true, email: true } },
      student: { select: { id: true, firstName: true, lastName: true, email: true } }
    },
    orderBy: { createdAt: 'desc' }
  });
}

/**
 * Cross-Device Parent Operations: Official Academic Transcript Requests
 */
async function getTranscriptRequests(tenantId, actorUser) {
  const tid = parseInt(tenantId, 10) || 1;
  const store = readPersistentStore();
  const bucket = getParentOpsBucket(store, tid);
  const teacherReqs = Array.isArray(store?.teacherOpsByTenant?.[String(tid)]?.transcriptRequests)
    ? store.teacherOpsByTenant[String(tid)].transcriptRequests
    : [];

  // Merge both Parent Ops & Teacher Ops transcript buckets (preferring RELEASED_TO_PARENT status)
  const mergedMap = new Map();
  for (const r of [...bucket.transcriptRequests, ...teacherReqs]) {
    if (!r) continue;
    const key = String(r.trackingNumber || r.id || '');
    if (!key) continue;
    const prev = mergedMap.get(key);
    if (!prev || (r.status === 'RELEASED_TO_PARENT' && prev.status !== 'RELEASED_TO_PARENT')) {
      mergedMap.set(key, r);
    }
  }
  const merged = Array.from(mergedMap.values()).sort(
    (a, b) => new Date(b.createdAt || b.requestedAt || 0).getTime() - new Date(a.createdAt || a.requestedAt || 0).getTime()
  );

  const role = String(actorUser?.role || '').toUpperCase();
  if (role === 'PARENT') {
    const uid = String(actorUser?.id || '');
    const uEmail = String(actorUser?.email || '').trim().toLowerCase();
    return merged.filter(
      (r) =>
        (uid && String(r.parentUserId || '') === uid) ||
        (uEmail && String(r.parentEmail || '').trim().toLowerCase() === uEmail)
    );
  }
  return merged;
}

async function createTranscriptRequest(tenantId, actorUser, payload = {}) {
  const tid = parseInt(tenantId, 10) || 1;
  const purpose = String(payload.purpose || '').trim();
  const institutionName = String(payload.institutionName || '').trim();
  if (!purpose || !institutionName) {
    throw new AppError('Transcript purpose and recipient institution name are required.', 400);
  }

  const role = String(actorUser?.role || '').toUpperCase();
  const hasRawStudentId = payload.studentId !== undefined && payload.studentId !== null && String(payload.studentId).trim() !== '';
  let numericStudentId = hasRawStudentId ? parseInt(payload.studentId, 10) : null;
  if (hasRawStudentId && (!Number.isInteger(numericStudentId) || numericStudentId <= 0)) {
    throw new AppError('Valid numeric studentId is required for transcript requests.', 400);
  }

  let verifiedStudentName = String(payload.studentName || '').trim();
  let verifiedGrade = String(payload.studentGrade || '').trim();

  if (role === 'PARENT') {
    const parentIds = await resolveEffectiveParentIds(tid, actorUser?.id, actorUser);
    if (Number.isInteger(numericStudentId) && numericStudentId > 0) {
      const link = parentIds.length > 0
        ? await prisma.parentStudentLink.findFirst({
            where: { tenantId: tid, parentId: { in: parentIds }, studentId: numericStudentId },
            include: { student: { select: { id: true, firstName: true, lastName: true } } }
          })
        : null;
      if (!link) {
        throw new AppError('Access denied: Parents can only request academic transcripts for their own linked children.', 403);
      }
      verifiedStudentName = `${link.student.firstName} ${link.student.lastName}`.trim();
    } else {
      // Never let a parent omit studentId to forge a transcript request for an unlinked ward
      const firstLink = parentIds.length > 0
        ? await prisma.parentStudentLink.findFirst({
            where: { tenantId: tid, parentId: { in: parentIds } },
            include: { student: { select: { id: true, firstName: true, lastName: true } } }
          })
        : null;
      if (!firstLink) {
        throw new AppError('A linked student ward is required before requesting an official academic transcript.', 400);
      }
      numericStudentId = firstLink.student.id;
      verifiedStudentName = `${firstLink.student.firstName} ${firstLink.student.lastName}`.trim();
    }
  }

  const now = new Date().toISOString();
  const trackingNumber = `GBS-TRN-${Date.now().toString().slice(-6)}`;
  const record = {
    id: `TRN-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`,
    tenantId: tid,
    trackingNumber,
    parentUserId: actorUser?.id || null,
    parentName: `${actorUser?.firstName || ''} ${actorUser?.lastName || ''}`.trim() || actorUser?.email || 'Guardian',
    parentEmail: actorUser?.email || null,
    studentId: Number.isInteger(numericStudentId) && numericStudentId > 0 ? numericStudentId : null,
    studentName: verifiedStudentName || 'Registered Ward',
    studentGrade: verifiedGrade || 'Enrolled Class',
    purpose,
    institutionName,
    deliveryType: String(payload.deliveryType || 'DIGITAL_SEALED').trim().toUpperCase(),
    notes: String(payload.notes || '').trim(),
    status: 'PENDING_HEAD_OF_ACADEMICS_RELEASE',
    verificationSeal: null,
    releasedBy: null,
    releasedAt: null,
    requestedAt: now,
    createdAt: now,
    updatedAt: now
  };

  mutateParentOpsBucket(tid, (bucket, curr) => {
    bucket.transcriptRequests = [record, ...bucket.transcriptRequests].slice(0, 500);
    mirrorTranscriptToTeacherBucket(curr, String(tid), record);
  });

  await prisma.auditLog.create({
    data: {
      tenantId: tid,
      userId: actorUser?.id,
      module: 'PARENT_PORTAL',
      action: 'TRANSCRIPT_REQUEST_SUBMITTED',
      details: `Transcript request ${trackingNumber} submitted for ${record.studentName} (${purpose} -> ${institutionName})`
    }
  }).catch(() => { });

  return record;
}

async function releaseTranscriptRequest(tenantId, requestId, adminUser, payload = {}) {
  const tid = parseInt(tenantId, 10) || 1;
  const now = new Date().toISOString();
  let updated = null;
  mutateParentOpsBucket(tid, (bucket, curr) => {
    const idx = bucket.transcriptRequests.findIndex((r) => String(r.id) === String(requestId) || String(r.trackingNumber) === String(requestId));
    let base = idx !== -1 ? bucket.transcriptRequests[idx] : null;
    if (!base) {
      const tList = Array.isArray(curr?.teacherOpsByTenant?.[String(tid)]?.transcriptRequests)
        ? curr.teacherOpsByTenant[String(tid)].transcriptRequests
        : [];
      base = tList.find((r) => String(r.id) === String(requestId) || String(r.trackingNumber) === String(requestId)) || null;
    }
    if (!base) return;
    updated = {
      ...base,
      status: 'RELEASED_TO_PARENT',
      verificationSeal: String(payload.verificationSeal || `SEAL-GBS-${Date.now().toString(36).toUpperCase()}`),
      releasedBy: `${adminUser?.firstName || ''} ${adminUser?.lastName || ''}`.trim() || adminUser?.email || 'Academic Directorate',
      releasedAt: now,
      updatedAt: now
    };
    if (idx !== -1) bucket.transcriptRequests[idx] = updated;
    else bucket.transcriptRequests = [updated, ...bucket.transcriptRequests].slice(0, 500);
    mirrorTranscriptToTeacherBucket(curr, String(tid), updated);
  });
  if (!updated) {
    throw new AppError(`Transcript request ${requestId} not found.`, 404);
  }
  return updated;
}

/**
 * Cross-Device Parent Operations: Archived & Restored PTA Meetings (per user)
 */
async function getArchivedMeetings(tenantId, actorUser) {
  const tid = parseInt(tenantId, 10) || 1;
  const uid = String(actorUser?.id || '');
  if (!uid) return [];
  const store = readPersistentStore();
  const bucket = getParentOpsBucket(store, tid);
  return Array.isArray(bucket.archivedMeetingsByUser[uid]) ? bucket.archivedMeetingsByUser[uid] : [];
}

async function archiveMeeting(tenantId, actorUser, meetingId, payload = {}) {
  const tid = parseInt(tenantId, 10) || 1;
  const uid = String(actorUser?.id || '');
  const mid = String(meetingId || payload.id || '').trim();
  if (!uid || !mid) throw new AppError('Valid meetingId is required to archive a meeting.', 400);

  const now = new Date().toISOString();
  const entry = {
    id: mid,
    title: String(payload.title || 'Parent-Teacher Conference').trim(),
    platform: String(payload.platform || 'ZOOM').trim(),
    hostName: String(payload.hostName || 'Classroom Faculty').trim(),
    startTime: payload.startTime || now,
    durationMinutes: Number(payload.durationMinutes || 45),
    agenda: String(payload.agenda || '').trim(),
    meetingUrl: payload.meetingUrl || null,
    meetingId: payload.meetingId || null,
    passcode: payload.passcode || null,
    status: 'CONCLUDED_ARCHIVED',
    archivedAt: now
  };

  mutateParentOpsBucket(tid, (bucket) => {
    const curr = Array.isArray(bucket.archivedMeetingsByUser[uid]) ? bucket.archivedMeetingsByUser[uid] : [];
    bucket.archivedMeetingsByUser[uid] = [entry, ...curr.filter((m) => String(m.id) !== mid)].slice(0, 200);
  });

  return entry;
}

async function restoreArchivedMeeting(tenantId, actorUser, meetingId) {
  const tid = parseInt(tenantId, 10) || 1;
  const uid = String(actorUser?.id || '');
  const mid = String(meetingId || '').trim();
  if (!uid || !mid) throw new AppError('Valid meetingId is required.', 400);

  let restored = null;
  mutateParentOpsBucket(tid, (bucket) => {
    const curr = Array.isArray(bucket.archivedMeetingsByUser[uid]) ? bucket.archivedMeetingsByUser[uid] : [];
    restored = curr.find((m) => String(m.id) === mid) || null;
    bucket.archivedMeetingsByUser[uid] = curr.filter((m) => String(m.id) !== mid);
  });

  if (!restored) {
    throw new AppError(`Archived meeting ${mid} not found.`, 404);
  }
  return { ...restored, status: 'SCHEDULED', restoredAt: new Date().toISOString() };
}

/**
 * Cross-Device Parent Operations: Verified Campus Security Emergency Alert Dispatch
 */
async function dispatchEmergencyAlert(tenantId, actorUser, payload = {}) {
  const tid = parseInt(tenantId, 10) || 1;
  const hasLat = payload.latitude !== undefined && payload.latitude !== null && String(payload.latitude).trim() !== '';
  const hasLng = payload.longitude !== undefined && payload.longitude !== null && String(payload.longitude).trim() !== '';
  let lat = null;
  let lng = null;
  if (hasLat || hasLng) {
    lat = Number(payload.latitude);
    lng = Number(payload.longitude);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      throw new AppError('If provided, GPS latitude (-90..90) and longitude (-180..180) must be valid coordinates.', 400);
    }
  }
  const hasCoords = lat !== null && lng !== null;

  let verifiedStudentId = null;
  let verifiedStudentName = String(payload.studentName || '').trim() || null;
  const hasRawSid = payload.studentId !== undefined && payload.studentId !== null && String(payload.studentId).trim() !== '';
  if (hasRawSid) {
    const sid = parseInt(payload.studentId, 10);
    if (!Number.isInteger(sid) || sid <= 0) {
      throw new AppError('Valid numeric studentId is required when specifying a ward on an emergency alert.', 400);
    }
    if (String(actorUser?.role || '').toUpperCase() === 'PARENT') {
      const parentIds = await resolveEffectiveParentIds(tid, actorUser?.id, actorUser);
      const link = parentIds.length > 0
        ? await prisma.parentStudentLink.findFirst({
            where: { tenantId: tid, parentId: { in: parentIds }, studentId: sid },
            include: { student: { select: { firstName: true, lastName: true } } }
          })
        : null;
      if (!link) {
        throw new AppError('Access denied: Parents can only dispatch ward-specific security alerts for their own linked children.', 403);
      }
      verifiedStudentName = `${link.student.firstName} ${link.student.lastName}`.trim();
    }
    verifiedStudentId = sid;
  }

  const now = new Date().toISOString();
  const alert = {
    id: `EMG-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`,
    tenantId: tid,
    parentUserId: actorUser?.id || null,
    parentName: `${actorUser?.firstName || ''} ${actorUser?.lastName || ''}`.trim() || actorUser?.email || 'Parent Guardian',
    parentEmail: actorUser?.email || null,
    parentPhone: String(payload.phone || actorUser?.phone || '').trim() || null,
    studentId: verifiedStudentId,
    studentName: verifiedStudentName,
    latitude: hasCoords ? lat : null,
    longitude: hasCoords ? lng : null,
    address: String(payload.address || '').trim() || (hasCoords ? `GPS ${lat.toFixed(5)}, ${lng.toFixed(5)}` : 'Campus Security Alert (Location Pending)'),
    message: String(payload.message || 'Urgent Guardian Security & Handover Alert dispatched to Headmaster & Campus Security Command.').trim(),
    status: 'DISPATCHED',
    dispatchedAt: now
  };

  mutateParentOpsBucket(tid, (bucket) => {
    bucket.emergencyAlerts = [alert, ...bucket.emergencyAlerts].slice(0, 200);
  });

  await prisma.auditLog.create({
    data: {
      tenantId: tid,
      userId: actorUser?.id,
      module: 'EMERGENCY_LOCATOR',
      action: 'PARENT_SECURITY_ALERT_DISPATCHED',
      details: `Emergency alert ${alert.id} dispatched by ${alert.parentName}${hasCoords ? ` at (${lat.toFixed(5)}, ${lng.toFixed(5)})` : ''}.`
    }
  }).catch(() => { });

  return alert;
}

async function getEmergencyAlerts(tenantId, actorUser) {
  const tid = parseInt(tenantId, 10) || 1;
  const store = readPersistentStore();
  const bucket = getParentOpsBucket(store, tid);
  const role = String(actorUser?.role || '').toUpperCase();
  if (role === 'PARENT') {
    const uid = String(actorUser?.id || '');
    const uEmail = String(actorUser?.email || '').trim().toLowerCase();
    return bucket.emergencyAlerts.filter(
      (a) =>
        (uid && String(a.parentUserId || '') === uid) ||
        (uEmail && String(a.parentEmail || '').trim().toLowerCase() === uEmail)
    );
  }
  return bucket.emergencyAlerts;
}

module.exports = {
  linkParentStudent,
  getParentChildren,
  getChildOverview,
  searchEmergencyContact,
  getAllParentLinks,
  updateLiveLocation,
  getMyLiveLocation,
  getTranscriptRequests,
  createTranscriptRequest,
  releaseTranscriptRequest,
  getArchivedMeetings,
  archiveMeeting,
  restoreArchivedMeeting,
  dispatchEmergencyAlert,
  getEmergencyAlerts
};