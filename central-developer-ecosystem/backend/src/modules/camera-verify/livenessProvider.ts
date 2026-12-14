import { getEnv } from '../../config/env';

export interface LivenessCheckResult {
  provider: string;
  mode: 'EXTERNAL_LIVENESS_VERIFIED' | 'DEVICE_WEBAUTHN_PRIMARY';
  passed: boolean;
  reason?: string;
}

/**
 * Pluggable Presentation-Attack-Detection (PAD) / Biometric Liveness Provider boundary.
 * - Never fabricates third-party liveness scores when no external provider is configured.
 * - Defaults cleanly to device-bound WebAuthn biometric passkey + server-side camera quality gate.
 */
export async function evaluateOptionalExternalLiveness(params: {
  developerId: string;
  frameBuffer: Buffer;
  challengeNonce: string;
}): Promise<LivenessCheckResult> {
  const env = getEnv();
  if (!env.BIOMETRIC_PROVIDER_URL || !env.BIOMETRIC_PROVIDER_API_KEY) {
    return {
      provider: 'LOCAL_QUALITY_PLUS_DEVICE_WEBAUTHN',
      mode: 'DEVICE_WEBAUTHN_PRIMARY',
      passed: true
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(env.BIOMETRIC_PROVIDER_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.BIOMETRIC_PROVIDER_API_KEY}`
      },
      body: JSON.stringify({
        subjectRef: params.developerId,
        nonce: params.challengeNonce,
        imageBase64: params.frameBuffer.toString('base64')
      })
    });
    if (!res.ok) {
      return {
        provider: env.BIOMETRIC_PROVIDER_URL,
        mode: 'EXTERNAL_LIVENESS_VERIFIED',
        passed: false,
        reason: `Biometric liveness provider returned HTTP ${res.status}.`
      };
    }
    const json = (await res.json()) as { live?: boolean; presentationAttackDetected?: boolean; reason?: string };
    const passed = json.live === true && json.presentationAttackDetected !== true;
    return {
      provider: env.BIOMETRIC_PROVIDER_URL,
      mode: 'EXTERNAL_LIVENESS_VERIFIED',
      passed,
      reason: passed ? undefined : (json.reason || 'Presentation attack or liveness check failed.')
    };
  } catch {
    return {
      provider: env.BIOMETRIC_PROVIDER_URL,
      mode: 'EXTERNAL_LIVENESS_VERIFIED',
      passed: false,
      reason: 'External biometric liveness provider unreachable.'
    };
  } finally {
    clearTimeout(timer);
  }
}
