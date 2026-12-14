'use strict';

const crypto = require('crypto');
const { auditTracker } = require('../../rcce/auditTracker');
const { validateAndDecodeProfileImage } = require('./imageValidation.util');
const loginBgService = require('./loginBackground.service');
const {
  PRODUCT_CATALOG,
  normalizeProductId,
  buildOwnerAccountKey,
  upsertProductAdapterAccountPersistent,
  flushExternalAccountsToDisk,
  listRegisteredProductsSummary
} = require('./productAdapters');

function extractReqAuditCtx(req) {
  return {
    ipAddress: req.ip || req.headers?.['x-forwarded-for'] || '127.0.0.1',
    userAgent: req.headers?.['user-agent'] || 'GBS-Client',
    requestId: req.requestId || req.headers?.['x-request-id'] || null
  };
}

function assertSelfOwnershipOrReject(req) {
  const sources = [req.body || {}, req.query || {}];
  const reqUserId = req.user?.id !== undefined ? String(req.user.id).trim() : '';
  const reqEmail = String(req.user?.email || '').trim().toLowerCase();
  const reqTenantId = String(req.user?.tenantId || req.user?.tenant?.id || 1).trim();

  for (const src of sources) {
    if (src.targetUserId !== undefined && src.targetUserId !== null && String(src.targetUserId).trim() !== '' && String(src.targetUserId).trim() !== reqUserId) {
      return { ok: false, reason: 'Cross-user targetUserId access or modification forbidden.' };
    }
    if (src.userId !== undefined && src.userId !== null && String(src.userId).trim() !== '' && String(src.userId).trim() !== reqUserId) {
      return { ok: false, reason: 'Cross-user userId access or modification forbidden.' };
    }
    if (src.targetEmail !== undefined && src.targetEmail !== null && String(src.targetEmail).trim() !== '' && String(src.targetEmail).trim().toLowerCase() !== reqEmail) {
      return { ok: false, reason: 'Cross-user targetEmail access or modification forbidden.' };
    }
    if (src.email !== undefined && src.email !== null && String(src.email).trim() !== '' && String(src.email).trim().toLowerCase() !== reqEmail) {
      return { ok: false, reason: 'Cross-user email access or modification forbidden.' };
    }
    if (src.tenantId !== undefined && src.tenantId !== null && String(src.tenantId).trim() !== '' && String(src.tenantId).trim() !== reqTenantId) {
      return { ok: false, reason: 'Cross-tenant access or modification forbidden.' };
    }
    if (src.ownerAccountKey !== undefined && src.ownerAccountKey !== null && String(src.ownerAccountKey).trim() !== '') {
      const ownDesc = loginBgService.buildOwnerDescriptorFromReqUser(req.user, src.productId);
      if (String(src.ownerAccountKey).trim() !== ownDesc.ownerAccountKey) {
        return { ok: false, reason: 'Cross-user ownerAccountKey access or modification forbidden.' };
      }
    }
  }
  return { ok: true };
}

/**
 * POST /api/v1/auth/login-background/resolve
 * Pre-authentication privacy-preserving resolver.
 * Never discloses PII or authentication state; returns STANDARD or signed PERSONALISED mediaUrl.
 */
