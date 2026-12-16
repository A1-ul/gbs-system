const fs = require('fs');
const path = require('path');
const prisma = require('../../core/database/prisma.client');
const { AppError } = require('../../middleware/error.middleware');
const {
  readPersistentStore,
  writePersistentStore
} = require('../../core/database/persistentStore');

const CCTV_RECORDINGS_DIR = path.resolve(__dirname, '../../../data/cctv_recordings');

function ensureRecordingsDir() {
  if (!fs.existsSync(CCTV_RECORDINGS_DIR)) {
    fs.mkdirSync(CCTV_RECORDINGS_DIR, { recursive: true });
  }
}

function normalizeTenant(val) {
  const n = parseInt(val || 1, 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

function resolveExtensionFromMime(mimeType = 'video/webm') {
  const m = String(mimeType || '').toLowerCase();
  if (m.includes('mp4')) return 'mp4';
  if (m.includes('ogg')) return 'ogv';
  if (m.includes('quicktime') || m.includes('mov')) return 'mov';
  return 'webm';
}

const VALID_CAMERA_STATUSES = ['ONLINE', 'RECORDING', 'MAINTENANCE', 'OFFLINE'];
const VALID_GATE_EVENT_TYPES = ['ACCESS_GRANTED', 'ACCESS_DENIED', 'INTRUSION_ALERT', 'TAILGATING_ALERT', 'VISITOR_SCAN'];
const ALLOWED_VIDEO_MIMES = new Set(['video/webm', 'video/mp4', 'video/ogg', 'video/quicktime', 'video/x-matroska']);

function parsePositiveInt(raw, label = 'ID') {
  const s = String(raw ?? '').trim();
  if (!/^\d+$/.test(s)) {
    throw new AppError(`${label} must be a valid positive integer.`, 400);
  }
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n <= 0) {
    throw new AppError(`${label} must be a valid positive integer.`, 400);
  }
  return n;
}

async function assertCctvDatabaseOnline() {
  const online = typeof prisma.isPostgresOnline === 'function' ? await prisma.isPostgresOnline() : true;
  if (!online) {
    throw new AppError('CCTV live camera telemetry requires an active PostgreSQL database connection.', 503);
  }
}

class CCTVService {
  async getStreams(tenantId = 1) {
    await assertCctvDatabaseOnline();
    const streams = await prisma.$queryRawUnsafe(`
      SELECT * FROM cctv_streams
      WHERE tenant_id = $1
      ORDER BY camera_code ASC
    `, tenantId);
    return streams;
  }

  async getStreamById(id, tenantId = 1) {
    const streamId = parsePositiveInt(id, 'Camera stream ID');
    await assertCctvDatabaseOnline();
    const streams = await prisma.$queryRawUnsafe(`
      SELECT * FROM cctv_streams
      WHERE id = $1 AND tenant_id = $2
    `, streamId, tenantId);
    if (!streams || streams.length === 0) {
      throw new AppError(`CCTV camera stream ID ${streamId} not found.`, 404);
    }
    return streams[0];
  }

  async createStream(tenantId = 1, data = {}) {
    const status = String(data.status || 'ONLINE').trim().toUpperCase();
    if (!VALID_CAMERA_STATUSES.includes(status)) {
      throw new AppError(`Invalid camera status: ${data.status}. Allowed: ${VALID_CAMERA_STATUSES.join(', ')}`, 400);
    }
    if (data.cameraName !== undefined && String(data.cameraName).trim().length < 2) {
      throw new AppError('Camera name must be at least 2 characters.', 400);
    }
    await assertCctvDatabaseOnline();
    const cameraCode = String(data.cameraCode || `CAM-SEC-${Math.floor(100 + Math.random() * 900)}`).trim();
    const cameraName = String(data.cameraName || 'Perimeter Security Camera').trim();
    const location = String(data.location || 'Main Campus Gate').trim();
    const streamUrl = String(data.streamUrl || `rtsp://stream.gbs-system.edu/live/${cameraCode.toLowerCase()}`).trim();
    const resolution = String(data.resolution || '1080p 60FPS').trim();
    const ipAddress = String(data.ipAddress || '192.168.10.200').trim();

    const result = await prisma.$queryRawUnsafe(`
      INSERT INTO cctv_streams (
        tenant_id, camera_code, camera_name, location, stream_url, rtsp_endpoint,
        resolution, status, ip_address, ai_detection_enabled, created_at
      ) VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8, true, NOW())
      RETURNING *
    `, tenantId, cameraCode, cameraName, location, streamUrl, resolution, status, ipAddress);

    return result[0];
  }

  async updateStreamStatus(id, tenantId = 1, status = '') {
    const streamId = parsePositiveInt(id, 'Camera stream ID');
    const s = String(status || '').trim().toUpperCase();
    if (!VALID_CAMERA_STATUSES.includes(s)) {
      throw new AppError(`Invalid camera status: ${status || '(empty)'}. Allowed: ${VALID_CAMERA_STATUSES.join(', ')}`, 400);
    }
    await assertCctvDatabaseOnline();

    const updated = await prisma.$queryRawUnsafe(`
      UPDATE cctv_streams
      SET status = $1
      WHERE id = $2 AND tenant_id = $3
      RETURNING *
    `, s, streamId, tenantId);

    if (!updated || updated.length === 0) {
      throw new AppError(`CCTV camera ID ${streamId} not found.`, 404);
    }
    return updated[0];
  }

  async getGateEvents(tenantId = 1, filters = {}) {
    await assertCctvDatabaseOnline();
    let query = `
      SELECT e.*, c.camera_name, c.camera_code
      FROM security_gate_events e
      LEFT JOIN cctv_streams c ON e.camera_id = c.id
      WHERE e.tenant_id = $1
    `;
    const params = [tenantId];
    let pIdx = 2;

    if (filters.eventType) {
      query += ` AND e.event_type = $${pIdx}`;
      params.push(String(filters.eventType).toUpperCase());
      pIdx++;
    }
    if (filters.isFlagged !== undefined) {
      query += ` AND e.is_flagged = $${pIdx}`;
      params.push(filters.isFlagged === 'true' || filters.isFlagged === true);
      pIdx++;
    }

    query += ` ORDER BY e.timestamp DESC LIMIT 50`;
    const events = await prisma.$queryRawUnsafe(query, ...params);
    return events;
  }

  async recordGateEvent(tenantId = 1, data = {}) {
    const eventType = String(data.eventType || 'ACCESS_GRANTED').trim().toUpperCase();
    if (!VALID_GATE_EVENT_TYPES.includes(eventType)) {
      throw new AppError(`Invalid gate eventType: ${eventType}. Allowed: ${VALID_GATE_EVENT_TYPES.join(', ')}`, 400);
    }
    const cameraId = data.cameraId !== undefined && data.cameraId !== null && String(data.cameraId).trim() !== ''
      ? parsePositiveInt(data.cameraId, 'cameraId')
      : 1;
    const matchConfidence = data.matchConfidence !== undefined ? Number(data.matchConfidence) : 98.5;
    const livenessScore = data.livenessScore !== undefined ? Number(data.livenessScore) : 99.0;
    if (!Number.isFinite(matchConfidence) || matchConfidence < 0 || matchConfidence > 100) {
      throw new AppError('matchConfidence must be a number between 0 and 100.', 400);
    }
    if (!Number.isFinite(livenessScore) || livenessScore < 0 || livenessScore > 100) {
      throw new AppError('livenessScore must be a number between 0 and 100.', 400);
    }
    await assertCctvDatabaseOnline();

    const eventId = `SGE-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const personName = String(data.personName || 'Visitor Scan').trim();
    const personRole = String(data.personRole || 'STUDENT').trim().toUpperCase();
    const gateLocation = String(data.gateLocation || 'Main Campus Gate').trim();
    const isFlagged = eventType === 'INTRUSION_ALERT' || eventType === 'ACCESS_DENIED' || data.isFlagged === true;

    const result = await prisma.$queryRawUnsafe(`
      INSERT INTO security_gate_events (
        tenant_id, event_id, camera_id, person_name, person_role,
        event_type, gate_location, gate_name, match_confidence, liveness_score,
        snapshot_url, is_flagged, timestamp
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, $9, $10, $11, NOW())
      RETURNING *
    `, tenantId, eventId, cameraId, personName, personRole, eventType, gateLocation, matchConfidence, livenessScore, data.snapshotUrl || null, isFlagged);

    // Audit log if flagged
    if (isFlagged) {
      try {
        await prisma.auditLog.create({
          data: {
            tenantId,
            action: 'SECURITY_GATE_BREACH_ALERT',
            module: 'SECURITY',
            details: `Gate security breach at ${gateLocation} by ${personName} (${eventType})`
          }
        });
      } catch (_) {}
    }

    return result[0];
  }

  async toggleFlagEvent(id, tenantId = 1) {
    const eventRowId = parsePositiveInt(id, 'Security event ID');
    await assertCctvDatabaseOnline();
    const result = await prisma.$queryRawUnsafe(`
      UPDATE security_gate_events
      SET is_flagged = NOT is_flagged
      WHERE id = $1 AND tenant_id = $2
      RETURNING *
    `, eventRowId, tenantId);

    if (!result || result.length === 0) {
      throw new AppError(`Security event ID ${eventRowId} not found.`, 404);
    }
    return result[0];
  }

  async getStats(tenantId = 1) {
    await assertCctvDatabaseOnline();
    const camStats = await prisma.$queryRawUnsafe(`
      SELECT 
        COUNT(*)::int AS total_cameras,
        COUNT(CASE WHEN status = 'ONLINE' OR status = 'RECORDING' THEN 1 END)::int AS online_cameras,
        COUNT(CASE WHEN status = 'MAINTENANCE' THEN 1 END)::int AS maintenance_cameras
      FROM cctv_streams
      WHERE tenant_id = $1
    `, tenantId);

    const eventStats = await prisma.$queryRawUnsafe(`
      SELECT 
        COUNT(*)::int AS total_events,
        COUNT(CASE WHEN event_type = 'ACCESS_GRANTED' THEN 1 END)::int AS access_granted,
        COUNT(CASE WHEN event_type = 'ACCESS_DENIED' THEN 1 END)::int AS access_denied,
        COUNT(CASE WHEN is_flagged = true THEN 1 END)::int AS flagged_incidents,
        COALESCE(AVG(liveness_score), 0)::float AS avg_liveness_score
      FROM security_gate_events
      WHERE tenant_id = $1
    `, tenantId);

    return {
      cameras: camStats[0] || { total_cameras: 0, online_cameras: 0, maintenance_cameras: 0 },
      events: eventStats[0] || { total_events: 0, access_granted: 0, access_denied: 0, flagged_incidents: 0, avg_liveness_score: 0 }
    };
  }

  getRecordings(tenantId = 1) {
    const tid = normalizeTenant(tenantId);
    const store = readPersistentStore();
    const list = (Array.isArray(store.cctvRecordings) ? store.cctvRecordings : [])
      .filter((r) => normalizeTenant(r.tenantId) === tid)
      .sort((a, b) => new Date(b.savedAt || b.createdAt || 0).getTime() - new Date(a.savedAt || a.createdAt || 0).getTime());
    return list;
  }

  saveRecording(tenantId = 1, user = null, data = {}) {
    const tid = normalizeTenant(tenantId);
    const cameraCode = String(data.cameraCode || 'CAM-01').trim();
    const cameraName = String(data.cameraName || 'Campus CCTV Camera').trim();
    const location = String(data.location || 'Main Campus Perimeter').trim();
    const captureMode = String(data.captureMode || 'HARDWARE_OPTICAL_CAMERA').trim().toUpperCase();
    const durationSeconds = Math.max(0, Math.round(Number(data.durationSeconds || 0)));
    const rawMedia = String(data.videoDataUrl || data.videoBase64 || '').trim();

    if (!rawMedia) {
      throw new AppError('Recorded video footage payload is required to save CCTV footage.', 400);
    }

    let mimeType = String(data.mimeType || 'video/webm').split(';')[0].trim().toLowerCase() || 'video/webm';
    let base64Body = rawMedia;
    const dataUrlMatch = rawMedia.match(/^data:([^;]+)(?:;[^,]+)*;base64,(.+)$/i);
    if (dataUrlMatch) {
      mimeType = String(dataUrlMatch[1] || mimeType).trim().toLowerCase();
      base64Body = dataUrlMatch[2];
    }
    if (!ALLOWED_VIDEO_MIMES.has(mimeType)) {
      throw new AppError(`Unsupported CCTV video media type '${mimeType}'. Allowed: video/webm, video/mp4, video/ogg, video/quicktime.`, 400);
    }

    const buffer = Buffer.from(base64Body, 'base64');
    if (!buffer || buffer.length === 0) {
      throw new AppError('Recorded CCTV video footage could not be decoded.', 400);
    }
    // Cap individual saved clip at 40 MB to protect disk & API memory
    if (buffer.length > 40 * 1024 * 1024) {
      throw new AppError('Recorded footage exceeds the 40 MB single-clip upload limit.', 413);
    }

    const id = `cctv_rec_${tid}_${Date.now()}_${Math.floor(100 + Math.random() * 899)}`;
    const ext = resolveExtensionFromMime(mimeType);
    const fileName = `${id}.${ext}`;
    ensureRecordingsDir();
    const filePath = path.join(CCTV_RECORDINGS_DIR, fileName);
    fs.writeFileSync(filePath, buffer);

    const nowIso = new Date().toISOString();
    const recorderName = `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.email || 'Headmaster / Security Operator';
    const title = String(data.title || `${cameraCode} — ${cameraName} (${new Date().toLocaleString()})`).trim();

    const record = {
      id,
      tenantId: tid,
      cameraCode,
      cameraName,
      location,
      captureMode,
      title,
      notes: String(data.notes || '').trim(),
      mimeType,
      fileExtension: ext,
      fileName,
      fileSizeBytes: buffer.length,
      durationSeconds,
      startedAt: data.startedAt || nowIso,
      endedAt: data.endedAt || nowIso,
      savedAt: nowIso,
      recordedBy: recorderName,
      recordedByEmail: user?.email || null,
      recordedByRole: String(user?.role || 'ADMIN').toUpperCase(),
      hasMediaFile: true,
      mediaEndpoint: `/api/v1/cctv/recordings/${id}/media`
    };

    writePersistentStore((curr) => ({
      ...curr,
      cctvRecordings: [record, ...(curr.cctvRecordings || [])].slice(0, 300)
    }));

    return record;
  }

  getRecordingMediaFile(recordingId, tenantId = 1, isDeveloper = false) {
    const tid = normalizeTenant(tenantId);
    const store = readPersistentStore();
    const record = (store.cctvRecordings || []).find((r) => String(r.id) === String(recordingId));
    if (!record) {
      throw new AppError(`CCTV recording '${recordingId}' was not found.`, 404);
    }
    if (!isDeveloper && normalizeTenant(record.tenantId) !== tid) {
      throw new AppError('Access denied: You can only view CCTV recordings belonging to your own institution.', 403);
    }

    const safeFileName = path.basename(String(record.fileName || ''));
    const filePath = path.join(CCTV_RECORDINGS_DIR, safeFileName);
    if (!safeFileName || !fs.existsSync(filePath)) {
      throw new AppError('CCTV video media file is no longer available on disk.', 404);
    }

    return { record, filePath };
  }

  deleteRecording(recordingId, tenantId = 1, isDeveloper = false) {
    const tid = normalizeTenant(tenantId);
    const store = readPersistentStore();
    const record = (store.cctvRecordings || []).find((r) => String(r.id) === String(recordingId));
    if (!record) {
      throw new AppError(`CCTV recording '${recordingId}' was not found.`, 404);
    }
    if (!isDeveloper && normalizeTenant(record.tenantId) !== tid) {
      throw new AppError('Access denied: You can only delete CCTV recordings belonging to your own institution.', 403);
    }

    try {
      const safeFileName = path.basename(String(record.fileName || ''));
      const filePath = path.join(CCTV_RECORDINGS_DIR, safeFileName);
      if (safeFileName && fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch { }

    writePersistentStore((curr) => ({
      ...curr,
      cctvRecordings: (curr.cctvRecordings || []).filter((r) => String(r.id) !== String(recordingId))
    }));

    return { deleted: true, id: recordingId };
  }
}

module.exports = new CCTVService();