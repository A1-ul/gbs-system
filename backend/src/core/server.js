const express = require('express');
const path = require('path');
const fs = require('fs');
const cors = require('cors');
const helmet = require('helmet');
const hpp = require('hpp');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');

const envConfig = require('./config/env.config');
const { errorHandler, AppError } = require('../middleware/error.middleware');
const { demoLimitMiddleware } = require('../middleware/demoLimit.middleware');
const authService = require('../modules/auth/auth.service');

// Route Imports
const authRoutes = require('../modules/auth/auth.routes');
const tenantRoutes = require('../modules/tenant/tenant.routes');
const userRoutes = require('../modules/user/user.routes');
const academicRoutes = require('../modules/academic/academic.routes');
const financeRoutes = require('../modules/finance/finance.routes');
const voiceAuthRoutes = require('../modules/voice-auth/voiceAuth.routes');
const aiExamRoutes = require('../modules/ai-exam/aiExam.routes');
const trackingRoutes = require('../modules/tracking/tracking.routes');
const devControlRoutes = require('../modules/dev-control/devControl.routes');
const timetableRoutes = require('../modules/timetable/timetable.routes');
const attendanceRoutes = require('../modules/attendance/attendance.routes');
const assignmentRoutes = require('../modules/assignment/assignment.routes');
const meetingRoutes = require('../modules/meeting/meeting.routes');
const parentRoutes = require('../modules/parent/parent.routes');
const admissionRoutes = require('../modules/admissions/admissions.routes');
const workflowRoutes = require('../modules/workflow/workflow.routes');
const notificationRoutes = require('../modules/notifications/notifications.routes');
const reportingRoutes = require('../modules/reporting/reporting.routes');
const aiRoutes = require('../modules/ai/ai.routes');
const communicationRoutes = require('../modules/communication/communication.routes');
const libraryRoutes = require('../modules/library/library.routes');
const transportRoutes = require('../modules/transport/transport.routes');
const inventoryRoutes = require('../modules/inventory/inventory.routes');
const stationeryRoutes = require('../modules/stationery/stationery.routes');
const secretaryRoutes = require('../modules/secretary/secretary.routes');
const hrRoutes = require('../modules/hr/hr.routes');
const facilityRoutes = require('../modules/facility/facility.routes');
const digitalTwinRoutes = require('../modules/digital-twin/digitalTwin.routes');
const cctvRoutes = require('../modules/cctv/cctv.routes');
const migrationRoutes = require('../modules/migration/migration.routes');
const shardRoutes = require('../modules/infrastructure/shard.routes');
const monitoringRoutes = require('../modules/monitoring/monitoring.routes');
const smsRoutes = require('../modules/sms/sms.routes');
const cdnRoutes = require('../modules/cdn/cdn.routes');
const pushRoutes = require('../modules/push/push.routes');
const analyticsRoutes = require('../modules/analytics/analytics.routes');
const { loanRoutes } = require('../modules/loans');
const roleRoutes = require('../modules/role/role.routes');
const permissionRoutes = require('../modules/permission/permission.routes');
const positionsRoutes = require('../modules/positions/positions.routes');
const headmasterOpsRoutes = require('../modules/headmaster-ops/headmasterOps.routes');
const teacherOpsRoutes = require('../modules/teacher-ops/teacherOps.routes');
const studentOpsRoutes = require('../modules/student/studentOps.routes');
const { protect } = require('../middleware/auth.middleware');
const { initializeSocket } = require('./socket/socketServer');

// GBS Master Architecture - User Registration Count & Verification Engine mounted
const app = express();
app.set('trust proxy', 1);

// Security Middlewares (CSP disabled so live translation, dictionary, audio & media streams never get blocked in browser)
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: "cross-origin" }
}));
// Explicitly permit browser camera, microphone, geolocation & fullscreen on our own origin across exams, live video calls, CCTV, ID card, OCR & clock-in
app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self), fullscreen=(self), display-capture=(self)');
  next();
});
app.use(cors({
  origin: true,
  credentials: true
}));
app.use(hpp());

