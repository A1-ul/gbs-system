import { Router } from 'express';
import {
  requireDeveloperAuth,
  requireFreshReauth,
  requireFullControlSession
} from '../../middleware/authenticate';
import { requireCsrfToken } from '../../middleware/csrf';
import { requirePermission } from '../permissions/rbacPolicy';
import {
  createConferenceRoomSchema,
  participantControlsSchema,
  qualityTelemetrySchema,
  recordingToggleSchema,
  removeParticipantSchema,
  requestJoinTokenSchema,
  terminateConferenceSchema,
  verifyRoomTokenSchema
} from './conferencing.schemas';
import * as confService from './conferencing.service';

const router = Router();

// Media Infrastructure Status (SFU + STUN/TURN readiness — zero secrets exposed)
router.get(
  '/media-config',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('tenants:read'),
  async (_req, res, next) => {
    try {
      const out = await confService.getConferencingMediaConfig();
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

// Meeting History
router.get(
  '/rooms',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('tenants:read'),
  async (req, res, next) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const out = await confService.listConferenceHistory(status);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

// Create / Schedule Authenticated Conference Room
router.post(
  '/rooms',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('tenants:manage'),
  async (req, res, next) => {
    try {
      const body = createConferenceRoomSchema.parse(req.body);
      const out = await confService.createConferenceRoom({
        hostDeveloperId: req.developer!.id,
        hostName: req.developer!.fullName,
        hostEmail: req.developer!.email,
        ...body
      });
      res.status(201).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

// Short-Lived Signed Room Join Token Minting (authenticated by single-participant inviteSecret)
router.post('/rooms/:roomCode/join-token', async (req, res, next) => {
  try {
    const body = requestJoinTokenSchema.parse(req.body);
    const out = await confService.issueShortLivedRoomJoinToken({
      roomCode: String(req.params.roomCode || ''),
      inviteSecret: body.inviteSecret,
      ttlSeconds: body.ttlSeconds
    });
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

// Independent Room Join Token Verification (for SFU / Media Gateway)
router.post('/tokens/verify', async (req, res, next) => {
  try {
    const body = verifyRoomTokenSchema.parse(req.body);
    const out = await confService.verifyRoomJoinToken(body.token);
    res.status(out.valid ? 200 : 401).json({
      status: out.valid ? 'success' : 'error',
      ...(out.valid ? {} : { code: out.code }),
      data: out
    });
  } catch (err) {
    next(err);
  }
});

// Host Controls: Admission, Media Controls, Removal, Recording Governance, Quality Telemetry & Termination
router.post(
  '/rooms/:roomId/participants/:participantId/admit',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('tenants:manage'),
  async (req, res, next) => {
    try {
      const out = await confService.admitParticipant(
        String(req.params.roomId || ''),
        String(req.params.participantId || ''),
        req.developer!.id
      );
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/rooms/:roomId/participants/:participantId/controls',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('tenants:manage'),
  async (req, res, next) => {
    try {
      const body = participantControlsSchema.parse(req.body);
      const out = await confService.updateParticipantControls({
        roomId: String(req.params.roomId || ''),
        participantId: String(req.params.participantId || ''),
        actorId: req.developer!.id,
        ...body
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/rooms/:roomId/participants/:participantId/remove',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('tenants:manage'),
  async (req, res, next) => {
    try {
      const body = removeParticipantSchema.parse(req.body);
      const out = await confService.removeParticipantFromRoom({
        roomId: String(req.params.roomId || ''),
        participantId: String(req.params.participantId || ''),
        actorId: req.developer!.id,
        removalReason: body.removalReason
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/rooms/:roomId/recording',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('tenants:manage'),
  async (req, res, next) => {
    try {
      const body = recordingToggleSchema.parse(req.body);
      const out = await confService.setConferenceRecordingPolicy({
        roomId: String(req.params.roomId || ''),
        actorId: req.developer!.id,
        ...body
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/rooms/:roomId/quality',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('tenants:manage'),
  async (req, res, next) => {
    try {
      const body = qualityTelemetrySchema.parse(req.body);
      const out = await confService.recordConnectionQualityMetric({
        roomId: String(req.params.roomId || ''),
        ...body
      });
      res.status(201).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/rooms/:roomId/terminate',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('tenants:manage'),
  async (req, res, next) => {
    try {
      const body = terminateConferenceSchema.parse(req.body || {});
      const out = await confService.terminateConferenceRoom(
        String(req.params.roomId || ''),
        req.developer!.id,
        body.reason
      );
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

export const conferencingRouter = router;
