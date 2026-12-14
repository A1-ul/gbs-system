'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const controller = require('./loginBackground.controller');
const { protect } = require('../../middleware/auth.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');

const preAuthResolveLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'error', message: 'Too many login background resolution requests. Please wait a moment.' }
});

const mediaDeliveryLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 1200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'error', message: 'Too many image delivery requests. Please retry shortly.' }
});

// 1. Public Pre-Authentication Resolution, Immutable Signed Media Delivery & Multi-Product Adapter Endpoints
// Mounted under /api/v1/auth/login-background and /api/v1/login-background
const publicLoginBgRouter = express.Router();
publicLoginBgRouter.post('/resolve', preAuthResolveLimiter, controller.resolveLoginBackground);
publicLoginBgRouter.get('/media/:token', mediaDeliveryLimiter, controller.serveLoginBackgroundMedia);
publicLoginBgRouter.get('/adapters/contract', controller.getAdapterIntegrationContract);
publicLoginBgRouter.get(
  '/adapters/products',
  protect,
  restrictTo('DEVELOPER', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR'),
  controller.getRegisteredProductsSummary
);
publicLoginBgRouter.post(
  '/adapters/accounts/sync',
  protect,
  restrictTo('DEVELOPER', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR'),
  controller.syncAdapterAccounts
);
publicLoginBgRouter.put(
  '/adapters/accounts/photo',
  protect,
  restrictTo('DEVELOPER'),
  controller.upsertAdapterAccountPhoto
);
publicLoginBgRouter.delete(
  '/adapters/accounts/photo',
  protect,
  restrictTo('DEVELOPER'),
  controller.deleteAdapterAccountPhoto
);
publicLoginBgRouter.patch(
  '/adapters/tenants/policy',
  protect,
  restrictTo('DEVELOPER', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR'),
  controller.updateAdapterTenantPolicy
);

// 2. Authenticated Self-Service Profile Photo & Preference Router
// Mounted under /api/v1/profile/login-background
const profileLoginBgRouter = express.Router();
profileLoginBgRouter.use(protect);
profileLoginBgRouter.get('/', controller.getMyLoginBackgroundStatus);
profileLoginBgRouter.put('/photo', controller.uploadMyLoginBackgroundPhoto);
profileLoginBgRouter.delete('/photo', controller.deleteMyLoginBackgroundPhoto);
profileLoginBgRouter.patch('/preference', controller.updateMyLoginBackgroundPreference);

module.exports = {
  publicLoginBgRouter,
  profileLoginBgRouter
};
