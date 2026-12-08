'use strict';

const express = require('express');
const router = express.Router();
const { protect } = require('../../middleware/auth.middleware');
const presenceRegistry = require('../../core/presence/presenceRegistry');

/**
 * GET /api/v1/presence/online
 * Returns strictly tenant-isolated online/offline user availability PLUS
 * sanitized System Developer Support Desk online status (ONLINE / OFFLINE only,
 * NEVER exposing developer private info or activity logs).
 */
router.get('/online', protect, async (req, res, next) => {
  try {
    const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
    const snapshot = await presenceRegistry.getTenantPresenceSnapshot(tid, req.user);
    return res.status(200).json({
      status: 'success',
      data: snapshot
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/v1/presence/heartbeat
 * Marks the authenticated caller actively online right now.
 */
router.post('/heartbeat', protect, (req, res) => {
  presenceRegistry.markHttpActive(req.user);
  const role = String(req.user?.role || '').toUpperCase();
  return res.status(200).json({
    status: 'success',
    data: {
      isOnline: true,
      role,
      developerOnline: presenceRegistry.isDeveloperCurrentlyOnline(),
      serverTime: new Date().toISOString()
    }
  });
});

/**
 * POST /api/v1/presence/offline
 * Marks the authenticated caller offline immediately on logout or tab exit.
 */
router.post('/offline', protect, (req, res) => {
  presenceRegistry.markExplicitOffline(req.user);
  return res.status(200).json({
    status: 'success',
    data: { isOnline: false, timestamp: new Date().toISOString() }
  });
});

module.exports = router;
