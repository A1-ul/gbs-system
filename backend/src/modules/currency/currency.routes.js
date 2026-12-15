'use strict';

const express = require('express');
const router = express.Router();
const { protect } = require('../../middleware/auth.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');
const { tenantStatusGuard, tenantIsolationGuard } = require('../../middleware/tenant.middleware');
const currencyService = require('./currency.service');

// Public / authenticated catalog of all supported world country currencies
router.get('/catalog', (req, res) => {
  res.status(200).json({
    success: true,
    status: 'success',
    code: 'CURRENCY_CATALOG_READY',
    data: {
      currencies: currencyService.getCatalog(),
      total: currencyService.CURRENCY_CATALOG.length
    }
  });
});

router.all('/catalog', (req, res) => {
  res.setHeader('Allow', 'GET');
  res.status(405).json({
    success: false,
    status: 'fail',
    code: 'HTTP_METHOD_NOT_ALLOWED',
    message: `HTTP method ${req.method} is not allowed on /api/v1/currency/catalog. Allowed: GET`
  });
});

// All operational currency endpoints require valid authentication
router.use(protect);

// Tenant preferred country currency (readable by ALL authenticated institutional roles & Developer — zero spurious 403s)
router.get('/tenant', tenantStatusGuard, tenantIsolationGuard, (req, res, next) => {
  try {
    const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
    const data = currencyService.getTenantCurrency(tid);
    res.status(200).json({
      success: true,
      status: 'success',
      code: 'TENANT_CURRENCY_FETCHED',
      data
    });
  } catch (err) {
    next(err);
  }
});

// Accountant or Headmaster sets/confirms the school's preferred country currency (reflects system-wide & in Headmaster audit)
router.put(
  '/tenant',
  tenantStatusGuard,
  tenantIsolationGuard,
  restrictTo('ACCOUNTANT', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'),
  (req, res, next) => {
    try {
      const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
      const updated = currencyService.setTenantCurrency(tid, req.body || {}, req.user);
      res.status(200).json({
        success: true,
        status: 'success',
        code: 'FINANCE_CURRENCY_UPDATED',
        message: `School accounting currency updated to ${updated.flag} ${updated.currencyCode} (${updated.currencySymbol}) and synchronized across the entire institution & Headmaster audit reports.`,
        data: updated
      });
    } catch (err) {
      next(err);
    }
  }
);

// Current exchange rates matrix (USD base + GHS cross-rates + rate audit history; auto-refreshes stale feed)
router.get('/rates', async (req, res, next) => {
  try {
    const snapshot = await currencyService.ensureFreshRatesIfStale({ waitMs: 2500 });
    res.status(200).json({
      success: true,
      status: 'success',
      code: 'CURRENCY_RATES_FETCHED',
      data: snapshot
    });
  } catch (err) {
    next(err);
  }
});

// Convert any amount between any two supported currencies (e.g. USD -> GHS Cedis)
router.post('/convert', async (req, res, next) => {
  try {
    await currencyService.ensureFreshRatesIfStale({ waitMs: 2000 });
    const { amount, from, to } = req.body || {};
    const result = currencyService.convertCurrency({ amount, from, to });
    res.status(200).json({
      success: true,
      status: 'success',
      code: 'CURRENCY_CONVERTED',
      data: result
    });
  } catch (err) {
    next(err);
  }
});

// Strictly Developer-only: Refresh latest live market FX rates and log changes
router.post('/developer/refresh', restrictTo('DEVELOPER'), async (req, res, next) => {
  try {
    const result = await currencyService.refreshLiveMarketRates(req.user);
    res.status(200).json({
      success: true,
      status: 'success',
      code: 'DEV_FX_RATES_REFRESHED',
      message: result.refreshedFromLiveFeed
        ? `Live market exchange rates refreshed and verified (${result.changedCurrencies} currency rate update(s)).`
        : result.warning,
      data: result
    });
  } catch (err) {
    next(err);
  }
});

// Strictly Developer-only: Verify or override an official exchange rate per 1 USD with audit history
router.post('/developer/verify-rate', restrictTo('DEVELOPER'), (req, res, next) => {
  try {
    const snapshot = currencyService.developerVerifyOrSetRate(req.body || {}, req.user);
    res.status(200).json({
      success: true,
      status: 'success',
      code: 'DEV_FX_RATE_VERIFIED',
      message: req.body?.clearOverride
        ? `Cleared manual override for ${String(req.body?.currencyCode || '').toUpperCase()}; restored market feed rate.`
        : `Verified and saved official rate for ${String(req.body?.currencyCode || '').toUpperCase()}.`,
      data: snapshot
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
