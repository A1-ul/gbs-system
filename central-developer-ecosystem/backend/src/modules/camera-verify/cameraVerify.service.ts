import crypto from 'crypto';
import { z } from 'zod';
import { getPrisma } from '../../core/database/prisma';
import { hashPreAuthChallenge } from '../../core/crypto/tokens';
import { AppError } from '../../core/errors/AppError';
import { analyzeCameraFrameQuality, decodeBase64CameraFrame } from './imageQualityAnalyzer';
import { evaluateOptionalExternalLiveness } from './livenessProvider';

export const SubmitCameraQualitySchema = z.object({
  challengeToken: z.string().min(24).max(256),
  imageDataUrl: z.string().min(64),
  explicitConsentGranted: z.boolean()
});

/**
 * Step 2 & 3: Consented Live Camera Image Quality Assessment.
 * - Requires explicit developer consent (zero covert capture!).
 * - Zeroizes image buffers immediately in RAM (never saves raw face images to DB or disk).
 * - Returns 'IMAGE QUALITY ACCEPTED' (200) or 'IMAGE UNCLEAR - PLEASE RETAKE' (422).
 */
export async function verifyConsentedCameraQuality(input: {
  challengeToken: string;
  imageDataUrl: string;
  explicitConsentGranted: boolean;
  ipAddress: string;
  userAgent: string;
}) {
  if (input.explicitConsentGranted !== true) {
    throw new AppError(
      400,
      'EXPLICIT_CAMERA_CONSENT_REQUIRED',
      'Explicit informed developer consent is required before submitting a camera verification frame.'
    );
  }

  const prisma = getPrisma();
  const challengeHash = hashPreAuthChallenge(input.challengeToken);
  const challenge = await prisma.preAuthChallenge.findUnique({
    where: { challengeTokenHash: challengeHash },
    include: { developer: true }
  });

  const now = new Date();
  if (!challenge || challenge.consumedAt || challenge.expiresAt <= now) {
    throw new AppError(401, 'INVALID_OR_EXPIRED_CHALLENGE', 'Pre-authentication challenge is invalid or expired.');
  }

  const frameBuf = decodeBase64CameraFrame(input.imageDataUrl);
  if (!frameBuf) {
    throw new AppError(
      422,
      'IMAGE_UNCLEAR_PLEASE_RETAKE',
      'IMAGE UNCLEAR - PLEASE RETAKE',
      { rejectionReasons: ['INVALID_OR_CORRUPT_CAMERA_FRAME'] }
    );
  }

  const challengeNonce = crypto.randomBytes(16).toString('hex');

  // Optional external liveness check runs BEFORE analyzeCameraFrameQuality zeroizes the buffer
  const liveness = await evaluateOptionalExternalLiveness({
    developerId: challenge.developerId,
    frameBuffer: frameBuf,
    challengeNonce
  });

  // Always run pixel quality analysis & zeroize raw frameBuf in finally {}
  const quality = await analyzeCameraFrameQuality(frameBuf);
  const finalAccepted = quality.accepted && liveness.passed;
  const finalReasons = liveness.passed
    ? quality.rejectionReasons
    : [...quality.rejectionReasons, 'LIVENESS_OR_PAD_FAILED'];
  const finalDisplay = finalAccepted ? 'IMAGE QUALITY ACCEPTED' : 'IMAGE UNCLEAR - PLEASE RETAKE';
  const finalVerdict = finalAccepted ? 'IMAGE_QUALITY_ACCEPTED' : 'IMAGE_UNCLEAR_PLEASE_RETAKE';

  // Store ONLY numeric scores, consent timestamp, and verdict — ZERO facial pixels!
  const attestation = await prisma.cameraQualityAttestation.create({
    data: {
      developerId: challenge.developerId,
      preAuthChallengeId: challenge.id,
      challengeNonce,
      width: quality.width,
      height: quality.height,
      focusScore: quality.focusScore,
      lightingScore: quality.lightingScore,
      clarityScore: quality.clarityScore,
      framingScore: quality.framingScore,
      completenessScore: quality.completenessScore,
      obstructionDetected: quality.obstructionDetected,
      verdict: finalVerdict,
      rejectionReasons: finalReasons,
      livenessProvider: liveness.provider,
      consentRecordedAt: now,
      expiresAt: challenge.expiresAt
    }
  });

  if (!finalAccepted) {
    await prisma.authSecurityEvent.create({
      data: {
        developerId: challenge.developerId,
        attemptedEmail: challenge.developer.email,
        eventType: 'CAMERA_QUALITY_REJECTED',
        severity: 'LOW',
        riskScore: 10,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent.slice(0, 512),
        detailsJson: { attestationId: attestation.id, rejectionReasons: finalReasons }
      }
    });

    throw new AppError(422, 'IMAGE_UNCLEAR_PLEASE_RETAKE', finalDisplay, {
      attestationId: attestation.id,
      verdict: finalVerdict,
      displayMessage: finalDisplay,
      metrics: {
        width: quality.width,
        height: quality.height,
        focusScore: quality.focusScore,
        lightingScore: quality.lightingScore,
        clarityScore: quality.clarityScore,
        framingScore: quality.framingScore,
        completenessScore: quality.completenessScore,
        obstructionDetected: quality.obstructionDetected
      },
      rejectionReasons: finalReasons
    });
  }

  await prisma.preAuthChallenge.update({
    where: { id: challenge.id },
    data: { cameraVerifiedAt: now }
  });

  return {
    attestationId: attestation.id,
    verdict: finalVerdict,
    displayMessage: finalDisplay,
    livenessMode: liveness.mode,
    rawImageRetained: false,
    metrics: {
      width: quality.width,
      height: quality.height,
      focusScore: quality.focusScore,
      lightingScore: quality.lightingScore,
      clarityScore: quality.clarityScore,
      framingScore: quality.framingScore,
      completenessScore: quality.completenessScore,
      obstructionDetected: quality.obstructionDetected
    }
  };
}
