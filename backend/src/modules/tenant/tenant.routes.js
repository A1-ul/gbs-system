const express = require('express');
const tenantController = require('./tenant.controller');
const { protect } = require('../../middleware/auth.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');

const router = express.Router();

router.use(protect);

// Current Tenant Official School Branding (Headmaster/Chancellor can update; all tenant members can read)
router.get('/me/branding', async (req, res, next) => {
  try {
    const reportingService = require('../reporting/reporting.service');
    const tid = req.tenantId || req.user?.tenantId || 1;
    const branding = await reportingService.getSchoolBranding(tid);
    res.status(200).json({ status: 'success', data: { branding } });
  } catch (err) {
    next(err);
  }
});

router.put(
  '/me/branding',
  restrictTo('SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'),
  async (req, res, next) => {
    try {
      const reportingService = require('../reporting/reporting.service');
      const tid = req.tenantId || req.user?.tenantId || 1;
      const branding = await reportingService.updateSchoolBranding(tid, req.body || {});
      res.status(200).json({
        status: 'success',
        message: `Official school name updated to "${branding.preferredSchoolName}" across all dashboards and official documents.`,
        data: { branding }
      });
    } catch (err) {
      next(err);
    }
  }
);

const loginBgController = require('../login-background/loginBackground.controller');
router.get(
  '/me/login-background-policy',
  restrictTo('SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'),
  loginBgController.getTenantLoginBackgroundPolicy
);
router.patch(
  '/me/login-background-policy',
  restrictTo('SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'),
  loginBgController.updateTenantLoginBackgroundPolicy
);

router.get('/stats', restrictTo('DEVELOPER'), async (req, res, next) => {
  try {
    const devControlService = require('../dev-control/devControl.service');
    const metrics = await devControlService.getSystemMetrics();
    res.status(200).json({ status: 'success', data: metrics });
  } catch (err) {
    next(err);
  }
});
router.get('/', restrictTo('DEVELOPER'), tenantController.getAllTenants);
router.post('/', restrictTo('DEVELOPER'), tenantController.createTenant);
router.get('/:id', restrictTo('DEVELOPER'), tenantController.getTenantById);
router.put('/:id', restrictTo('DEVELOPER'), async (req, res, next) => {
  try {
    const prisma = require('../../core/database/prisma.client');
    const rawId = String(req.params.id || '').trim();
    if (!/^\d+$/.test(rawId) || parseInt(rawId, 10) <= 0) {
      return res.status(400).json({ status: 'fail', message: 'Valid numeric tenant ID is required.' });
    }
    const id = parseInt(rawId, 10);
    const allowedStatuses = ['ACTIVE', 'GRACE_PERIOD', 'EXPIRED', 'SUSPENDED', 'LOCKED'];
    const updates = {};
    if (req.body?.name !== undefined) {
      const cleanName = String(req.body.name).trim();
      if (cleanName.length < 2) {
        return res.status(400).json({ status: 'fail', message: 'Tenant name must be at least 2 characters.' });
      }
      updates.name = cleanName;
    }
    if (req.body?.status !== undefined) {
      const st = String(req.body.status).trim().toUpperCase();
      if (!allowedStatuses.includes(st)) {
        return res.status(400).json({ status: 'fail', message: `Invalid status. Allowed: ${allowedStatuses.join(', ')}.` });
      }
      updates.status = st;
      updates.isActive = st === 'ACTIVE' || st === 'GRACE_PERIOD';
    }
    if (req.body?.isActive !== undefined) updates.isActive = Boolean(req.body.isActive);
    const existing = await prisma.tenant.findUnique({ where: { id } });
    if (!existing || existing.isDeleted) {
      return res.status(404).json({ status: 'fail', message: `Tenant #${id} not found.` });
    }
    const updated = await prisma.tenant.update({ where: { id }, data: updates });
    res.status(200).json({ status: 'success', data: { tenant: updated } });
  } catch (err) {
    next(err);
  }
});
router.patch('/:id/status', restrictTo('DEVELOPER'), tenantController.updateTenantStatus);
router.delete('/:id', restrictTo('DEVELOPER'), async (req, res, next) => {
  try {
    const devControlService = require('../dev-control/devControl.service');
    const result = await devControlService.deleteTenantById(req.params.id, req.user);
    res.status(200).json({ status: 'success', message: result?.message || `Tenant #${req.params.id} deleted successfully.`, data: result });
  } catch (err) {
    next(err);
  }
});

module.exports = router;