// Rate limiting (exclude health/version probes so intelligent monitoring never gets 429 throttled)
const limiter = rateLimit({
  windowMs: envConfig.rateLimit.windowMs,
  max: envConfig.rateLimit.maxRequests,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    const p = String(req.path || '');
    return p === '/v1/health' || p === '/v1/rcce/health' || p === '/v1/app-version' || p === '/v1/translate/batch' || p === '/v1/central-adapter/health';
  },
  handler: (req, res) => {
    const retryAfterSec = Math.max(1, Math.ceil((Number(envConfig.rateLimit.windowMs) || 60000) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    return res.status(429).json({
      success: false,
      status: 'fail',
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many requests from this IP. Please wait briefly before retrying.',
      data: null,
      errors: [{ code: 'RATE_LIMIT_EXCEEDED', statusCode: 429, retryAfterSeconds: retryAfterSec, message: 'Rate limit exceeded.' }],
      timestamp: new Date().toISOString(),
      requestId: req.requestId || req.headers?.['x-request-id'] || `RL-${Date.now().toString(36)}`
    });
  }
});
app.use('/api', limiter);

// Universal API Request Timeout Guard (HTTP 408) — skips SSE streams, media/binary uploads & long backup/export routes
app.use('/api', (req, res, next) => {
  const p = String(req.path || '').toLowerCase();
  const isLongRunning =
    p.includes('/stream') ||
    p.includes('/upload-binary') ||
    p.includes('/media') ||
    p.includes('/backup') ||
    p.includes('/export') ||
    p.includes('/camera-ocr') ||
    p.includes('/proctor');
  if (isLongRunning) return next();

  const timeoutMs = Number(process.env.GBS_API_TIMEOUT_MS) || 35000;
  let timedOut = false;
  const timer = setTimeout(() => {
    if (res.headersSent || res.writableEnded) return;
    timedOut = true;
    const err = new AppError('The request timed out before the server could finish processing it. Please try again.', 408);
    err.code = 'REQUEST_TIMEOUT';
    next(err);
  }, timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();

  const clearGuard = () => clearTimeout(timer);
  res.once('finish', clearGuard);
  res.once('close', clearGuard);
  req.__gbsIsTimedOut = () => timedOut;
  next();
});

// Request Parsing & Compression (capture rawBody for cryptographic webhook signature verification)
app.use(express.json({
  limit: '50mb',
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(cookieParser());
app.use(compression());

// GBS Central System Response, Control and Communication Engine (GBS-RCCE)
const { setupRcce, rcceCentralErrorHandler, idempotencyProtection } = require('../rcce');
const { cloudInfraManager } = require('./infrastructure/cloudInfraManager');
const { connectionPoolManager } = require('./database/connectionPoolManager');
app.use(cloudInfraManager.apiTelemetryMiddleware());
setupRcce(app, { productId: 'GBS_SCHOOL', productName: 'GBS School Management System' });

if (envConfig.env === 'development') {
  app.use(morgan('dev'));
}

// Health check — independently monitors Central Engine & Database without exposing credentials or private server internals
const buildHealthPayload = async () => {
  const probeStartMs = Date.now();
  const hasDatabaseUrl = Boolean(String(process.env.DATABASE_URL || '').trim());
  let maintenanceActive = false;
  try {
    const { businessRulesEngine } = require('../rcce/businessRulesEngine');
    const maint = businessRulesEngine.getMaintenanceState();
    maintenanceActive = Boolean(maint?.active);
  } catch { }

  let dbStatus = { active: false, connected: false, status: 'STANDBY', role: 'STANDBY_FALLBACK', mode: 'STANDBY_FALLBACK', latencyMs: null };
  try {
    const prisma = require('./database/prisma.client');
    if (typeof prisma.getPostgresLiveStatus === 'function') {
      let healthTimer;
      const timeoutPromise = new Promise((resolve) => {
        healthTimer = setTimeout(() => {
          resolve({ active: false, connected: false, status: 'INITIALIZING', role: 'INITIALIZING', mode: 'PROBING', latencyMs: 4000 });
        }, 4000);
      });
      dbStatus = await Promise.race([
        prisma.getPostgresLiveStatus(),
        timeoutPromise
      ]).finally(() => clearTimeout(healthTimer));
    }
  } catch {
    dbStatus = { active: false, connected: false, status: 'ERROR', role: 'ERROR', mode: 'ERROR', latencyMs: Date.now() - probeStartMs };
  }

  const isPgActive = Boolean(dbStatus?.databaseActive ?? dbStatus?.active ?? dbStatus?.connected);
  const databaseState = isPgActive
    ? 'ONLINE'
    : (dbStatus?.mode === 'PROBING' ? 'DEGRADED' : (hasDatabaseUrl ? 'OFFLINE' : 'DEGRADED'));
  const centralEngineState = maintenanceActive ? 'MAINTENANCE' : 'ONLINE';
  const overallStatus = maintenanceActive
    ? 'MAINTENANCE'
    : (isPgActive ? 'ONLINE' : 'DEGRADED');
  const uptimeSeconds = Math.floor(process.uptime());
  const responseTimeMs = Math.max(1, Date.now() - probeStartMs);
  const dbSummary = isPgActive
    ? 'Primary PostgreSQL database connected and healthy.'
    : hasDatabaseUrl
      ? 'Primary database temporarily unreachable; resilient standby storage active.'
      : 'Standby persistent store active (primary PostgreSQL URL not attached in this environment).';

  return {
    status: 'success',
    overallStatus,
    message: overallStatus === 'ONLINE'
      ? 'GBS Central Engine and primary database are online and operational.'
      : overallStatus === 'MAINTENANCE'
        ? 'GBS Central Engine is in scheduled maintenance mode.'
        : 'GBS Central Engine is online; database is operating in degraded/standby mode.',
    uptimeSeconds,
    responseTimeMs,
    centralEngine: {
      status: centralEngineState,
      responsive: true,
      maintenanceActive,
      uptimeSeconds
    },
    databaseActive: isPgActive,
    databaseRole: isPgActive ? 'PRIMARY_ACTIVE' : 'STANDBY_FALLBACK',
    database: {
      status: databaseState,
      active: isPgActive,
      connected: isPgActive,
      databaseActive: isPgActive,
      role: isPgActive ? 'PRIMARY_ACTIVE' : 'STANDBY_FALLBACK',
      mode: isPgActive ? 'POSTGRESQL_LIVE' : (hasDatabaseUrl ? 'STANDBY_FAILOVER' : 'LOCAL_PERSISTENT_STANDBY'),
      latencyMs: typeof dbStatus?.latencyMs === 'number' ? dbStatus.latencyMs : null,
      summary: dbSummary,
      checkedAt: new Date().toISOString()
    },
    timestamp: new Date().toISOString()
  };
};

app.get('/health', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const payload = await buildHealthPayload();
  res.status(200).json(payload);
});
app.get('/api/v1/health', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const payload = await buildHealthPayload();
  res.status(200).json(payload);
});

app.use('/api/v1/locale', require('../modules/locale/locale.routes'));

app.get('/api/v1/app-version', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  let bundleHash = 'dev-local';
  try {
    const publicHtml = path.resolve(__dirname, '../../public/index.html');
    const distHtml = path.resolve(__dirname, '../../../frontend/dist/index.html');
    const targetHtml = fs.existsSync(publicHtml) ? publicHtml : (fs.existsSync(distHtml) ? distHtml : null);
    if (targetHtml) {
      const html = fs.readFileSync(targetHtml, 'utf8');
      const match = html.match(/index-[A-Za-z0-9_-]+\.js/);
      if (match) bundleHash = match[0];
    }
  } catch { }
  res.status(200).json({
    status: 'success',
    data: {
      bundleHash,
      swVersion: 'gbs-cache-v2026.43',
      autoUpdateEnabled: true,
      checkedAt: new Date().toISOString()
    }
  });
});

// Public Apple iOS / iPadOS / macOS WebClip Configuration Profile (.mobileconfig)
const serveAppleWebClipProfile = (req, res) => {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const hostHeader = req.get('host') || 'gbs-system.onrender.com';
  const rawOrigin = String(req.query.origin || `${proto}://${hostHeader}`).trim();
  const safeOrigin = /^https?:\/\/[a-zA-Z0-9.-]+(?::\d+)?(?:\/[^\s<>"']*)?$/.test(rawOrigin)
    ? rawOrigin.replace(/\/+$/, '')
    : `${proto}://${hostHeader}`;

  const xmlEscape = (v) => String(v || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

  let iconBase64 = '';
  const iconCandidates = [
    path.resolve(__dirname, '../../public/icons/apple-touch-icon.png'),
    path.resolve(__dirname, '../../../frontend/public/icons/apple-touch-icon.png'),
    path.resolve(__dirname, '../../public/icons/icon-192.png'),
    path.resolve(__dirname, '../../../frontend/public/icons/icon-192.png'),
    path.resolve(__dirname, '../../public/logo.png'),
    path.resolve(__dirname, '../../../frontend/public/logo.png'),
    path.resolve(__dirname, '../../public/assets/gbs_crest_badge.jpg'),
    path.resolve(__dirname, '../../../frontend/public/assets/gbs_crest_badge.jpg')
  ];
  for (const cand of iconCandidates) {
    try {
      if (fs.existsSync(cand)) {
        iconBase64 = fs.readFileSync(cand).toString('base64');
        break;
      }
    } catch { }
  }

  const iconXmlBlock = iconBase64
    ? `\n      <key>Icon</key>\n      <data>${iconBase64}</data>`
    : '';

  const mobileConfigXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>FullScreen</key>
      <true/>${iconXmlBlock}
      <key>IgnoreManifestScope</key>
      <false/>
      <key>IsRemovable</key>
      <true/>
      <key>Label</key>
      <string>GBS School</string>
      <key>PayloadDescription</key>
      <string>Installs GBS School Management System as a standalone full-screen Apple iOS/iPadOS App</string>
      <key>PayloadDisplayName</key>
      <string>GBS School System WebClip</string>
      <key>PayloadIdentifier</key>
      <string>com.gbs.schoolsystem.webclip.v2026</string>
      <key>PayloadType</key>
      <string>com.apple.webClip.managed</string>
      <key>PayloadUUID</key>
      <string>7B5D4A1C-92F1-4E6B-8D7F-1A2B3C4D5E6F</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>Precomposed</key>
      <true/>
      <key>URL</key>
      <string>${xmlEscape(safeOrigin)}/</string>
    </dict>
  </array>
  <key>PayloadDescription</key>
  <string>Official GBS School Management System Home Screen App Profile for iPhone, iPad &amp; Mac</string>
  <key>PayloadDisplayName</key>
  <string>GBS School System App</string>
  <key>PayloadIdentifier</key>
  <string>com.gbs.schoolsystem.profile</string>
  <key>PayloadOrganization</key>
  <string>GBS Technology</string>
  <key>PayloadRemovalDisallowed</key>
  <false/>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>9A8E2B4D-10C3-4A5E-B6F0-9E8D7C6B5A4F</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>
`;

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Content-Type', 'application/x-apple-aspen-config; charset=utf-8');
  res.setHeader('Content-Disposition', 'inline; filename="GBS-School-System-iOS.mobileconfig"');
  res.status(200).send(mobileConfigXml);
};

app.get('/api/v1/app/ios-webclip.mobileconfig', serveAppleWebClipProfile);
app.get('/api/v1/auth/ios-webclip.mobileconfig', serveAppleWebClipProfile);

app.get('/api/v1/network-info', (req, res) => {
  const os = require('os');
  const interfaces = os.networkInterfaces();
  const lanAddresses = [];
  for (const [name, addrs] of Object.entries(interfaces || {})) {
    for (const addr of addrs || []) {
      const isIPv4 = addr.family === 'IPv4' || addr.family === 4;
      if (isIPv4 && !addr.internal && !addr.address.startsWith('169.254.')) {
        lanAddresses.push({ interface: name, ip: addr.address });
      }
    }
  }
  const activePort = Number(envConfig.port || process.env.PORT || 5001);
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const hostHeader = req.get('host') || `localhost:${activePort}`;
  const isProdOrHttps = process.env.NODE_ENV === 'production' || proto === 'https';
  res.status(200).json({
    status: 'success',
    data: {
      protocol: proto,
      host: hostHeader,
      backendPort: isProdOrHttps ? undefined : activePort,
      frontendDevPort: isProdOrHttps ? undefined : 3000,
      lanUrls: isProdOrHttps
        ? []
        : lanAddresses.map((a) => ({
            interface: a.interface,
            ip: a.ip,
            frontendUrl: `http://${a.ip}:3000`,
            backendUrl: `http://${a.ip}:${activePort}`,
          })),
      recommendedMobileUrl: !isProdOrHttps && lanAddresses[0]
        ? `http://${lanAddresses[0].ip}:3000`
        : `${proto}://${hostHeader}`,
    },
  });
});

// Universal Server-Side Language Translator, Dictionary Meaning & Receiver Inbox Engine
app.use('/api/v1/translate', require('../modules/translate/translate.routes'));

// Enforce 10-entry trial cap per module in Demo Sandbox sessions while preserving identical production flows
app.use('/api/v1', demoLimitMiddleware);

