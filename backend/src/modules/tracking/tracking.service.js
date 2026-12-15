'use strict';

const prisma = require('../../core/database/prisma.client');
const { AppError } = require('../../middleware/error.middleware');

async function resolveParentWardIds(tid, actorUser) {
  const parentIds = new Set();
  const pid = parseInt(actorUser?.id, 10);
  if (Number.isInteger(pid) && pid > 0) parentIds.add(pid);
  const email = String(actorUser?.email || '').trim().toLowerCase();
  if (email) {
    const dbParents = await prisma.user.findMany({
      where: { tenantId: tid, email: { equals: email, mode: 'insensitive' }, isDeleted: false },
      select: { id: true }
    }).catch(() => []);
    dbParents.forEach((p) => { if (Number.isInteger(Number(p.id))) parentIds.add(Number(p.id)); });
  }
  if (parentIds.size === 0) return [];
  const links = await prisma.parentStudentLink.findMany({
    where: { tenantId: tid, parentId: { in: Array.from(parentIds) } },
    select: { studentId: true }
  }).catch(() => []);
  return links.map((l) => Number(l.studentId)).filter((n) => Number.isInteger(n) && n > 0);
}

const updateStudentLocation = async (tenantId, payload = {}, actorUser = null) => {
  const tid = parseInt(tenantId, 10) || 1;
  const sid = parseInt(payload.studentId, 10);
  const lat = Number(payload.latitude);
  const lng = Number(payload.longitude);
  if (!Number.isInteger(sid) || sid <= 0) {
    throw new AppError('Valid positive numeric studentId is required.', 400);
  }
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new AppError('Valid numeric GPS latitude (-90..90) and longitude (-180..180) are required.', 400);
  }

  const role = String(actorUser?.role || '').trim().toUpperCase();
  if (role === 'STUDENT' && sid !== Number(actorUser?.id)) {
    throw new AppError('Access denied: Students can only update their own GPS location.', 403);
  }
  if (role === 'PARENT') {
    const wardIds = await resolveParentWardIds(tid, actorUser);
    if (!wardIds.includes(sid)) {
      throw new AppError('Access denied: Parents can only update GPS locations for their own linked children.', 403);
    }
  }

  const targetStudent = await prisma.user.findFirst({
    where: { id: sid, tenantId: tid, isDeleted: false },
    select: { id: true }
  });
  if (!targetStudent) {
    throw new AppError(`Student ID ${sid} was not found in your institution.`, 404);
  }

  const speedVal = payload.speed !== undefined && payload.speed !== null && Number.isFinite(Number(payload.speed))
    ? Math.max(0, Number(payload.speed))
    : 0.0;
  const batteryVal = payload.batteryPct !== undefined && payload.batteryPct !== null && Number.isFinite(Number(payload.batteryPct))
    ? Math.min(100, Math.max(0, parseInt(payload.batteryPct, 10)))
    : 100;

  return await prisma.studentLocation.create({
    data: {
      tenantId: tid,
      studentId: sid,
      latitude: lat,
      longitude: lng,
      speed: speedVal,
      batteryPct: batteryVal
    }
  });
};

const getLiveStudentLocations = async (tenantId, actorUser = null) => {
  const tid = parseInt(tenantId, 10) || 1;
  const role = String(actorUser?.role || '').trim().toUpperCase();
  const where = { tenantId: tid };

  if (role === 'STUDENT') {
    const selfId = parseInt(actorUser?.id, 10);
    if (!Number.isInteger(selfId) || selfId <= 0) return [];
    where.studentId = selfId;
  } else if (role === 'PARENT') {
    const wardIds = await resolveParentWardIds(tid, actorUser);
    if (wardIds.length === 0) return [];
    where.studentId = { in: wardIds };
  }

  return await prisma.studentLocation.findMany({
    where,
    orderBy: { updatedAt: 'desc' },
    take: 50
  });
};

const getGeofences = async (tenantId) => {
  const tid = parseInt(tenantId, 10) || 1;
  return await prisma.geofence.findMany({
    where: { tenantId: tid },
    orderBy: { id: 'desc' }
  });
};

