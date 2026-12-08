'use strict';

const prisma = require('../database/prisma.client');

/**
 * GBS Real-Time Online Presence Registry
 * -------------------------------------
 * Tracks real verified online presence (HTTP heartbeats & WebSocket connections)
 * so any authenticated user can verify which institution members OR the System Developer
 * Support Desk are currently ONLINE vs OFFLINE.
 *
 * Strictly Confidential:
 *   - Developer entry ONLY exposes safe online/offline status ("System Developer (Support Desk)").
 *   - NEVER exposes Developer email, phone, IP address, PIN, actions, or activity logs.
 *   - Institutional roster is strictly isolated per authenticated tenantId and strips private fields.
 */

const ONLINE_TTL_MS = 90 * 1000; // 90 seconds recent heartbeat window

const ROLE_LABELS = {
  SUPER_ADMIN: 'Headmaster / Chancellor',
  ADMIN: 'Headmaster / Principal',
  HEADMASTER: 'Headmaster',
  PRINCIPAL: 'Principal',
  CHANCELLOR: 'Chancellor',
  TEACHER: 'Teacher / Lecturer',
  SECRETARY: 'School Secretary',
  ACCOUNTANT: 'Accountant / Bursar',
  HR: 'Human Resources',
  STAFF: 'Campus Staff',
  CLINIC_DOCTOR: 'School Doctor',
  MEDICAL_DOCTOR: 'School Doctor',
  CLINIC_NURSE: 'School Nurse',
  NURSE: 'School Nurse',
  CLINIC: 'School Clinic Officer',
  STUDENT: 'Student',
  PARENT: 'Parent / Guardian',
  GUARDIAN: 'Parent / Guardian',
  ALUMNI: 'Alumni Member',
  DEVELOPER: 'System Developer (Support Desk)'
};

const activeHttpUsers = new Map(); // key -> { userId, tenantId, role, displayName, lastSeenAt }
const developerSupportSockets = new Set();
let developerLastHttpAt = 0;

function formatRoleLabel(role) {
  const r = String(role || 'USER').toUpperCase();
  return ROLE_LABELS[r] || r;
}

function getPresenceKey(tenantId, userId) {
  return `${Number(tenantId) || 1}:${String(userId)}`;
}

function pruneStalePresence() {
  const cutoff = Date.now() - ONLINE_TTL_MS * 4;
  for (const [key, entry] of activeHttpUsers.entries()) {
    if (!entry || (entry.lastSeenAt < cutoff && (!entry.socketIds || entry.socketIds.size === 0))) {
      activeHttpUsers.delete(key);
    }
  }
}

function markHttpActive(user) {
  if (!user) return;
  const role = String(user.role || '').trim().toUpperCase();
  const now = Date.now();

  if (role === 'DEVELOPER') {
    developerLastHttpAt = now;
    return;
  }

  const tid = parseInt(user.tenantId, 10) || 1;
  const uid = String(user.id || '').trim();
  if (!uid) return;

  const key = getPresenceKey(tid, uid);
  const existing = activeHttpUsers.get(key) || { socketIds: new Set() };
  const displayName = `${user.firstName || ''} ${user.lastName || ''}`.trim() || formatRoleLabel(role);

  activeHttpUsers.set(key, {
    userId: Number(user.id) || uid,
    tenantId: tid,
    role,
    displayName,
    lastSeenAt: now,
    socketIds: existing.socketIds instanceof Set ? existing.socketIds : new Set()
  });

  if (activeHttpUsers.size > 4000) pruneStalePresence();
}

function markSocketOnline({ userId, tenantId, role, displayName, socketId }) {
  if (!socketId) return;
  const r = String(role || '').trim().toUpperCase();
  const now = Date.now();

  if (r === 'DEVELOPER') {
    developerSupportSockets.add(socketId);
    developerLastHttpAt = now;
    return;
  }

  const tid = parseInt(tenantId, 10) || 1;
  const uid = String(userId || '').trim();
  if (!uid) return;

  const key = getPresenceKey(tid, uid);
  const existing = activeHttpUsers.get(key) || { socketIds: new Set() };
  const socketIds = existing.socketIds instanceof Set ? existing.socketIds : new Set();
  socketIds.add(socketId);

  activeHttpUsers.set(key, {
    userId: Number(userId) || uid,
    tenantId: tid,
    role: r || 'MEMBER',
    displayName: String(displayName || '').trim() || existing.displayName || formatRoleLabel(r),
    lastSeenAt: now,
    socketIds
  });
}

function markSocketDisconnected(socketId) {
  if (!socketId) return;
  developerSupportSockets.delete(socketId);
  for (const [, entry] of activeHttpUsers.entries()) {
    if (entry.socketIds && entry.socketIds.has(socketId)) {
      entry.socketIds.delete(socketId);
    }
  }
}

function markExplicitOffline(user) {
  if (!user) return;
  const role = String(user.role || '').trim().toUpperCase();
  if (role === 'DEVELOPER') {
    developerLastHttpAt = 0;
    developerSupportSockets.clear();
    return;
  }
  const tid = parseInt(user.tenantId, 10) || 1;
  const uid = String(user.id || '').trim();
  if (!uid) return;
  activeHttpUsers.delete(getPresenceKey(tid, uid));
}