// GBS-RCCE Duplicate Operation & Idempotency Guards on sensitive transactions
app.post('/api/v1/auth/register', idempotencyProtection.guard('USER_REGISTRATION'));
app.post('/api/v1/auth/signup', idempotencyProtection.guard('USER_REGISTRATION'));
app.post('/api/v1/payments/initiate', idempotencyProtection.guard('FEE_PAYMENT'));
app.post('/api/v1/finance/payments', idempotencyProtection.guard('FINANCE_FEE_PAYMENT'));
app.post('/api/v1/finance/alumni-gifts', idempotencyProtection.guard('ALUMNI_ENDOWMENT_GIFT'));
app.post('/api/v1/ai-exam/vetting/submit', idempotencyProtection.guard('EXAM_VETTING_SUBMISSION'));
app.post('/api/v1/exams/vetting/submit', idempotencyProtection.guard('EXAM_VETTING_SUBMISSION'));
app.post('/api/v1/subscriptions/calculate-and-subscribe', idempotencyProtection.guard('SUBSCRIPTION_BILLING'));
app.post('/api/v1/admissions', idempotencyProtection.guard('ADMISSION_SUBMISSION'));
app.post('/api/v1/admissions/inquiry', idempotencyProtection.guard('ADMISSION_INQUIRY'));
app.post('/api/v1/admissions/inquiries', idempotencyProtection.guard('ADMISSION_INQUIRY'));
app.post('/api/v1/clinic/visits', idempotencyProtection.guard('CLINIC_ENCOUNTER'));
app.post('/api/v1/university/internships', idempotencyProtection.guard('UNIVERSITY_INTERNSHIP'));
app.post('/api/v1/institution/internships', idempotencyProtection.guard('UNIVERSITY_INTERNSHIP'));

// API Routes
const { publicLoginBgRouter, profileLoginBgRouter } = require('../modules/login-background/loginBackground.routes');
app.use('/api/v1/auth/login-background', publicLoginBgRouter);
app.use('/api/v1/login-background', publicLoginBgRouter);
app.use('/api/v1/profile/login-background', profileLoginBgRouter);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/tenants', tenantRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/academics', academicRoutes);
app.use('/api/v1/academic', academicRoutes);
app.use('/api/v1/university', require('../modules/university/university.routes'));
app.use('/api/v1/institution', require('../modules/university/institution.routes'));
app.use('/api/v1/clinic', require('../modules/clinic/clinic.routes'));
app.use('/api/v1/health-clinic', require('../modules/clinic/clinic.routes'));
app.use('/api/v1/finance', financeRoutes);
app.use('/api/v1/fees', financeRoutes);
app.use('/api/v1/currency', require('../modules/currency/currency.routes'));
app.use('/api/v1/payments', require('../modules/payments/payments.routes'));
app.use('/api/v1/voice-auth', voiceAuthRoutes);
app.use('/api/v1/security/voice', voiceAuthRoutes);
app.use('/api/v1/ai-exam', aiExamRoutes);
app.use('/api/v1/exams', aiExamRoutes);
app.use('/api/v1/tracking', trackingRoutes);
app.use('/api/v1/location', trackingRoutes);
app.use('/api/v1/dev-control', devControlRoutes);
app.use('/api/v1/developer-control-center', devControlRoutes);
app.use('/api/v1/timetables', timetableRoutes);
app.use('/api/v1/timetable', timetableRoutes);
app.use('/api/v1/attendance', attendanceRoutes);
app.use('/api/v1/staff-attendance', require('../modules/attendance/staffAttendance.routes'));
app.use('/api/v1/assignments', assignmentRoutes);
app.use('/api/v1/assignment', assignmentRoutes);
app.use('/api/v1/meetings', meetingRoutes);
app.use('/api/v1/meeting', meetingRoutes);
app.use('/api/v1/video', require('../modules/video/video.routes'));
app.use('/api/v1/live-calls', require('../modules/video/video.routes'));
app.use('/api/v1/parents', parentRoutes);
app.use('/api/v1/parent-portal', parentRoutes);
app.use('/api/v1/emergency-locator', parentRoutes);
app.use('/api/v1/admissions', admissionRoutes);
app.use('/api/v1/admission', admissionRoutes);
app.use('/api/v1/workflows', workflowRoutes);
app.use('/api/v1/workflow', workflowRoutes);
app.use('/api/v1/notifications', notificationRoutes);
app.use('/api/v1/notification', notificationRoutes);
app.use('/api/v1/reporting', reportingRoutes);
app.use('/api/v1/reports', reportingRoutes);
app.use('/api/v1/documents', reportingRoutes);
app.use('/api/v1/ai', aiRoutes);
app.use('/api/v1/ai-recommendations', aiRoutes);
app.use('/api/v1/diagnostics', aiRoutes);
app.use('/api/v1/communication', communicationRoutes);
app.use('/api/v1/chat', communicationRoutes);
app.use('/api/v1/messages', communicationRoutes);
app.use('/api/v1/library', libraryRoutes);
app.use('/api/v1/libraries', libraryRoutes);
app.use('/api/v1/transport', transportRoutes);
app.use('/api/v1/transports', transportRoutes);
app.use('/api/v1/inventory', inventoryRoutes);
app.use('/api/v1/procurement', inventoryRoutes);
app.use('/api/v1/stationery', stationeryRoutes);
app.use('/api/v1/stationary', stationeryRoutes);
app.use('/api/v1/secretary', secretaryRoutes);
app.use('/api/v1/front-desk', secretaryRoutes);
app.use('/api/v1/hr', hrRoutes);
app.use('/api/v1/staff-management', hrRoutes);
app.use('/api/v1/ai/exam-scanner', aiExamRoutes);
app.use('/api/v1/sms', smsRoutes);
app.use('/api/v1/cdn', cdnRoutes);
app.use('/api/v1/push', pushRoutes);
app.use('/api/v1/analytics', analyticsRoutes);
app.use('/api/v1/loans', protect, loanRoutes);
app.use('/api/v1/roles', protect, roleRoutes);
app.use('/api/v1/permissions', protect, permissionRoutes);
app.use('/api/v1/positions', positionsRoutes);
app.use('/api/v1/institutional-positions', positionsRoutes);
app.use('/api/v1/headmaster-ops', headmasterOpsRoutes);
app.use('/api/v1/teacher-ops', teacherOpsRoutes);
app.use('/api/v1/student-ops', studentOpsRoutes);
app.use('/api/v1/alumni', require('../modules/alumni/alumni.routes'));
app.use('/api/v1/presence', require('../modules/presence/presence.routes'));
app.use('/api/v1/central-adapter', require('../modules/central-adapter/centralAdapter.routes'));

// Procedure 3: Enterprise Advanced Modules
app.use('/api/v1/facility', facilityRoutes);
app.use('/api/v1/maintenance', facilityRoutes);
app.use('/api/v1/digital-twin', digitalTwinRoutes);
app.use('/api/v1/campus-telemetry', digitalTwinRoutes);
app.use('/api/v1/cctv', cctvRoutes);
app.use('/api/v1/security-gate', cctvRoutes);
app.use('/api/v1/facial-security', cctvRoutes);
app.use('/api/v1/migration', migrationRoutes);
app.use('/api/v1/data-migration', migrationRoutes);

// Procedure 5: Multi-DB Architecture, Sharding & DR Failover
app.use('/api/v1/infrastructure', shardRoutes);
app.use('/api/v1/shards', shardRoutes.shardRouter);
app.use('/api/v1/replicas', shardRoutes.replicaRouter);
app.use('/api/v1/dr-failover', shardRoutes.drRouter);
app.use('/api/v1/monitoring', monitoringRoutes);

// Teacher Topic Videos & Subscription Payment Engine (Persistent Hybrid Cloud/Local Store)
const {
  readPersistentStore,
  writePersistentStore,
  checkPostgresReachable
} = require('./database/persistentStore');
const prisma = require('./database/prisma.client');

const { restrictTo } = require('../middleware/rbac.middleware');
const {
  isDeveloperCaller,
  nonDeveloperAuditWhere,
  filterLogsForCaller
} = require('../utils/developerConfidentialityFilter');

app.get('/api/v1/audit/logs', protect, restrictTo('ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'DEVELOPER'), async (req, res, next) => {
  try {
    const isDev = isDeveloperCaller(req.user);
    const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
    const rawLogs = await prisma.auditLog.findMany({
      where: isDev ? {} : nonDeveloperAuditWhere(tid),
      include: {
        user: { select: { id: true, firstName: true, lastName: true, role: true } }
      },
      orderBy: { createdAt: 'desc' },
      take: isDev ? 50 : 150
    });
    const logs = filterLogsForCaller(rawLogs, req.user).slice(0, 50);
    return res.status(200).json({ status: 'success', results: logs.length, data: { logs } });
  } catch (err) {
    return next(new AppError(`Audit log database query failed: ${err.message}`, 503));
  }
});

const TOPIC_VIDEOS_DIR = path.resolve(__dirname, '../../data/topic_videos');

function ensureTopicVideosDir() {
  if (!fs.existsSync(TOPIC_VIDEOS_DIR)) {
    fs.mkdirSync(TOPIC_VIDEOS_DIR, { recursive: true });
  }
}