const createGeofence = async (tenantId, data = {}) => {
  const tid = parseInt(tenantId, 10) || 1;
  const name = String(data.name || '').trim();
  const centerLat = Number(data.centerLat);
  const centerLng = Number(data.centerLng);
  const radiusMeters = data.radiusMeters !== undefined && data.radiusMeters !== null ? Number(data.radiusMeters) : 500;

  if (!name || name.length < 2) {
    throw new AppError('A valid geofence name is required.', 400);
  }
  if (!Number.isFinite(centerLat) || centerLat < -90 || centerLat > 90 || !Number.isFinite(centerLng) || centerLng < -180 || centerLng > 180) {
    throw new AppError('Valid numeric centerLat (-90..90) and centerLng (-180..180) are required.', 400);
  }
  if (!Number.isFinite(radiusMeters) || radiusMeters <= 0 || radiusMeters > 50000) {
    throw new AppError('Geofence radiusMeters must be a positive number up to 50000.', 400);
  }

  return await prisma.geofence.create({
    data: {
      tenantId: tid,
      name,
      centerLat,
      centerLng,
      radiusMeters
    }
  });
};

const locateEmergency = async (tenantId, query) => {
  const tid = parseInt(tenantId, 10) || 1;
  const searchTerm = String(query || '').trim();
  if (!searchTerm) {
    throw new AppError('A search query (student/guardian name, username, or email) is required.', 400);
  }

  // Strictly scoped to the authenticated caller's tenantId — zero cross-tenant leakage
  const user = await prisma.user.findFirst({
    where: {
      tenantId: tid,
      isDeleted: false,
      OR: [
        { email: { contains: searchTerm, mode: 'insensitive' } },
        { firstName: { contains: searchTerm, mode: 'insensitive' } },
        { lastName: { contains: searchTerm, mode: 'insensitive' } },
        { username: { contains: searchTerm, mode: 'insensitive' } }
      ]
    },
    select: {
      id: true,
      tenantId: true,
      firstName: true,
      lastName: true,
      email: true,
      role: true,
      tenant: { select: { id: true, name: true } }
    }
  });

  if (!user) {
    throw new AppError(`No matching institutional record found for "${searchTerm}" in your school.`, 404);
  }

  const [location, branch, parentLink] = await Promise.all([
    prisma.studentLocation.findFirst({
      where: { tenantId: tid, studentId: user.id },
      orderBy: { updatedAt: 'desc' }
    }),
    prisma.tenantLocation.findFirst({
      where: { tenantId: tid }
    }),
    prisma.parentStudentLink.findFirst({
      where: { tenantId: tid, OR: [{ studentId: user.id }, { parentId: user.id }] },
      include: {
        parent: { select: { id: true, firstName: true, lastName: true, email: true } },
        student: { select: { id: true, firstName: true, lastName: true } }
      }
    })
  ]);

  const finalLat = location?.latitude ?? parentLink?.latitude ?? branch?.latitude ?? null;
  const finalLng = location?.longitude ?? parentLink?.longitude ?? branch?.longitude ?? null;

  return {
    query: searchTerm,
    matchedGuardian: parentLink?.parent
      ? {
          id: parentLink.parent.id,
          name: `${parentLink.parent.firstName || ''} ${parentLink.parent.lastName || ''}`.trim() || parentLink.parent.email,
          role: parentLink.relationship || 'PARENT',
          email: parentLink.parent.email,
          phone: parentLink.emergencyPhone || null
        }
      : {
          id: user.id,
          name: `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email,
          role: user.role,
          email: user.email,
          phone: null
        },
    matchedStudent: parentLink?.student
      ? {
          id: parentLink.student.id,
          name: `${parentLink.student.firstName || ''} ${parentLink.student.lastName || ''}`.trim(),
          schoolBranch: branch?.branchName || user.tenant?.name || 'Registered Campus',
          coordinates: finalLat !== null && finalLng !== null ? { latitude: finalLat, longitude: finalLng } : null,
          batteryPct: location?.batteryPct ?? null,
          lastDetected: location?.updatedAt || null
        }
      : {
          id: user.id,
          name: `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email,
          schoolBranch: branch?.branchName || user.tenant?.name || 'Registered Campus',
          coordinates: finalLat !== null && finalLng !== null ? { latitude: finalLat, longitude: finalLng } : null,
          batteryPct: location?.batteryPct ?? null,
          lastDetected: location?.updatedAt || null
        },
    emergencyAction: {
      status: finalLat !== null && finalLng !== null ? 'GPS_COORDINATES_AVAILABLE' : 'REGISTERED_RECORD_FOUND',
      smsAlertSent: false
    }
  };
};

const getTenantPins = async (tenantId) => {
  const tid = tenantId ? parseInt(tenantId, 10) : null;
  return await prisma.tenantLocation.findMany({
    where: Number.isInteger(tid) && tid > 0 ? { tenantId: tid } : undefined,
    orderBy: { id: 'asc' }
  });
};

module.exports = {
  updateStudentLocation,
  getLiveStudentLocations,
  getGeofences,
  createGeofence,
  locateEmergency,
  getTenantPins
};