function isDeveloperCurrentlyOnline() {
  const now = Date.now();
  return developerSupportSockets.size > 0 || (developerLastHttpAt > 0 && now - developerLastHttpAt <= ONLINE_TTL_MS);
}

function getDeveloperPresenceObject() {
  const now = Date.now();
  const devOnline = isDeveloperCurrentlyOnline();
  const secondsAgo = developerLastHttpAt > 0 ? Math.max(0, Math.round((now - developerLastHttpAt) / 1000)) : null;

  return {
    key: 'SYSTEM_DEVELOPER_SUPPORT',
    displayName: 'System Developer (Support Desk)',
    role: 'DEVELOPER',
    roleLabel: 'System Developer (Support Desk)',
    isDeveloperSupport: true,
    isOnline: devOnline,
    status: devOnline ? 'ONLINE' : 'OFFLINE',
    lastSeenSecondsAgo: devOnline ? (secondsAgo ?? 0) : null,
    confidentialityNote: 'Online availability verification only — internal developer operations and audit logs remain strictly confidential.'
  };
}

async function getTenantPresenceSnapshot(tenantId, callerUser = null) {
  pruneStalePresence();
  const now = Date.now();
  const callerRole = String(callerUser?.role || '').toUpperCase();
  const isDev = callerRole === 'DEVELOPER';
  const tid = parseInt(tenantId || callerUser?.tenantId || 1, 10) || 1;

  // Query active school directory cleanly without selecting emails, phones, or passwords
  const dbUsers = await prisma.user.findMany({
    where: {
      ...(isDev ? {} : { tenantId: tid }),
      isDeleted: false,
      isActive: true
    },
    select: {
      id: true,
      tenantId: true,
      firstName: true,
      lastName: true,
      role: true,
      lastLoginAt: true
    },
    orderBy: [{ role: 'asc' }, { firstName: 'asc' }],
    take: isDev ? 300 : 200
  }).catch(() => []);

  const combined = new Map();

  for (const u of dbUsers) {
    if (String(u.role || '').toUpperCase() === 'DEVELOPER') continue;
    const key = getPresenceKey(u.tenantId, u.id);
    const live = activeHttpUsers.get(key);
    const socketActive = Boolean(live?.socketIds && live.socketIds.size > 0);
    const httpActive = Boolean(live && now - live.lastSeenAt <= ONLINE_TTL_MS);
    const isOnline = socketActive || httpActive;
    const roleUpper = String(u.role || 'USER').toUpperCase();
    const displayName = `${u.firstName || ''} ${u.lastName || ''}`.trim() || formatRoleLabel(roleUpper);

    combined.set(key, {
      id: u.id,
      tenantId: isDev ? u.tenantId : tid,
      displayName,
      role: roleUpper,
      roleLabel: formatRoleLabel(roleUpper),
      isOnline,
      status: isOnline ? 'ONLINE' : 'OFFLINE',
      isSelf: callerUser ? Number(callerUser.id) === Number(u.id) && Number(callerUser.tenantId || 1) === Number(u.tenantId) : false,
      lastSeenSecondsAgo: live ? Math.max(0, Math.round((now - live.lastSeenAt) / 1000)) : null
    });
  }

  // Also include any virtual/builtin active users who sent heartbeats
  for (const [key, live] of activeHttpUsers.entries()) {
    if (!isDev && Number(live.tenantId) !== tid) continue;
    if (combined.has(key)) continue;
    const socketActive = Boolean(live.socketIds && live.socketIds.size > 0);
    const httpActive = now - live.lastSeenAt <= ONLINE_TTL_MS;
    const isOnline = socketActive || httpActive;
    if (!isOnline) continue;

    combined.set(key, {
      id: live.userId,
      tenantId: isDev ? live.tenantId : tid,
      displayName: live.displayName || formatRoleLabel(live.role),
      role: live.role,
      roleLabel: formatRoleLabel(live.role),
      isOnline: true,
      status: 'ONLINE',
      isSelf: callerUser ? String(callerUser.id) === String(live.userId) && Number(callerUser.tenantId || 1) === Number(live.tenantId) : false,
      lastSeenSecondsAgo: Math.max(0, Math.round((now - live.lastSeenAt) / 1000))
    });
  }

  const allUsers = Array.from(combined.values()).sort((a, b) => {
    if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
    if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
    return String(a.displayName).localeCompare(String(b.displayName));
  });

  const onlineUsers = allUsers.filter((u) => u.isOnline);
  const developerPresence = getDeveloperPresenceObject();

  return {
    tenantId: isDev ? null : tid,
    developerPresence,
    onlineUsersCount: onlineUsers.length + (developerPresence.isOnline ? 1 : 0),
    schoolOnlineCount: onlineUsers.length,
    totalRosterCount: allUsers.length,
    onlineUsers,
    directory: allUsers,
    checkedAt: new Date().toISOString()
  };
}

module.exports = {
  markHttpActive,
  markSocketOnline,
  markSocketDisconnected,
  markExplicitOffline,
  isDeveloperCurrentlyOnline,
  getDeveloperPresenceObject,
  getTenantPresenceSnapshot
};