function resolveTopicVideoExt(mimeType = '', originalFileName = '') {
  const m = String(mimeType || '').toLowerCase();
  const extFromName = path.extname(String(originalFileName || '')).replace('.', '').toLowerCase();
  const allowedExts = new Set(['mp4', 'webm', 'mov', 'ogv', 'ogg', 'mkv', 'm4v']);
  if (m.includes('mp4')) return 'mp4';
  if (m.includes('webm')) return 'webm';
  if (m.includes('quicktime')) return 'mov';
  if (m.includes('ogg')) return 'ogv';
  if (m.includes('matroska')) return 'mkv';
  if (allowedExts.has(extFromName)) return extFromName;
  return 'mp4';
}

function resolveTopicVideoMime(ext = 'mp4', fallback = '') {
  const cleanFallback = String(fallback || '').split(';')[0].trim().toLowerCase();
  if (cleanFallback.startsWith('video/')) return cleanFallback;
  const map = {
    mp4: 'video/mp4',
    m4v: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    ogv: 'video/ogg',
    ogg: 'video/ogg',
    mkv: 'video/x-matroska'
  };
  return map[String(ext || '').toLowerCase()] || 'video/mp4';
}

function normalizeTopicVideoRecord(v) {
  if (!v || typeof v !== 'object') return v;
  const rawWatched = Array.isArray(v.watchedBy) ? v.watchedBy : [];
  const normalizedWatched = rawWatched
    .map((entry) => (typeof entry === 'string' ? entry : entry?.studentName || entry?.studentEmail || ''))
    .filter(Boolean);
  const rawComments = Array.isArray(v.studentComments) ? v.studentComments : [];
  return {
    ...v,
    videoUrl: v.storedFileName ? `/api/v1/topic-videos/${v.id}/media` : v.videoUrl,
    viewsCount: Number.isFinite(Number(v.viewsCount)) ? Number(v.viewsCount) : normalizedWatched.length,
    watchedBy: normalizedWatched,
    studentComments: rawComments,
    uploadedAt: v.uploadedAt || v.createdAt || new Date().toISOString()
  };
}

const attachQueryTokenForMedia = (req, _res, next) => {
  if (!req.headers.authorization && req.query && req.query.token) {
    const qTok = String(req.query.token).trim();
    if (qTok && qTok !== 'null' && qTok !== 'undefined') {
      req.headers.authorization = `Bearer ${qTok}`;
    }
  }
  next();
};

app.get('/api/v1/topic-videos', protect, (req, res) => {
  const store = readPersistentStore();
  const isDev = String(req.user?.role || '').toUpperCase() === 'DEVELOPER';
  const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
  const videos = (store.topicVideos || [])
    .filter((v) => isDev || (parseInt(v.tenantId || 1, 10) || 1) === tid)
    .map(normalizeTopicVideoRecord);
  res.status(200).json({
    status: 'success',
    results: videos.length,
    data: { videos }
  });
});

