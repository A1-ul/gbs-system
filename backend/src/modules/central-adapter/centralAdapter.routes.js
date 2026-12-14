'use strict';

const express = require('express');
const centralAdapterService = require('./centralAdapter.service');

const router = express.Router();

// 1. Public adapter status summary (never leaks secrets or keys)
router.get('/status', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    status: 'success',
    data: centralAdapterService.getAdapterStatus()
  });
});

// 2. Real product health probe for Layer A active monitoring (never fabricates green)
router.get('/health', async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const health = await centralAdapterService.buildAdapterHealthReport();
    res.status(health.status === 'HEALTHY' ? 200 : 503).json({
      status: health.status === 'HEALTHY' ? 'success' : 'error',
      data: health
    });
  } catch (err) {
    next(err);
  }
});

// 3. Opt-in signed Ed25519 Layer A -> Layer B lifecycle command receiver
router.post('/commands', async (req, res, next) => {
  try {
    const result = await centralAdapterService.executeVerifiedCentralCommand(req.body);
    res.status(result.httpStatus).json(result.body);
  } catch (err) {
    next(err);
  }
});

// 4. Offline-capable Ed25519 GBS license certificate verifier
router.post('/license/verify', (req, res, next) => {
  try {
    const { envelope, expectedTenantId } = req.body || {};
    if (!envelope || !expectedTenantId || typeof expectedTenantId !== 'string') {
      return res.status(400).json({
        valid: false,
        status: 'error',
        code: 'INVALID_LICENSE_VERIFY_REQUEST',
        message: 'Both signed license envelope and expectedTenantId are required.'
      });
    }
    const result = centralAdapterService.verifyLocalTenantLicenseOffline(envelope, expectedTenantId.trim());
    return res.status(result.httpStatus).json(result.body);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
