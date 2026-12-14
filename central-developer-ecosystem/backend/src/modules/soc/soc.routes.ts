import { Router } from 'express';
import {
  requireDeveloperAuth,
  requireFreshReauth,
  requireFullControlSession
} from '../../middleware/authenticate';
import { requireCsrfToken } from '../../middleware/csrf';
import { requireAuthenticatedSystem } from '../../middleware/authenticateSystem';
import { requirePermission } from '../permissions/rbacPolicy';
import {
  ingestSecurityEventSchema,
  liftEmergencyLockdownSchema,
  listIncidentsQuerySchema,
  triggerEmergencyLockdownSchema,
  updateIncidentStatusSchema,
  updateRiskRuleSchema
} from './soc.schemas';
import * as socService from './soc.service';

const router = Router();

// Signed Layer B -> Layer A Security Event Ingestion
router.post('/events/ingest', requireAuthenticatedSystem('security:report'), async (req, res, next) => {
  try {
    socService.assertNoCovertSurveillancePayload(req.body);
    const input = ingestSecurityEventSchema.parse(req.body);
    const out = await socService.ingestSystemSecurityEvent(req.registeredSystem!, input);
    res.status(201).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

// Configurable Risk Scoring Rules
router.get(
  '/rules',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('soc:read'),
  async (_req, res, next) => {
    try {
      const out = await socService.listRiskRules();
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/rules/:ruleCode',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('soc:manage'),
  async (req, res, next) => {
    try {
      const patch = updateRiskRuleSchema.parse(req.body);
      const out = await socService.updateRiskRule(String(req.params.ruleCode || ''), req.developer!.id, patch);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

// Authorised Developer Security Personnel Alerts Feed
router.get(
  '/notifications',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('soc:read'),
  async (req, res, next) => {
    try {
      const out = await socService.listSecurityNotificationsForRole(req.developer!.role);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

// Security Incidents & Investigation Lifecycle
router.get(
  '/incidents',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('soc:read'),
  async (req, res, next) => {
    try {
      const query = listIncidentsQuerySchema.parse(req.query);
      const out = await socService.listSecurityIncidents(query);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/incidents/:incidentId/investigate',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('soc:manage'),
  async (req, res, next) => {
    try {
      const body = updateIncidentStatusSchema.parse(req.body);
      const out = await socService.acknowledgeAndUpdateIncident({
        incidentId: String(req.params.incidentId || ''),
        actorId: req.developer!.id,
        investigationStatus: body.investigationStatus,
        resolutionNotes: body.resolutionNotes,
        containmentAction: body.containmentAction,
        blockDurationMinutes: body.blockDurationMinutes
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

// IP Blocking Controls
router.get(
  '/ip-blocks',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('soc:read'),
  async (_req, res, next) => {
    try {
      const out = await socService.listActiveIpBlocks();
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/ip-blocks/:ipBlockId/revoke',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('soc:manage'),
  async (req, res, next) => {
    try {
      const block = await socService.revokeIpBlock(String(req.params.ipBlockId || ''), req.developer!.id);
      res.status(200).json({ status: 'success', data: { block } });
    } catch (err) {
      next(err);
    }
  }
);

// Dual-Approved Emergency Lockdown Controls
router.get(
  '/lockdowns',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('soc:read'),
  async (_req, res, next) => {
    try {
      const out = await socService.getActiveEmergencyLockdowns();
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/lockdowns',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('emergency:lockdown'),
  async (req, res, next) => {
    try {
      const body = triggerEmergencyLockdownSchema.parse(req.body);
      const out = await socService.triggerEmergencyLockdown({
        actorId: req.developer!.id,
        ...body
      });
      res.status(201).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/lockdowns/:lockdownId/lift',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('emergency:lockdown'),
  async (req, res, next) => {
    try {
      const body = liftEmergencyLockdownSchema.parse(req.body);
      const out = await socService.liftEmergencyLockdown(
        String(req.params.lockdownId || ''),
        req.developer!.id,
        body.liftedReason
      );
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

export const socRouter = router;