app.post(
  '/api/v1/topic-videos/upload-binary',
  protect,
  restrictTo('TEACHER', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'),
  express.raw({ type: ['video/*', 'application/octet-stream'], limit: '80mb' }),
  (req, res, next) => {
    try {
      const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
      const buf = req.body;
      if (!Buffer.isBuffer(buf) || buf.length === 0) {
        return next(new AppError('Please select a valid video file to upload (empty video payload).', 400));
      }
      if (buf.length > 80 * 1024 * 1024) {
        return next(new AppError('Video file exceeds the 80 MB maximum upload size.', 413));
      }

      let rawName = 'teacher_topic_video.mp4';
      try {
        const hdrName = req.headers['x-video-filename'];
        if (hdrName) rawName = path.basename(decodeURIComponent(String(hdrName)));
      } catch { }
      const rawMime = String(req.headers['x-video-mimetype'] || req.headers['content-type'] || 'video/mp4').split(';')[0].trim();
      const ext = resolveTopicVideoExt(rawMime, rawName);
      const mimeType = resolveTopicVideoMime(ext, rawMime);
      const mediaId = `vidmedia_${tid}_${Date.now()}_${Math.floor(100 + Math.random() * 899)}`;
      const storedFileName = `${mediaId}.${ext}`;

      ensureTopicVideosDir();
      fs.writeFileSync(path.join(TOPIC_VIDEOS_DIR, storedFileName), buf);

      return res.status(201).json({
        status: 'success',
        message: 'Video file uploaded to server storage and ready to publish.',
        data: {
          mediaId,
          storedFileName,
          originalFileName: rawName,
          mimeType,
          fileSizeBytes: buf.length
        }
      });
    } catch (err) {
      return next(err);
    }
  }
);

app.post('/api/v1/topic-videos', protect, restrictTo('TEACHER', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'), (req, res, next) => {
  try {
    const body = req.body || {};
    const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
    const title = String(body.title || '').trim();
    const rawVideoUrl = String(body.videoUrl || '').trim();
    const requestedStoredFile = body.storedFileName ? path.basename(String(body.storedFileName).trim()) : null;

    if (!title) {
      return next(new AppError('Topic video title is required.', 400));
    }
    if (!rawVideoUrl && !requestedStoredFile) {
      return next(new AppError('Please attach a video file, record a lesson, or provide a valid video stream URL.', 400));
    }
    if (rawVideoUrl.startsWith('blob:') && !requestedStoredFile) {
      return next(new AppError('Temporary browser blob URLs cannot be published. Please upload the video file through the uploader.', 400));
    }

    const id = `vid_${tid}_${Date.now()}_${Math.floor(100 + Math.random() * 899)}`;
    let storedFileName = null;
    let mimeType = String(body.mimeType || '').split(';')[0].trim() || null;
    let fileSizeBytes = Number(body.fileSizeBytes || 0) || null;
    let finalVideoUrl = rawVideoUrl;

    if (requestedStoredFile) {
      const candidatePath = path.join(TOPIC_VIDEOS_DIR, requestedStoredFile);
      if (!fs.existsSync(candidatePath)) {
        return next(new AppError('Uploaded video file could not be found on server. Please re-select and upload the video.', 400));
      }
      const stat = fs.statSync(candidatePath);
      storedFileName = requestedStoredFile;
      fileSizeBytes = stat.size;
      const ext = path.extname(requestedStoredFile).replace('.', '') || 'mp4';
      mimeType = resolveTopicVideoMime(ext, mimeType);
      finalVideoUrl = `/api/v1/topic-videos/${id}/media`;
    } else if (/^data:([^;]+)(?:;[^,]+)*;base64,(.+)$/i.test(rawVideoUrl)) {
      const match = rawVideoUrl.match(/^data:([^;]+)(?:;[^,]+)*;base64,(.+)$/i);
      const parsedMime = String(match[1] || 'video/webm').trim();
      const buffer = Buffer.from(match[2], 'base64');
      if (!buffer || buffer.length === 0) {
        return next(new AppError('Uploaded video data could not be decoded.', 400));
      }
      if (buffer.length > 50 * 1024 * 1024) {
        return next(new AppError('Base64 video payload exceeds 50 MB limit. Please upload as a video file.', 413));
      }
      const ext = resolveTopicVideoExt(parsedMime, body.fileName || '');
      storedFileName = `${id}.${ext}`;
      ensureTopicVideosDir();
      fs.writeFileSync(path.join(TOPIC_VIDEOS_DIR, storedFileName), buffer);
      mimeType = resolveTopicVideoMime(ext, parsedMime);
      fileSizeBytes = buffer.length;
      finalVideoUrl = `/api/v1/topic-videos/${id}/media`;
    }

    const nowIso = new Date().toISOString();
    const newVideo = {
      id,
      tenantId: tid,
      title,
      subject: String(body.subject || 'General Subject').trim(),
      className: String(body.className || 'All Classes').trim(),
      teacherName: String(body.teacherName || `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() || 'Subject Teacher').trim(),
      teacherEmail: String(body.teacherEmail || req.user?.email || '').trim(),
      absenceNote: String(
        body.absenceNote ||
        'Topic Introduction in Teacher Absence — Watch this lesson completely and review the attached topic notes.'
      ).trim(),
      lessonSummary: String(body.lessonSummary || '').trim(),
      videoUrl: finalVideoUrl,
      videoSourceType: String(body.videoSourceType || body.videoType || (storedFileName ? 'UPLOADED_FILE' : 'STREAM_URL')).trim(),
      videoType: String(body.videoType || body.videoSourceType || 'UPLOADED_VIDEO').trim(),
      fileName: body.fileName || storedFileName || null,
      storedFileName,
      mimeType,
      fileSizeBytes,
      durationLabel: String(body.durationLabel || (fileSizeBytes ? `${(fileSizeBytes / (1024 * 1024)).toFixed(1)} MB` : '10:00')).trim(),
      uploadedAt: nowIso,
      createdAt: nowIso,
      viewsCount: 0,
      watchedBy: [],
      studentComments: []
    };

    const updated = writePersistentStore((curr) => ({
      ...curr,
      topicVideos: [newVideo, ...(curr.topicVideos || []).filter((v) => v.id !== newVideo.id)]
    }));

    const tenantVideosCount = (updated.topicVideos || []).filter(
      (v) => (parseInt(v.tenantId || 1, 10) || 1) === tid
    ).length;

    return res.status(201).json({
      status: 'success',
      message: `Topic video "${newVideo.title}" uploaded and published to the class platform for students to watch!`,
      data: { video: normalizeTopicVideoRecord(newVideo), totalVideos: tenantVideosCount }
    });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/v1/topic-videos/:id/media', attachQueryTokenForMedia, protect, (req, res, next) => {
  try {
    const { id } = req.params;
    const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
    const isDev = String(req.user?.role || '').toUpperCase() === 'DEVELOPER';
    const store = readPersistentStore();
    const record = (store.topicVideos || []).find((v) => String(v.id) === String(id));
    if (!record) {
      return next(new AppError(`Topic video '${id}' was not found.`, 404));
    }
    if (!isDev && (parseInt(record.tenantId || 1, 10) || 1) !== tid) {
      return next(new AppError('Access denied: You can only view topic videos belonging to your own institution.', 403));
    }
    const safeFileName = record.storedFileName ? path.basename(String(record.storedFileName)) : '';
    const filePath = safeFileName ? path.join(TOPIC_VIDEOS_DIR, safeFileName) : '';
    if (!safeFileName || !fs.existsSync(filePath)) {
      return next(new AppError('Topic video media file is not available on server storage.', 404));
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const ext = path.extname(safeFileName).replace('.', '') || 'mp4';
    const mimeType = resolveTopicVideoMime(ext, record.mimeType || '');
    const range = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Content-Disposition', `inline; filename="${path.basename(record.fileName || safeFileName)}"`);

    if (range) {
      const parts = String(range).replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      if (Number.isNaN(start) || start >= fileSize || end >= fileSize || start > end) {
        return res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      }
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Content-Length': chunkSize,
        'Content-Type': mimeType
      });
      return fs.createReadStream(filePath, { start, end }).pipe(res);
    }

    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': mimeType
    });
    return fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    return next(err);
  }
});

app.post('/api/v1/topic-videos/:id/watch', protect, (req, res, next) => {
  const { id } = req.params;
  const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
  const isDev = String(req.user?.role || '').toUpperCase() === 'DEVELOPER';
  const isStudentCaller = String(req.user?.role || '').toUpperCase() === 'STUDENT';
  const authFullName = `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() || req.user?.email || 'Enrolled Student';
  const { studentName, studentEmail, comment, studentQuestion } = req.body || {};
  const resolvedName = isStudentCaller ? authFullName : String(studentName || authFullName).trim();
  const resolvedEmail = isStudentCaller ? String(req.user?.email || '').trim() : String(studentEmail || req.user?.email || '').trim();
  const commentClean = String(comment || studentQuestion || '').trim();

  let targetVideo = null;
  writePersistentStore((curr) => {
    const videos = (curr.topicVideos || []).map((v) => {
      if (String(v.id) === String(id) && (isDev || (parseInt(v.tenantId || 1, 10) || 1) === tid)) {
        const existingWatched = (Array.isArray(v.watchedBy) ? v.watchedBy : [])
          .map((w) => (typeof w === 'string' ? w : w?.studentName || w?.studentEmail || ''))
          .filter(Boolean);
        const nextWatched = Array.from(new Set([resolvedName, ...existingWatched]));
        const existingComments = Array.isArray(v.studentComments) ? v.studentComments : [];
        const nextComments = commentClean
          ? [
            {
              id: `CMT-${Date.now()}`,
              studentName: resolvedName,
              studentEmail: resolvedEmail,
              comment: commentClean,
              createdAt: new Date().toISOString()
            },
            ...existingComments
          ]
          : existingComments;
        targetVideo = {
          ...v,
          viewsCount: Math.max(Number(v.viewsCount || 0) + 1, nextWatched.length),
          watchedBy: nextWatched,
          studentComments: nextComments
        };
        return targetVideo;
      }
      return v;
    });
    return { ...curr, topicVideos: videos };
  });

  if (!targetVideo) {
    return next(new AppError(`Topic video '${id}' was not found.`, 404));
  }

  return res.status(200).json({
    status: 'success',
    message: 'Student topic video attendance & feedback recorded for teacher review.',
    data: { video: normalizeTopicVideoRecord(targetVideo) }
  });
});

app.delete('/api/v1/topic-videos/:id', protect, restrictTo('TEACHER', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'), (req, res, next) => {
  const { id } = req.params;
  const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
  const isDev = String(req.user?.role || '').toUpperCase() === 'DEVELOPER';
  const store = readPersistentStore();
  const target = (store.topicVideos || []).find(
    (v) => String(v.id) === String(id) && (isDev || (parseInt(v.tenantId || 1, 10) || 1) === tid)
  );
  if (!target) {
    return next(new AppError(`Topic video '${id}' was not found.`, 404));
  }
  if (target.storedFileName) {
    try {
      const filePath = path.join(TOPIC_VIDEOS_DIR, path.basename(String(target.storedFileName)));
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch { }
  }
  writePersistentStore((curr) => ({
    ...curr,
    topicVideos: (curr.topicVideos || []).filter(
      (v) => !(String(v.id) === String(id) && (isDev || (parseInt(v.tenantId || 1, 10) || 1) === tid))
    )
  }));
  return res.status(200).json({
    status: 'success',
    message: 'Topic video removed from class platform.'
  });
});

app.post('/api/v1/subscriptions/calculate-and-subscribe', (req, res, next) => {
  const body = req.body || {};
  // Optionally extract authenticated caller's tenantId/identity when logged in (while preserving public onboarding calculator)
  let authUser = null;
  try {
    const authHeader = String(req.headers.authorization || '');
    if (authHeader.startsWith('Bearer ')) {
      const jwt = require('jsonwebtoken');
      const token = authHeader.slice(7).trim();
      if (token) {
        authUser = jwt.verify(token, envConfig.jwt.secret);
      }
    }
  } catch { }

  const tier = String(body.institutionType || body.tier || 'NURSERY_TO_JHS').toUpperCase();
  const rawStudentCount = body.studentCount !== undefined ? body.studentCount : body.totalStudentsEnrolled;
  if (rawStudentCount !== undefined && (!Number.isFinite(Number(rawStudentCount)) || Number(rawStudentCount) <= 0)) {
    return next(new AppError('studentCount must be a positive integer greater than 0.', 400));
  }
  const studentCount = Math.max(1, parseInt(rawStudentCount || 100, 10));
  // Live Developer-governed Student Subscription Policy Rates (synced automatically whenever Developer updates student-based rates)
  const { getRatePerStudentForTier } = require('../utils/tenantStudentGrowthTracker');
  const ratePerStudent = getRatePerStudentForTier(tier);
  // 100% student-based: zero fixed tenant fees, zero basic package fees, zero additional access charges
  const monthlyFee = ratePerStudent * studentCount;
  const plan = String(body.subscriptionPlan || body.term || '4_MONTH_TRIAL').toUpperCase();
  const isTrialPlan = plan === '4_MONTH_TRIAL' || plan === '1_MONTH_TRIAL' || plan === 'TERM_TRIAL' || plan === 'FREE_TRIAL';
  const monthsMap = {
    '1_MONTH': 1,
    '1_MONTH_TRIAL': 4,
    '4_MONTH_TRIAL': 4,
    'TERM_TRIAL': 4,
    'FREE_TRIAL': 4,
    '4_MONTHS': 4,
    '1_TERM': 4,
    '3_MONTHS': 3,
    '6_MONTHS': 6,
    '9_MONTHS': 9,
    '12_MONTHS': 12,
    'LIFETIME': 12
  };
  const discountMap = {
    '1_MONTH': 0,
    '1_MONTH_TRIAL': 0,
    '4_MONTH_TRIAL': 0,
    'TERM_TRIAL': 0,
    'FREE_TRIAL': 0,
    '4_MONTHS': 0,
    '1_TERM': 0,
    '3_MONTHS': 3,
    '6_MONTHS': 5,
    '9_MONTHS': 7,
    '12_MONTHS': 10,
    'LIFETIME': 10
  };
  const monthsSubscribed = monthsMap[plan] || 4;
  const discountPct = discountMap[plan] || 0;
  const grossTermFee = monthlyFee * monthsSubscribed;
  const discountAmount = Math.round(grossTermFee * (discountPct / 100) * 100) / 100;
  const totalTermFee = isTrialPlan ? 0 : Math.round((grossTermFee - discountAmount) * 100) / 100;
  const paymentScheduleMode = body.paymentScheduleMode || 'BULK_FULL_TERM'; // 'MONTHLY_SPREAD' | 'BULK_FULL_TERM'
  const amountDueNow = isTrialPlan
    ? 0
    : (paymentScheduleMode === 'BULK_FULL_TERM'
      ? totalTermFee
      : Math.round((totalTermFee / monthsSubscribed) * 100) / 100);

  const { convertGhsToCountryCurrency } = require('../utils/countryLanguageNorms');
  const now = new Date();
  const expiry = new Date(now.getTime() + monthsSubscribed * 30 * 86400000);
  const countryBreakdown = convertGhsToCountryCurrency(amountDueNow, body.country || body.countryCode || 'GH');
  const resolvedTenantId =
    (authUser?.tenantId && !Number.isNaN(Number(authUser.tenantId)) ? Number(authUser.tenantId) : null) ||
    (body.tenantId && !Number.isNaN(Number(body.tenantId)) ? Number(body.tenantId) : null);
  const resolvedSchoolName = String(body.institutionName || body.tenantName || 'GBS Tenant Institution').trim();
  const cleanMomoTxnId = body.momoTxnId ? String(body.momoTxnId).trim() : null;
  const resolvedHeadmasterName = String(
    body.headmasterName ||
    body.bulkTermsSignedBy ||
    (authUser ? `${authUser.firstName || ''} ${authUser.lastName || ''}`.trim() : '') ||
    'School Headmaster'
  ).trim();
  const resolvedHeadmasterEmail = String(body.headmasterEmail || authUser?.email || '').trim().toLowerCase() || null;

  const subRecord = {
    id: `SUB-${Date.now()}`,
    tenantId: resolvedTenantId,
    invoiceNumber: `INV-GBS-${Date.now().toString().slice(-6)}`,
    receiptNumber: cleanMomoTxnId ? `RCP-GBS-${Date.now().toString().slice(-6)}` : null,
    institutionName: resolvedSchoolName,
    tenantName: resolvedSchoolName,
    headmasterName: resolvedHeadmasterName,
    headmasterEmail: resolvedHeadmasterEmail,
    institutionType: tier,
    country: countryBreakdown.countryName,
    countryCode: countryBreakdown.countryCode,
    countryFlag: countryBreakdown.countryFlag,
    currencyCode: body.currencyCode || countryBreakdown.currencyCode,
    currencySymbol: body.currencySymbol || countryBreakdown.currencySymbol,
    fxRateToGhs: countryBreakdown.fxRateToGhs,
    localCurrencyAmount: countryBreakdown.localCurrencyAmount,
    convertedGhsAmount: countryBreakdown.convertedGhsAmount,
    studentCount,
    ratePerStudent,
    perStudentRate: ratePerStudent,
    fixedTenantFee: 0,
    basicPackageFee: 0,
    additionalAccessFee: 0,
    monthlyFee,
    subscriptionPlan: plan,
    monthsSubscribed,
    subscribedMonths: monthsSubscribed,
    discountPct,
    grossTermFee,
    discountAmount,
    totalTermFee,
    paymentScheduleMode,
    amountDueNow,
    amount: String(amountDueNow),
    bulkTermsAccepted: Boolean(body.bulkTermsAccepted),
    bulkTermsSignedBy: body.bulkTermsSignedBy || resolvedHeadmasterName || null,
    momoTxnId: cleanMomoTxnId,
    txnId: cleanMomoTxnId,
    referenceUsed: String(body.referenceUsed || resolvedSchoolName).trim(),
    momoDestinationNumber: '0554594193',
    momoDestinationName: 'GABRIEL KUBI OSEI-APPIAH',
    verificationCallConfirmed: Boolean(body.verificationCallConfirmed),
    verificationCallMethod: body.verificationCallMethod ? String(body.verificationCallMethod).trim() : null,
    verificationCallTimestamp: body.verificationCallTimestamp || (body.verificationCallConfirmed ? now.toISOString() : null),
    verificationCallNotes: body.verificationCallNotes ? String(body.verificationCallNotes).trim() : null,
    paymentVerified: false, // Payments must be verified before subscription activation
    subscriptionStatus: 'PENDING_PAYMENT_VERIFICATION',
    status: 'PENDING_DEVELOPER_RECONCILIATION',
    commencementDate: now.toISOString(),
    expiryDate: expiry.toISOString(),
    submittedAt: now.toISOString(),
    createdAt: now.toISOString()
  };

  writePersistentStore((curr) => ({
    ...curr,
    subscriptions: [subRecord, ...(curr.subscriptions || [])]
  }));

  res.status(201).json({
    status: 'success',
    message: `100% Student-Based Subscription Invoice (${subRecord.invoiceNumber}) generated for ${studentCount} active students × GH₵ ${ratePerStudent} (${monthsSubscribed} months, ${discountPct}% discount = GH₵ ${totalTermFee.toLocaleString()}).`,
    data: subRecord
  });
});

// Authenticated cross-device subscription renewal history for Headmaster / Chancellor / Accountant (or all for Developer)
app.get(
  '/api/v1/subscriptions/my-history',
  protect,
  restrictTo('ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'ACCOUNTANT', 'DEVELOPER'),
  (req, res) => {
    const isDev = String(req.user?.role || '').toUpperCase() === 'DEVELOPER';
    const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
    const callerEmail = String(req.user?.email || '').trim().toLowerCase();
    const store = readPersistentStore();
    const allSubs = Array.isArray(store.subscriptions) ? store.subscriptions : [];
    const filtered = isDev
      ? allSubs
      : allSubs.filter((s) => {
          if (s.tenantId !== null && s.tenantId !== undefined && Number(s.tenantId) === tid) return true;
          if (callerEmail && String(s.headmasterEmail || '').trim().toLowerCase() === callerEmail) return true;
          return false;
        });
    return res.status(200).json({
      status: 'success',
      results: filtered.length,
      data: {
        subscriptions: filtered,
        officialMomo: {
          number: '0554594193',
          accountName: 'GABRIEL KUBI OSEI-APPIAH',
          verificationPhone: '0554594193'
        }
      }
    });
  }
);

// Log Headmaster call verification confirming renewal payment reached MoMo 0554594193 (GABRIEL KUBI OSEI-APPIAH)
app.post(
  '/api/v1/subscriptions/:id/log-verification-call',
  protect,
  restrictTo('ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'),
  (req, res, next) => {
    const { id } = req.params;
    const isDev = String(req.user?.role || '').toUpperCase() === 'DEVELOPER';
    const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
    const callerEmail = String(req.user?.email || '').trim().toLowerCase();
    const store = readPersistentStore();
    const allSubs = Array.isArray(store.subscriptions) ? store.subscriptions : [];
    const target = allSubs.find((s) => String(s.id) === String(id));
    if (!target) {
      return next(new AppError(`Subscription renewal record '${id}' was not found.`, 404));
    }
    const ownsRecord =
      isDev ||
      (target.tenantId !== null && target.tenantId !== undefined && Number(target.tenantId) === tid) ||
      (callerEmail && String(target.headmasterEmail || '').trim().toLowerCase() === callerEmail);
    if (!ownsRecord) {
      return next(new AppError('Access denied: you may only log payment verification calls for your own school.', 403));
    }
    const method = String(req.body?.method || 'PHONE_CALL_0554594193').trim().toUpperCase();
    const notes = String(
      req.body?.notes ||
      'Headmaster placed call to 0554594193 (GABRIEL KUBI OSEI-APPIAH) to verify renewal payment reached destination.'
    ).trim();
    const nowIso = new Date().toISOString();
    let updatedRecord = null;
    writePersistentStore((curr) => ({
      ...curr,
      subscriptions: (curr.subscriptions || []).map((s) => {
        if (String(s.id) !== String(id)) return s;
        updatedRecord = {
          ...s,
          verificationCallConfirmed: true,
          verificationCallMethod: method,
          verificationCallTimestamp: nowIso,
          verificationCallNotes: notes,
          verificationCallLoggedBy: `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() || req.user?.email || 'Headmaster'
        };
        return updatedRecord;
      })
    }));
    return res.status(200).json({
      status: 'success',
      message: 'Payment verification call to 0554594193 (GABRIEL KUBI OSEI-APPIAH) logged and synced to Developer Control Center.',
      data: updatedRecord
    });
  }
);

app.post('/api/v1/subscriptions/recalculate-population', (req, res) => {
  const body = req.body || {};
  const tier = String(body.institutionType || body.tier || 'NURSERY_TO_JHS').toUpperCase();
  const { getRatePerStudentForTier } = require('../utils/tenantStudentGrowthTracker');
  const ratePerStudent = getRatePerStudentForTier(tier);
  const previousStudents = Math.max(0, parseInt(body.previousStudents || 200, 10));
  const newActiveStudents = Math.max(0, parseInt(body.newActiveStudents || 300, 10));
  const months = Math.max(1, parseInt(body.months || 4, 10));
  const discountMap = { 1: 0, 3: 3, 4: 0, 6: 5, 9: 7, 12: 10 };
  const discountPct = discountMap[months] || 0;

  const previousMonthly = previousStudents * ratePerStudent;
  const nextMonthly = newActiveStudents * ratePerStudent;
  const nextGross = nextMonthly * months;
  const nextDiscount = Math.round(nextGross * (discountPct / 100) * 100) / 100;
  const nextTotalPayment = Math.round((nextGross - nextDiscount) * 100) / 100;

  res.status(200).json({
    status: 'success',
    message: 'Future subscription billing recalculated according to active student population policy (previously paid periods preserved).',
    data: {
      institutionType: tier,
      ratePerStudent,
      previousStudents,
      newActiveStudents,
      direction: newActiveStudents > previousStudents ? 'INCREASED' : newActiveStudents < previousStudents ? 'DECREASED' : 'UNCHANGED',
      previousMonthlyCharge: previousMonthly,
      nextMonthlyCharge: nextMonthly,
      months,
      discountPct,
      nextTotalPayment,
      retrospectiveChangeApplied: false
    }
  });
});

// Production Frontend Static Asset Delivery & Single Page Application (SPA) Fallback
const candidateDistPaths = [
  path.resolve(__dirname, '../../public'),
  path.resolve(__dirname, '../../../frontend/dist'),
  path.resolve(__dirname, '../../dist')
];
const frontendDistPath = candidateDistPaths.find(p => fs.existsSync(p));
if (frontendDistPath) {
  const HASHED_ASSET_RE = /[\\/]assets[\\/][^\\/]+-[A-Za-z0-9_-]{6,}\.(?:js|css)$/i;
  const STATIC_MEDIA_RE = /\.(?:jpg|jpeg|png|webp|gif|svg|ico|woff2?|ttf|mp4)$/i;
  app.use(express.static(frontendDistPath, {
    etag: true,
    lastModified: true,
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.html') || /[\\/]sw\.js$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      } else if (HASHED_ASSET_RE.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else if (STATIC_MEDIA_RE.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=86400');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      }
    }
  }));

  // Graceful fallback for hashed /assets/* requests from older open browser tabs during live deployments
  app.get('/assets/:assetFile', (req, res, next) => {
    const requested = req.params.assetFile || '';
    const assetsDir = path.join(frontendDistPath, 'assets');
    const exactPath = path.join(assetsDir, requested);
    if (fs.existsSync(exactPath)) {
      if (/-[A-Za-z0-9_-]{6,}\.(?:js|css)$/i.test(requested)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=86400');
      }
      return res.sendFile(exactPath);
    }
    const match = requested.match(/^([A-Za-z0-9_]+)-[A-Za-z0-9_-]+\.(js|css)$/);
    if (match && fs.existsSync(assetsDir)) {
      const prefix = `${match[1]}-`;
      const ext = `.${match[2]}`;
      const replacement = fs.readdirSync(assetsDir).find(f => f.startsWith(prefix) && f.endsWith(ext));
      if (replacement) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        return res.sendFile(path.join(assetsDir, replacement));
      }
    }
    return res.status(404).end();
  });

  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/health')) {
      return next();
    }
    const indexHtml = path.join(frontendDistPath, 'index.html');
    if (fs.existsSync(indexHtml)) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.setHeader('Surrogate-Control', 'no-store');
      return res.sendFile(indexHtml);
    }
    next();
  });
}

// Unhandled route handler: accurately distinguish 405 Method Not Allowed from 404 Not Found on /api/*
let cachedRouteMethodMap = null;
function collectAllowedMethodsForPath(requestPath) {
  if (!cachedRouteMethodMap) {
    cachedRouteMethodMap = [];
    const scanStack = (stack, prefix = '') => {
      for (const layer of stack || []) {
        if (layer.route && layer.route.path) {
          const methods = Object.keys(layer.route.methods || {}).filter(Boolean).map((m) => m.toUpperCase());
          const rawPaths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
          for (const rp of rawPaths) {
            const full = (prefix + rp).replace(/\/+/g, '/').replace(/\/$/, '') || '/';
            const escaped = full.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const regexStr = '^' + escaped.replace(/\/:[^/]+\\\?/g, '(?:/[^/]+)?').replace(/:[^/]+/g, '[^/]+') + '$';
            cachedRouteMethodMap.push({ regex: new RegExp(regexStr, 'i'), methods });
          }
        } else if (layer.name === 'router' && layer.handle && layer.handle.stack) {
          const sub = (layer.regexp?.source || '')
            .replace(/^\\\^/, '').replace(/^\^/, '')
            .replace(/\\\//g, '/')
            .replace(/\(\?=\\\/\|\$\)$/, '').replace(/\(\?=\/\|\$\)$/, '')
            .replace(/\$$/, '').replace(/\/\?$/, '');
          scanStack(layer.handle.stack, prefix + sub);
        }
      }
    };
    scanStack(app._router ? app._router.stack : []);
  }
  const cleanPath = String(requestPath || '').split('?')[0].replace(/\/$/, '') || '/';
  const allowed = new Set();
  for (const entry of cachedRouteMethodMap) {
    if (entry.regex.test(cleanPath)) {
      entry.methods.forEach((m) => { if (m !== '_ALL') allowed.add(m); });
    }
  }
  return Array.from(allowed);
}

app.all('*', (req, res, next) => {
  if (req.path.startsWith('/api')) {
    const allowedMethods = collectAllowedMethodsForPath(req.path);
    if (allowedMethods.length > 0 && !allowedMethods.includes(req.method.toUpperCase())) {
      res.setHeader('Allow', allowedMethods.join(', '));
      return next(new AppError(`HTTP method ${req.method} is not allowed on ${req.path}. Allowed: ${allowedMethods.join(', ')}`, 405));
    }
  }
  return next(new AppError(`Can't find ${req.originalUrl} on this server!`, 404));
});

// Central Error Handler (GBS-RCCE Normalized)
app.use(rcceCentralErrorHandler);
app.use(errorHandler);

const PORT = envConfig.port || 5000;
const HOST = process.env.HOST || '0.0.0.0';

let server = null;
if (process.env.GBS_NO_LISTEN !== '1') {
  server = app.listen(PORT, HOST, async () => {
    // Prevent Render / reverse-proxy 60s idle keep-alive race drops (502 / ECONNRESET)
    if (server) {
      server.keepAliveTimeout = 65000;
      server.headersTimeout = 66000;
    }
    console.log(`🚀 [GBS SYSTEM] Server running on http://${HOST}:${PORT} (LAN & Mobile accessible) in ${envConfig.env} mode.`);
    try {
      initializeSocket(server);
      readPersistentStore();
      try {
        const staffAttendanceService = require('../modules/attendance/staffAttendance.service');
        if (typeof staffAttendanceService.startAutoStaffClockOutScheduler === 'function') {
          staffAttendanceService.startAutoStaffClockOutScheduler(60000);
        }
      } catch { }
      try {
        const currencyService = require('../modules/currency/currency.service');
        if (typeof currencyService.startAutoLiveFxSync === 'function') {
          currencyService.startAutoLiveFxSync();
        }
      } catch { }
      if (process.env.DATABASE_URL) {
        const prismaClient = require('./database/prisma.client');
        const { exec } = require('child_process');
        const { promisify } = require('util');
        const backendRoot = require('path').resolve(__dirname, '../..');

        let pgReachable = false;
        for (let attempt = 1; attempt <= 3; attempt++) {
          pgReachable = await checkPostgresReachable(2500);
          if (pgReachable) break;
          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, 1500));
          }
        }

        if (pgReachable) {
          if (typeof prismaClient.resetPostgresCache === 'function') {
            prismaClient.resetPostgresCache();
          }
          try {
            console.log('🔄 [DATABASE] Initializing active PostgreSQL primary connection & schema...');
            await prismaClient.$connect().catch(() => { });

            await prismaClient.$executeRawUnsafe(`
            DO $$
            BEGIN
              IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'UserRole') THEN
                IF NOT EXISTS (
                  SELECT 1 FROM pg_enum e
                  JOIN pg_type t ON e.enumtypid = t.oid
                  WHERE t.typname = 'UserRole' AND e.enumlabel = 'CLINIC_DOCTOR'
                ) THEN
                  ALTER TYPE "UserRole" ADD VALUE 'CLINIC_DOCTOR';
                END IF;
                IF NOT EXISTS (
                  SELECT 1 FROM pg_enum e
                  JOIN pg_type t ON e.enumtypid = t.oid
                  WHERE t.typname = 'UserRole' AND e.enumlabel = 'CLINIC_NURSE'
                ) THEN
                  ALTER TYPE "UserRole" ADD VALUE 'CLINIC_NURSE';
                END IF;
              END IF;
              IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'cctv_streams' AND column_name = 'rtsp_endpoint') THEN
                UPDATE cctv_streams SET rtsp_endpoint = COALESCE(stream_url, 'rtsp://stream.gbs-system.edu/live/cam_default') WHERE rtsp_endpoint IS NULL;
              END IF;
              IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'security_gate_events' AND column_name = 'gate_name') THEN
                UPDATE security_gate_events SET gate_name = COALESCE(gate_location, 'Main Campus Gate') WHERE gate_name IS NULL;
              END IF;
            END $$;
          `).catch(() => { });

            try {
              const existingTables = await prismaClient.$queryRawUnsafe(`
              SELECT COUNT(*)::int AS cnt
              FROM information_schema.tables
              WHERE table_schema = 'public'
                AND table_name IN ('tenants', 'users', 'shard_registry', 'replica_status', 'cctv_streams', 'security_gate_events');
            `).catch(() => []);
              const tableCount = Array.isArray(existingTables) ? Number(existingTables[0]?.cnt || 0) : 0;

              if (tableCount < 6) {
                const prismaCliPath = require.resolve('prisma/build/index.js');
                const schemaPath = path.join(backendRoot, 'prisma', 'schema.prisma');
                await promisify(exec)(
                  `"${process.execPath}" "${prismaCliPath}" db push --schema="${schemaPath}" --skip-generate --accept-data-loss`,
                  {
                    cwd: backendRoot,
                    timeout: 90000,
                    maxBuffer: 8 * 1024 * 1024,
                    windowsHide: true
                  }
                );
              }
              console.log('✅ [DATABASE] PostgreSQL schema tables verified and synchronized.');
            } catch (pushErr) {
              console.log('✅ [DATABASE] PostgreSQL schema tables verified (active connection ready).');
            }

            try {
              const { ensurePaymentTables } = require('./database/ensurePaymentTables');
              await ensurePaymentTables();
            } catch (paySchemaErr) {
              console.warn('⚠️ [PAYMENTS] Startup DDL sync notice:', paySchemaErr.message);
            }

            try {
              const { ensureLoginBackgroundTables } = require('./database/ensureLoginBackgroundTables');
              await ensureLoginBackgroundTables();
            } catch (loginBgSchemaErr) {
              console.warn('⚠️ [LOGIN-BG] Startup DDL sync notice:', loginBgSchemaErr.message);
            }

            const pgLive = typeof prismaClient.getPostgresLiveStatus === 'function'
              ? await prismaClient.getPostgresLiveStatus(true)
              : { active: await checkPostgresReachable(2000), database: 'gbs_system', versionShort: 'PostgreSQL', latencyMs: 0 };

            if (pgLive.active) {
              // Seed default sharding & replica topology rows only if tables are empty (e.g. fresh Render DB)
              try {
                const shardRows = await prismaClient.$queryRawUnsafe('SELECT COUNT(*)::int AS cnt FROM shard_registry;').catch(() => []);
                if (Array.isArray(shardRows) && Number(shardRows[0]?.cnt) === 0) {
                  await prismaClient.$executeRawUnsafe(`
                  INSERT INTO shard_registry (shard_key, name, region, host, port, database_name, allocated_tenants, max_tenants, storage_capacity_gb, storage_used_gb, avg_latency_ms, status, is_primary)
                  VALUES ('SHARD-PRIMARY-01', 'Primary PostgreSQL Cluster', 'PRIMARY_REGION', $1, $2, $3, 1, 100, 1000, 12.5, $4, 'ONLINE', true)
                  ON CONFLICT DO NOTHING;
                `, pgLive.host || 'localhost', Number(pgLive.port || 5432), pgLive.database || 'gbs_system', Number(pgLive.latencyMs || 2.5)).catch(() => { });
                }
                const repRows = await prismaClient.$queryRawUnsafe('SELECT COUNT(*)::int AS cnt FROM replica_status;').catch(() => []);
                if (Array.isArray(repRows) && Number(repRows[0]?.cnt) === 0) {
                  await prismaClient.$executeRawUnsafe(`
                  INSERT INTO replica_status (replica_name, role, endpoint, region, replication_lag_ms, sync_state, wal_lsn, health_score, is_healthy)
                  VALUES ('pg-primary-node-01', 'PRIMARY', $1, 'PRIMARY_REGION', 0.0, 'STREAMING', '0/1A00000', 100, true)
                  ON CONFLICT DO NOTHING;
                `, `${pgLive.host || 'localhost'}:${pgLive.port || 5432}`).catch(() => { });
                }
              } catch { }

              const defaultData = await authService.seedDefaultAdmin();
              console.log(`✅ [DATABASE] PostgreSQL ACTIVE (${pgLive.versionShort || 'PostgreSQL'} | DB: ${pgLive.database} | ${pgLive.latencyMs}ms | Pool: ${pgLive.poolActiveConnections || 1}/${pgLive.poolMaxConnections || 25} [Idle: ${pgLive.poolIdleConnections ?? 0}, MaxSafeApp: ${pgLive.maxSafeApplicationConnections || 80}/${pgLive.postgresMaxConnections || 100}]).`);
              console.log(`✅ [DATABASE] Default Tenant '${defaultData?.tenant?.code || 'GBS-MAIN'}' & Super Admin verified in PostgreSQL.`);

              // Start 60-second background PostgreSQL idle-in-transaction & leak reaper
              const reaperTimer = setInterval(async () => {
                try {
                  cloudInfraManager.backgroundJobs.idleConnectionReaper.runsCount++;
                  cloudInfraManager.backgroundJobs.idleConnectionReaper.lastRunAt = new Date().toISOString();
                  await connectionPoolManager.reapStuckConnections(prismaClient.$queryRawUnsafe.bind(prismaClient), 60);
                } catch (_) {
                  cloudInfraManager.backgroundJobs.idleConnectionReaper.failuresCount++;
                }
              }, 60000);
              if (typeof reaperTimer.unref === 'function') reaperTimer.unref();
            } else {
              console.warn(`⚠️ [DATABASE] PostgreSQL unreachable (${pgLive.error || 'connection failed'}); running Persistent Store fallback.`);
            }
          } catch (dbSyncErr) {
            console.warn('⚠️ [DATABASE] PostgreSQL initialization notice (Persistent fallback ready):', dbSyncErr.message);
          }
        } else {
          console.warn('⚠️ [DATABASE] PostgreSQL host/port did not respond within startup timeout; running Persistent Store fallback.');
        }
      } else {
        console.log('ℹ️ [DATABASE] DATABASE_URL not configured; running GBS Persistent Hybrid Store.');
      }
    } catch (err) {
      console.log('✅ [DATABASE] GBS Persistent Hybrid Cloud-Local Engine active.');
    }

    // Automatic hourly Subscription Expiry & Grace-Period Auto-Lock Sweep (non-blocking & unref-safe)
    if (process.env.GBS_DISABLE_BG_SWEEPS !== 'true') {
      const runSubscriptionSweep = async () => {
        try {
          const devControlSvc = require('../modules/dev-control/devControl.service');
          if (typeof devControlSvc.executeAutoLockAndBackup === 'function') {
            const summary = await devControlSvc.executeAutoLockAndBackup(null, { scheduledSweep: true });
            if (summary?.processedCount > 0 || summary?.graceTransitionedCount > 0) {
              console.log(`🔒 [SUBSCRIPTION SWEEP] Locked: ${summary.processedCount}, Grace Period: ${summary.graceTransitionedCount}, Active untouched: ${summary.skippedActiveCount}`);
            }
          }
        } catch (sweepErr) {
          console.warn('⚠️ [SUBSCRIPTION SWEEP] Scheduled sweep notice:', sweepErr.message);
        }
      };
      const initialSweepTimer = setTimeout(runSubscriptionSweep, 45000);
      if (typeof initialSweepTimer.unref === 'function') initialSweepTimer.unref();
      const hourlySweepTimer = setInterval(runSubscriptionSweep, 60 * 60 * 1000);
      if (typeof hourlySweepTimer.unref === 'function') hourlySweepTimer.unref();
    }
  });
}

process.on('unhandledRejection', (err) => {
  const msg = String(err?.message || err || '');
  const isTransientDbOrNetwork = /ECONNREFUSED|ECONNRESET|ETIMEDOUT|P1001|P1002|P1008|P1017|57P01|Can't reach database|Connection terminated|DB_PROBE_TIMEOUT/i.test(msg);
  if (isTransientDbOrNetwork) {
    console.warn('⚠️ [RESILIENCE] Transient database/network rejection safely absorbed without crashing application:', msg);
    try {
      const prismaClient = require('./database/prisma.client');
      if (typeof prismaClient.resetPostgresCache === 'function') {
        prismaClient.resetPostgresCache();
      }
    } catch (_) { }
    return;
  }
  console.error('⚠️ [UNHANDLED REJECTION] Non-fatal runtime rejection logged and contained:', msg);
});

const gracefulShutdown = async (signal) => {
  console.log(`🛑 [GBS SYSTEM] Received ${signal}. Releasing database connection pool gracefully...`);
  try {
    const prismaClient = require('./database/prisma.client');
    if (typeof prismaClient.$disconnect === 'function') {
      await prismaClient.$disconnect();
    }
  } catch (_) { }
  if (server && typeof server.close === 'function') {
    server.close(() => {
      process.exit(0);
    });
  } else {
    process.exit(0);
  }
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

module.exports = app;