const resolveLoginBackground = async (req, res, next) => {
  try {
    const body = req.body || {};
    const identifier = body.identifier || body.email || body.username || body.staffId || '';
    const productId = body.productId || 'GBS_SCHOOL';
    const tenantId = body.tenantId || null;
    const tenantCode = body.tenantCode || null;

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');

    const result = await loginBgService.resolvePreAuthLoginBackground({
      identifier,
      productId,
      tenantId,
      tenantCode
    });

    return res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/v1/auth/login-background/media/:token
 * Serves an owner-validated HD profile image using an HMAC-signed opaque token & version cache key.
 */
const serveLoginBackgroundMedia = async (req, res) => {
  const token = req.params?.token;
  const auditCtx = extractReqAuditCtx(req);

  const decoded = loginBgService.verifyMediaToken(token);
  if (!decoded) {
    loginBgService.SERVICE_METRICS.securityBlocks += 1;
    auditTracker.logActivity({
      userRole: 'PRE_AUTH',
      action: 'UNAUTHORISED_IMAGE_ACCESS',
      module: 'LOGIN_BACKGROUND',
      outcome: 'BLOCKED',
      statusCode: 403,
      details: 'Invalid or expired media token rejected.',
      ...auditCtx
    }).catch(() => { });
    return res.status(403).json({
      status: 'fail',
      code: 'INVALID_OR_EXPIRED_MEDIA_TOKEN',
      message: 'Image access token is invalid or expired.'
    });
  }

  try {
    const row = await loginBgService.getImageById({
      imageId: decoded.iid,
      expectedVersion: decoded.v
    });

    if (!row || !row.hdImageData || !row.isApproved) {
      auditTracker.logActivity({
        userRole: 'PRE_AUTH',
        tenantId: decoded.tid,
        action: 'IMAGE_RETRIEVAL_FAILURE',
        module: 'LOGIN_BACKGROUND',
        affectedRecord: String(decoded.iid),
        outcome: 'FAILED',
        statusCode: 404,
        details: 'Image missing, removed, or superseded by newer version.',
        ...auditCtx
      }).catch(() => { });
      return res.status(404).json({
        status: 'fail',
        code: 'PROFILE_IMAGE_NOT_FOUND',
        message: 'Requested profile image is unavailable.'
      });
    }

    // Re-verify image ownership + tenant isolation + personalisation policy at fetch time
    const expectedOwnerDigest = crypto
      .createHash('sha256')
      .update(String(row.ownerAccountKey || ''))
      .digest('hex')
      .slice(0, 16);

    if (
      expectedOwnerDigest !== decoded.od ||
      normalizeProductId(row.productId) !== normalizeProductId(decoded.pid) ||
      Number(row.tenantId) !== Number(decoded.tid)
    ) {
      loginBgService.SERVICE_METRICS.securityBlocks += 1;
      auditTracker.logActivity({
        userRole: 'PRE_AUTH',
        tenantId: decoded.tid,
        action: 'TENANT_ISOLATION_VIOLATION',
        module: 'LOGIN_BACKGROUND',
        affectedRecord: String(decoded.iid),
        outcome: 'BLOCKED',
        statusCode: 403,
        details: 'Token ownership or tenant mismatch blocked at media boundary.',
        ...auditCtx
      }).catch(() => { });
      return res.status(403).json({
        status: 'fail',
        code: 'IMAGE_OWNERSHIP_MISMATCH',
        message: 'Access denied.'
      });
    }

    const policyOk = await loginBgService.isTenantPolicyEnabled(row.productId, row.tenantId);
    const prefOk = loginBgService.isUserPrefEnabledFromIndex(row.ownerAccountKey, true);
    if (!policyOk || !prefOk) {
      return res.status(404).json({
        status: 'fail',
        code: 'PERSONALISATION_DISABLED',
        message: 'Personalised login background is currently disabled for this account.'
      });
    }

    const etag = `"v${row.imageVersion}-${String(row.sha256 || '').slice(0, 16)}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.setHeader('Vary', 'Origin');
    if (req.headers['if-none-match'] === etag) {
      return res.status(304).end();
    }

    const buf = Buffer.isBuffer(row.hdImageData) ? row.hdImageData : Buffer.from(row.hdImageData);
    loginBgService.SERVICE_METRICS.mediaServed += 1;

    res.setHeader('Content-Type', row.mimeType || 'image/jpeg');
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

    return res.status(200).send(buf);
  } catch (err) {
    loginBgService.SERVICE_METRICS.storageErrors += 1;
    auditTracker.logActivity({
      userRole: 'SYSTEM',
      tenantId: decoded.tid,
      action: 'IMAGE_SERVICE_ERROR',
      module: 'LOGIN_BACKGROUND',
      outcome: 'FAILED',
      statusCode: 500,
      details: err?.message || 'Media streaming failure',
      ...auditCtx
    }).catch(() => { });
    return res.status(500).json({
      status: 'error',
      code: 'IMAGE_MEDIA_DELIVERY_ERROR',
      message: 'Failed to retrieve profile image.'
    });
  }
};

/**
 * GET /api/v1/profile/login-background
 * Returns authenticated user's own personalised login background status, version & HD preview URL.
 */
const getMyLoginBackgroundStatus = async (req, res, next) => {
  const ownership = assertSelfOwnershipOrReject(req);
  if (!ownership.ok) {
    loginBgService.SERVICE_METRICS.securityBlocks += 1;
    await auditTracker.logActivity({
      userId: Number.isInteger(Number(req.user?.id)) ? Number(req.user.id) : null,
      userRole: req.user?.role,
      tenantId: req.tenantId || req.user?.tenantId || 1,
      action: 'UNAUTHORISED_IMAGE_ACCESS',
      module: 'LOGIN_BACKGROUND',
      outcome: 'BLOCKED',
      statusCode: 403,
      details: ownership.reason,
      ...extractReqAuditCtx(req)
    }).catch(() => { });
    return res.status(403).json({
      status: 'fail',
      code: 'FORBIDDEN_CROSS_USER_IMAGE_ACCESS',
      message: ownership.reason
    });
  }

  try {
    const productId = req.query?.productId || req.user?.productId || 'GBS_SCHOOL';
    const owner = loginBgService.buildOwnerDescriptorFromReqUser(req.user, productId);

    const [tenantPolicyEnabled, imageMeta] = await Promise.all([
      loginBgService.isTenantPolicyEnabled(owner.productId, owner.tenantId),
      loginBgService.getImageRecordByOwner({
        productId: owner.productId,
        tenantId: owner.tenantId,
        ownerAccountKey: owner.ownerAccountKey,
        includeBinary: false,
        email: owner.email,
        rawUserId: owner.rawUserId
      })
    ]);

    const personalisedEnabled = loginBgService.isUserPrefEnabledFromIndex(
      owner.ownerAccountKey,
      req.user?.personalisedLoginBackgroundEnabled !== false
    );

    let previewUrl = null;
    if (imageMeta && imageMeta.isApproved && tenantPolicyEnabled && personalisedEnabled) {
      const token = loginBgService.signMediaToken({
        imageId: imageMeta.id,
        productId: owner.productId,
        tenantId: owner.tenantId,
        ownerAccountKey: owner.ownerAccountKey,
        imageVersion: imageMeta.imageVersion
      });
      previewUrl = `/api/v1/auth/login-background/media/${token}?v=${imageMeta.imageVersion}`;
    }

    return res.status(200).json({
      status: 'success',
      data: {
        productId: owner.productId,
        tenantId: owner.tenantId,
        hasCustomPhoto: Boolean(imageMeta),
        personalisedLoginBackgroundEnabled: personalisedEnabled,
        tenantPolicyEnabled,
        effectiveMode: imageMeta && personalisedEnabled && tenantPolicyEnabled ? 'PERSONALISED' : 'STANDARD',
        imageVersion: imageMeta?.imageVersion || 0,
        mimeType: imageMeta?.mimeType || null,
        width: imageMeta?.width || 0,
        height: imageMeta?.height || 0,
        isHd: imageMeta ? Math.max(imageMeta.width || 0, imageMeta.height || 0) >= 720 : true,
        updatedAt: imageMeta?.updatedAt || null,
        previewUrl
      }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * PUT /api/v1/profile/login-background/photo
 * Uploads or replaces the authenticated user's OWN HD profile photograph for both dashboard/ID card & login background.
 */
const uploadMyLoginBackgroundPhoto = async (req, res, next) => {
  const auditCtx = extractReqAuditCtx(req);
  const ownership = assertSelfOwnershipOrReject(req, res);
  if (!ownership.ok) {
    loginBgService.SERVICE_METRICS.securityBlocks += 1;
    await auditTracker.logActivity({
      userId: Number.isInteger(Number(req.user?.id)) ? Number(req.user.id) : null,
      userRole: req.user?.role,
      tenantId: req.tenantId || req.user?.tenantId || 1,
      action: 'UNAUTHORISED_IMAGE_ACCESS',
      module: 'LOGIN_BACKGROUND',
      outcome: 'BLOCKED',
      statusCode: 403,
      details: ownership.reason,
      ...auditCtx
    }).catch(() => { });
    return res.status(403).json({
      status: 'fail',
      code: 'FORBIDDEN_CROSS_USER_IMAGE_UPDATE',
      message: ownership.reason
    });
  }

  try {
    const rawPhoto = req.body?.photoDataUrl || req.body?.imageDataUrl || req.body?.photoUrl || '';
    const validated = validateAndDecodeProfileImage(rawPhoto);
    if (!validated.valid) {
      return res.status(400).json({
        status: 'fail',
        code: validated.code,
        message: validated.message
      });
    }

    const owner = loginBgService.buildOwnerDescriptorFromReqUser(req.user, req.body?.productId);
    const savedMeta = await loginBgService.saveUserPhotoRecord({
      ...owner,
      validatedImage: validated,
      syncIdCard: true,
      auditAction: 'AUTO',
      ...auditCtx
    });

    const token = loginBgService.signMediaToken({
      imageId: savedMeta.id,
      productId: owner.productId,
      tenantId: owner.tenantId,
      ownerAccountKey: owner.ownerAccountKey,
      imageVersion: savedMeta.imageVersion
    });

    const tenantPolicyEnabled = await loginBgService.isTenantPolicyEnabled(owner.productId, owner.tenantId);
    const personalisedEnabled = loginBgService.isUserPrefEnabledFromIndex(owner.ownerAccountKey, true);

    return res.status(200).json({
      status: 'success',
      code: 'LOGIN_BACKGROUND_PHOTO_UPDATED',
      message: `HD profile photograph saved (${savedMeta.width}x${savedMeta.height}) and synchronized with your personalised login background.`,
      data: {
        imageId: savedMeta.id,
        productId: owner.productId,
        tenantId: owner.tenantId,
        imageVersion: savedMeta.imageVersion,
        width: savedMeta.width,
        height: savedMeta.height,
        mimeType: savedMeta.mimeType,
        personalisedLoginBackgroundEnabled: personalisedEnabled,
        tenantPolicyEnabled,
        previewUrl: `/api/v1/auth/login-background/media/${token}?v=${savedMeta.imageVersion}`
      }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * DELETE /api/v1/profile/login-background/photo
 * Removes the authenticated user's OWN uploaded profile photo & restores standard GBS HD background.
 */
const deleteMyLoginBackgroundPhoto = async (req, res, next) => {
  const auditCtx = extractReqAuditCtx(req);
  const ownership = assertSelfOwnershipOrReject(req);
  if (!ownership.ok) {
    loginBgService.SERVICE_METRICS.securityBlocks += 1;
    await auditTracker.logActivity({
      userId: Number.isInteger(Number(req.user?.id)) ? Number(req.user.id) : null,
      userRole: req.user?.role,
      tenantId: req.tenantId || req.user?.tenantId || 1,
      action: 'UNAUTHORISED_IMAGE_ACCESS',
      module: 'LOGIN_BACKGROUND',
      outcome: 'BLOCKED',
      statusCode: 403,
      details: ownership.reason,
      ...auditCtx
    }).catch(() => { });
    return res.status(403).json({
      status: 'fail',
      code: 'FORBIDDEN_CROSS_USER_IMAGE_DELETE',
      message: ownership.reason
    });
  }

  try {
    const owner = loginBgService.buildOwnerDescriptorFromReqUser(req.user, req.query?.productId || req.body?.productId);
    const out = await loginBgService.removeUserPhotoRecord({
      ...owner,
      ...auditCtx
    });

    return res.status(200).json({
      status: 'success',
      code: 'LOGIN_BACKGROUND_PHOTO_REMOVED',
      message: 'Profile photograph removed. Standard HD GBS login background restored.',
      data: {
        removed: out.removed,
        effectiveMode: 'STANDARD',
        previewUrl: null
      }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * PATCH /api/v1/profile/login-background/preference
 * Enables or disables personalised login background for authenticated user ONLY.
 */
const updateMyLoginBackgroundPreference = async (req, res, next) => {
  const auditCtx = extractReqAuditCtx(req);
  const ownership = assertSelfOwnershipOrReject(req);
  if (!ownership.ok) {
    loginBgService.SERVICE_METRICS.securityBlocks += 1;
    await auditTracker.logActivity({
      userId: Number.isInteger(Number(req.user?.id)) ? Number(req.user.id) : null,
      userRole: req.user?.role,
      tenantId: req.tenantId || req.user?.tenantId || 1,
      action: 'UNAUTHORISED_IMAGE_ACCESS',
      module: 'LOGIN_BACKGROUND',
      outcome: 'BLOCKED',
      statusCode: 403,
      details: ownership.reason,
      ...auditCtx
    }).catch(() => { });
    return res.status(403).json({
      status: 'fail',
      code: 'FORBIDDEN_CROSS_USER_PREFERENCE_UPDATE',
      message: ownership.reason
    });
  }

  try {
    const { enabled } = req.body || {};
    if (typeof enabled !== 'boolean') {
      return res.status(400).json({ status: 'fail', message: 'Boolean field "enabled" is required.' });
    }
    const owner = loginBgService.buildOwnerDescriptorFromReqUser(req.user, req.body?.productId);
    const updatedPref = await loginBgService.setUserPersonalisationPreference(owner, enabled, extractReqAuditCtx(req));
    return res.status(200).json({
      status: 'success',
      message: `Personalised login background ${updatedPref ? 'enabled' : 'disabled'} for your account.`,
      data: {
        personalisedLoginBackgroundEnabled: updatedPref
      }
    });
  } catch (err) {
    next(err);
  }
};

const getTenantLoginBackgroundPolicy = async (req, res, next) => {
  try {
    const productId = req.query?.productId || 'GBS_SCHOOL';
    const tenantId = req.tenantId || req.user?.tenantId || 1;
    const stats = await loginBgService.getTenantPolicyAndStats({ productId, tenantId });
    return res.status(200).json({ status: 'success', data: stats });
  } catch (err) {
    next(err);
  }
};

const updateTenantLoginBackgroundPolicy = async (req, res, next) => {
  try {
    const { enabled, productId = 'GBS_SCHOOL' } = req.body || {};
    if (typeof enabled !== 'boolean') {
      return res.status(400).json({ status: 'fail', message: 'Boolean field "enabled" is required.' });
    }
    const tenantId = req.tenantId || req.user?.tenantId || 1;
    const result = await loginBgService.setTenantBackgroundPolicy({
      productId,
      tenantId,
      enabled,
      actor: req.user || {}
    });
    return res.status(200).json({
      status: 'success',
      message: `Organisation personalised login background policy ${result.allowPersonalisedLoginBackgrounds ? 'enabled' : 'disabled'}.`,
      data: result
    });
  } catch (err) {
    next(err);
  }
};

const getDevLoginBackgroundHealth = async (_req, res) => {
  const health = loginBgService.getPlatformHealthTelemetry();
  return res.status(200).json({
    status: 'success',
    data: {
      ...health,
      supportedProducts: Array.from(PRODUCT_CATALOG.values())
    }
  });
};

const updateDevGlobalLoginBackgroundSetting = async (req, res) => {
  const { globalEnabled } = req.body || {};
  if (typeof globalEnabled !== 'boolean') {
    return res.status(400).json({ status: 'fail', message: 'Boolean field "globalEnabled" is required.' });
  }
  const result = loginBgService.setGlobalPlatformEnabled(globalEnabled);
  await auditTracker.logActivity({
    userRole: 'DEVELOPER',
    action: 'GLOBAL_LOGIN_BACKGROUND_SETTING_CHANGED',
    module: 'DEV_CONTROL',
    outcome: 'SUCCESS',
    details: `Platform global personalised login background setting set to ${result.globalEnabled ? 'ENABLED' : 'DISABLED'}.`
  }).catch(() => { });
  return res.status(200).json({
    status: 'success',
    message: `Global personalised login backgrounds ${result.globalEnabled ? 'enabled' : 'disabled'}.`,
    data: result
  });
};

/**
 * GET /api/v1/login-background/adapters/contract
 * Public technical integration specification for external & future GBS products (zero PII).
 */
const getAdapterIntegrationContract = async (_req, res) => {
  return res.status(200).json({
    status: 'success',
    data: {
      contractVersion: '1.0.0',
      isolationKey: ['productId', 'tenantId', 'ownerAccountKey'],
      supportedProducts: Array.from(PRODUCT_CATALOG.values()),
      preAuthEndpoints: {
        resolve: 'POST /api/v1/auth/login-background/resolve',
        media: 'GET /api/v1/auth/login-background/media/:token?v=<imageVersion>'
      },
      authenticatedProfileEndpoints: {
        status: 'GET /api/v1/profile/login-background',
        uploadPhoto: 'PUT /api/v1/profile/login-background/photo',
        removePhoto: 'DELETE /api/v1/profile/login-background/photo',
        updatePreference: 'PATCH /api/v1/profile/login-background/preference'
      },
      adapterEndpoints: {
        productsSummary: 'GET /api/v1/login-background/adapters/products',
        syncAccounts: 'POST /api/v1/login-background/adapters/accounts/sync',
        upsertAdapterPhoto: 'PUT /api/v1/login-background/adapters/accounts/photo',
        removeAdapterPhoto: 'DELETE /api/v1/login-background/adapters/accounts/photo',
        updateTenantPolicy: 'PATCH /api/v1/login-background/adapters/tenants/policy'
      },
      securityGuarantees: [
        'Never assigns login background by role, job title, or department.',
        'Strict (productId, tenantId) boundary isolation with multi-tenant ambiguity protection.',
        'Magic-byte JPEG/PNG/WebP content validation (max 4 MB, HD preserved up to 1920px).',
        'HMAC-SHA256 signed opaque media tokens with immutable versioned cache invalidation.',
        'Authentication remains 100% independent of image availability.'
      ]
    }
  });
};

const getRegisteredProductsSummary = async (_req, res) => {
  return res.status(200).json({
    status: 'success',
    data: {
      products: listRegisteredProductsSummary()
    }
  });
};

/**
 * POST /api/v1/login-background/adapters/accounts/sync
 * Persists individual accounts into the multi-product adapter directory with strict tenant isolation.
 */
const syncAdapterAccounts = async (req, res, next) => {
  try {
    const callerRole = String(req.user?.role || '').trim().toUpperCase();
    const isDev = callerRole === 'DEVELOPER';
    const callerTenantId = parseInt(req.user?.tenantId || req.user?.tenant?.id || 1, 10) || 1;
    const body = req.body || {};
    const productId = normalizeProductId(body.productId || 'GBS_SCHOOL');
    const items = Array.isArray(body.accounts) ? body.accounts : (body.account ? [body.account] : [body]);

    if (!items.length) {
      return res.status(400).json({ status: 'fail', message: 'At least one account record is required.' });
    }
    if (items.length > 500) {
      return res.status(400).json({ status: 'fail', message: 'Batch limit exceeded (max 500 accounts per sync request).' });
    }

    const synced = [];
    for (const item of items) {
      const targetTid = parseInt(item.tenantId ?? body.tenantId ?? callerTenantId, 10) || callerTenantId;
      if (!isDev && (productId !== 'GBS_SCHOOL' || targetTid !== callerTenantId)) {
        loginBgService.SERVICE_METRICS.securityBlocks += 1;
        await auditTracker.logActivity({
          userRole: callerRole,
          tenantId: callerTenantId,
          action: 'TENANT_ISOLATION_VIOLATION',
          module: 'LOGIN_BACKGROUND',
          outcome: 'BLOCKED',
          statusCode: 403,
          details: `Cross-tenant/cross-product adapter sync attempt blocked (${productId}, tenant ${targetTid}).`,
          ...extractReqAuditCtx(req)
        }).catch(() => { });
        return res.status(403).json({
          status: 'fail',
          code: 'CROSS_TENANT_ADAPTER_FORBIDDEN',
          message: 'Cross-tenant or cross-product account synchronization is forbidden.'
        });
      }

      const saved = await upsertProductAdapterAccountPersistent(
        {
          productId,
          tenantId: targetTid,
          tenantCode: item.tenantCode || body.tenantCode || `${productId}-${targetTid}`,
          accountId: item.accountId || item.id || item.email || item.username || item.staffId,
          email: item.email || '',
          username: item.username || '',
          staffId: item.staffId || item.employeeId || '',
          role: item.role || 'STAFF',
          isActive: item.isActive !== false,
          isLocked: Boolean(item.isLocked),
          personalisedLoginBackgroundEnabled: item.personalisedLoginBackgroundEnabled !== false
        },
        { skipDiskFlush: true }
      );
      synced.push({
        id: saved.id,
        productId: saved.productId,
        tenantId: saved.tenantId,
        tenantCode: saved.tenantCode,
        accountId: saved.accountId,
        ownerAccountKey: saved.ownerAccountKey
      });
    }
    if (synced.length > 0) {
      flushExternalAccountsToDisk();
    }

    return res.status(200).json({
      status: 'success',
      message: `${synced.length} account(s) synchronized to ${productId} adapter registry.`,
      data: { syncedCount: synced.length, accounts: synced }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * PUT /api/v1/login-background/adapters/accounts/photo (Developer / Platform Adapter Service)
 */
const upsertAdapterAccountPhoto = async (req, res, next) => {
  try {
    const body = req.body || {};
    const productId = normalizeProductId(body.productId || 'GBS_HOSPITAL');
    const tenantId = parseInt(body.tenantId, 10);
    if (!Number.isInteger(tenantId) || tenantId <= 0) {
      return res.status(400).json({ status: 'fail', message: 'Valid positive integer tenantId is required.' });
    }
    const accountId = String(body.accountId || '').trim();
    const email = body.email ? String(body.email).trim().toLowerCase() : null;
    const username = body.username ? String(body.username).trim().toLowerCase() : null;
    if (!accountId && !email && !username) {
      return res.status(400).json({ status: 'fail', message: 'accountId, email, or username is required.' });
    }

    const validated = validateAndDecodeProfileImage(body.photoDataUrl || body.imageDataUrl || '');
    if (!validated.valid) {
      return res.status(400).json({ status: 'fail', code: validated.code, message: validated.message });
    }

    const ownerAccountKey = buildOwnerAccountKey({ productId, tenantId, userId: accountId, email, username });
    const saved = await loginBgService.saveUserPhotoRecord({
      productId,
      tenantId,
      ownerAccountKey,
      rawUserId: accountId || email || username,
      email,
      role: String(body.role || 'STAFF').toUpperCase(),
      validatedImage: validated,
      syncIdCard: false,
      auditAction: 'AUTO',
      ...extractReqAuditCtx(req)
    });

    const token = loginBgService.signMediaToken({
      imageId: saved.id,
      productId,
      tenantId,
      ownerAccountKey,
      imageVersion: saved.imageVersion
    });

    return res.status(200).json({
      status: 'success',
      data: {
        imageId: saved.id,
        productId,
        tenantId,
        imageVersion: saved.imageVersion,
        width: saved.width,
        height: saved.height,
        previewUrl: `/api/v1/auth/login-background/media/${token}?v=${saved.imageVersion}`
      }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * DELETE /api/v1/login-background/adapters/accounts/photo
 */
const deleteAdapterAccountPhoto = async (req, res, next) => {
  try {
    const src = { ...(req.query || {}), ...(req.body || {}) };
    const productId = normalizeProductId(src.productId || 'GBS_HOSPITAL');
    const tenantId = parseInt(src.tenantId, 10);
    if (!Number.isInteger(tenantId) || tenantId <= 0) {
      return res.status(400).json({ status: 'fail', message: 'Valid positive integer tenantId is required.' });
    }
    const ownerAccountKey = buildOwnerAccountKey({
      productId,
      tenantId,
      userId: src.accountId || null,
      email: src.email || null,
      username: src.username || null
    });
    const out = await loginBgService.removeUserPhotoRecord({
      productId,
      tenantId,
      ownerAccountKey,
      rawUserId: src.accountId || null,
      email: src.email || null,
      role: 'ADAPTER_ADMIN',
      ...extractReqAuditCtx(req)
    });
    return res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
};

/**
 * PATCH /api/v1/login-background/adapters/tenants/policy
 */
const updateAdapterTenantPolicy = async (req, res, next) => {
  try {
    const callerRole = String(req.user?.role || '').trim().toUpperCase();
    const isDev = callerRole === 'DEVELOPER';
    const callerTenantId = parseInt(req.user?.tenantId || req.user?.tenant?.id || 1, 10) || 1;
    const { productId = 'GBS_SCHOOL', tenantId, enabled } = req.body || {};
    const pid = normalizeProductId(productId);
    const tid = parseInt(tenantId ?? callerTenantId, 10) || callerTenantId;

    if (typeof enabled !== 'boolean') {
      return res.status(400).json({ status: 'fail', message: 'Boolean field "enabled" is required.' });
    }
    if (!isDev && (pid !== 'GBS_SCHOOL' || tid !== callerTenantId)) {
      loginBgService.SERVICE_METRICS.securityBlocks += 1;
      return res.status(403).json({
        status: 'fail',
        code: 'CROSS_TENANT_POLICY_FORBIDDEN',
        message: 'Cannot modify login background policy for another organisation or product.'
      });
    }

    const updated = await loginBgService.setTenantBackgroundPolicy({
      productId: pid,
      tenantId: tid,
      enabled,
      actor: req.user || {}
    });
    return res.status(200).json({ status: 'success', data: updated });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  resolveLoginBackground,
  serveLoginBackgroundMedia,
  getMyLoginBackgroundStatus,
  uploadMyLoginBackgroundPhoto,
  deleteMyLoginBackgroundPhoto,
  updateMyLoginBackgroundPreference,
  getTenantLoginBackgroundPolicy,
  updateTenantLoginBackgroundPolicy,
  getDevLoginBackgroundHealth,
  updateDevGlobalLoginBackgroundSetting,
  getAdapterIntegrationContract,
  getRegisteredProductsSummary,
  syncAdapterAccounts,
  upsertAdapterAccountPhoto,
  deleteAdapterAccountPhoto,
  updateAdapterTenantPolicy
};
