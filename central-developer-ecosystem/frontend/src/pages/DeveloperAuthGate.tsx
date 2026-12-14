import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Fingerprint,
  KeyRound,
  RefreshCw,
  Shield,
  ShieldCheck,
  Smartphone,
  Upload
} from 'lucide-react';
import { centralApi, type DeveloperProfile } from '../lib/apiClient';
import { FeedbackBanner, StatusBadge } from '../components/UiPrimitives';

interface Props {
  onAuthenticated: (developer: DeveloperProfile) => void;
}

type AuthMode = 'SIGN_IN' | 'BOOTSTRAP' | 'RECOVERY';

interface ChallengeState {
  challengeToken: string;
  requiredSteps: {
    camera: boolean;
    passkey: boolean;
    mfa: boolean;
  };
  completed: {
    camera: boolean;
    passkey: boolean;
    mfa: boolean;
  };
  developerSummary?: {
    email: string;
    fullName: string;
    role: string;
  };
}

export function DeveloperAuthGate({ onAuthenticated }: Props) {
  const [mode, setMode] = useState<AuthMode>('SIGN_IN');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: 'error' | 'success' | 'info' | 'warning';
    code?: string;
    message: string;
  } | null>(null);

  // Live API Health + Google OIDC status
  const [apiHealth, setApiHealth] = useState<{ status: string; phase?: number; database?: string } | null>(null);
  const [googleStatus, setGoogleStatus] = useState<{ configured: boolean } | null>(null);

  // Step 1: Identify form (zero prefilled secrets!)
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState<ChallengeState | null>(null);

  // Step 2: Consented Live Camera Quality Capture
  const [cameraConsent, setCameraConsent] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [capturedDataUrl, setCapturedDataUrl] = useState<string | null>(null);
  const [cameraReport, setCameraReport] = useState<{
    verdict: string;
    displayMessage: string;
    metrics?: Record<string, unknown>;
  } | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Step 4: TOTP MFA
  const [totpCode, setTotpCode] = useState('');

  // Bootstrap Owner Form
  const [bootstrapToken, setBootstrapToken] = useState('');
  const [bootEmail, setBootEmail] = useState('');
  const [bootFullName, setBootFullName] = useState('');
  const [bootPassword, setBootPassword] = useState('');
  const [recoveryCodesIssued, setRecoveryCodesIssued] = useState<string[] | null>(null);

  // Emergency Recovery Form
  const [recEmail, setRecEmail] = useState('');
  const [recCode, setRecCode] = useState('');
  const [recNewPassword, setRecNewPassword] = useState('');

  useEffect(() => {
    void (async () => {
      const [h, g] = await Promise.all([
        centralApi.get<{ service: string; phase: number; database: string }>('/api/v1/health'),
        centralApi.get<{ configured: boolean }>('/api/v1/auth/google/status')
      ]);
      if (h.ok && h.data) {
        setApiHealth({ status: 'ONLINE', phase: h.data.phase, database: h.data.database });
      } else {
        setApiHealth({ status: 'UNAVAILABLE' });
      }
      if (g.ok && g.data) {
        setGoogleStatus(g.data);
      }
    })();

    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  const handleOpenCamera = async () => {
    if (!cameraConsent) {
      setFeedback({
        tone: 'warning',
        code: 'CONSENT_REQUIRED',
        message: 'Check the explicit camera consent box before opening your device camera.'
      });
      return;
    }
    setFeedback(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setCapturedDataUrl(null);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);
    } catch (err) {
      setFeedback({
        tone: 'error',
        code: 'CAMERA_ACCESS_DENIED',
        message:
          err instanceof Error
            ? `Camera could not be opened: ${err.message}. You may also upload a live portrait frame below.`
            : 'Camera permission was denied.'
      });
    }
  };

  const handleCaptureFrame = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth || 640;
    canvas.height = videoRef.current.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    setCapturedDataUrl(dataUrl);
    stopCamera();
  };

  const handleUploadFrameFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCapturedDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleVerifyCamera = async () => {
    if (!challenge || !capturedDataUrl) return;
    setBusy(true);
    setFeedback(null);
    const res = await centralApi.post<{
      verdict: string;
      displayMessage: string;
      metrics?: Record<string, unknown>;
    }>('/api/v1/auth/camera/verify', {
      challengeToken: challenge.challengeToken,
      imageDataUrl: capturedDataUrl,
      explicitConsentGranted: cameraConsent
    });
    setBusy(false);

    if (res.ok && res.data) {
      setCameraReport(res.data);
      const accepted = res.data.verdict === 'ACCEPTED' || res.data.displayMessage === 'IMAGE QUALITY ACCEPTED';
      if (accepted) {
        setChallenge({ ...challenge, completed: { ...challenge.completed, camera: true } });
        setFeedback({ tone: 'success', code: 'IMAGE_QUALITY_ACCEPTED', message: res.data.displayMessage });
      } else {
        setFeedback({ tone: 'warning', code: 'IMAGE_UNCLEAR', message: res.data.displayMessage });
      }
    } else {
      setCameraReport({
        verdict: 'REJECTED',
        displayMessage: res.message || 'IMAGE UNCLEAR - PLEASE RETAKE'
      });
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'Camera quality verification failed.' });
    }
  };

  const handleStep1Identify = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    const res = await centralApi.post<{
      challengeToken: string;
      requiredSteps?: { camera?: boolean; passkey?: boolean; mfa?: boolean };
      developer?: { email: string; fullName: string; role: string };
    }>('/api/v1/identity/login/identify', { email: email.trim(), password });
    setBusy(false);

    if (!res.ok || !res.data?.challengeToken) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'Authentication failed.' });
      return;
    }

    setChallenge({
      challengeToken: res.data.challengeToken,
      requiredSteps: {
        camera: res.data.requiredSteps?.camera !== false,
        passkey: res.data.requiredSteps?.passkey !== false,
        mfa: res.data.requiredSteps?.mfa !== false
      },
      completed: { camera: false, passkey: false, mfa: false },
      developerSummary: res.data.developer
    });
    setPassword('');
    setFeedback({
      tone: 'info',
      code: 'CHALLENGE_ISSUED',
      message: 'Step 1 verified. Complete Consented Camera Quality, Passkey, and TOTP MFA verification to establish a session.'
    });
  };

  const handleVerifyTotp = async () => {
    if (!challenge || !totpCode.trim()) return;
    setBusy(true);
    setFeedback(null);
    const res = await centralApi.post('/api/v1/auth/mfa/totp/verify', {
      challengeToken: challenge.challengeToken,
      code: totpCode.trim()
    });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'TOTP verification failed.' });
      return;
    }
    setChallenge({ ...challenge, completed: { ...challenge.completed, mfa: true } });
    setTotpCode('');
    setFeedback({ tone: 'success', code: 'TOTP_VERIFIED', message: 'Authenticator TOTP code verified.' });
  };

  const handlePasskeyAuth = async () => {
    if (!challenge) return;
    setBusy(true);
    setFeedback(null);
    const optsRes = await centralApi.post<{
      ceremonyId: string;
      options: {
        challenge: string;
        rpId?: string;
        timeout?: number;
        userVerification?: UserVerificationRequirement;
        allowCredentials?: Array<{ id: string; type: string }>;
      };
    }>('/api/v1/auth/webauthn/authenticate/options', {
      challengeToken: challenge.challengeToken
    });
    if (!optsRes.ok || !optsRes.data) {
      setBusy(false);
      setFeedback({
        tone: 'warning',
        code: optsRes.code,
        message: optsRes.message || 'Passkey challenge could not be initialized.'
      });
      return;
    }
    try {
      if (!window.PublicKeyCredential || !navigator.credentials) {
        throw new Error('This browser does not support WebAuthn FIDO2 passkeys.');
      }
      const b64ToBuf = (b64url: string) => {
        const pad = '='.repeat((4 - (b64url.length % 4)) % 4);
        const bin = atob((b64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
        return Uint8Array.from(bin, (c) => c.charCodeAt(0));
      };
      const bufToB64Url = (buf: ArrayBuffer) => {
        const bytes = new Uint8Array(buf);
        let str = '';
        bytes.forEach((b) => (str += String.fromCharCode(b)));
        return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      };

      const pubOpts: PublicKeyCredentialRequestOptions = {
        challenge: b64ToBuf(optsRes.data.options.challenge),
        rpId: optsRes.data.options.rpId,
        timeout: optsRes.data.options.timeout || 60000,
        userVerification: optsRes.data.options.userVerification || 'preferred',
        allowCredentials: (optsRes.data.options.allowCredentials || []).map((c) => ({
          id: b64ToBuf(c.id),
          type: 'public-key'
        }))
      };

      const cred = (await navigator.credentials.get({ publicKey: pubOpts })) as PublicKeyCredential | null;
      if (!cred) {
        throw new Error('Passkey verification was cancelled by the user.');
      }
      const assertion = cred.response as AuthenticatorAssertionResponse;
      const verifyRes = await centralApi.post('/api/v1/auth/webauthn/authenticate/verify', {
        challengeToken: challenge.challengeToken,
        ceremonyId: optsRes.data.ceremonyId,
        response: {
          id: cred.id,
          rawId: bufToB64Url(cred.rawId),
          type: cred.type,
          response: {
            authenticatorData: bufToB64Url(assertion.authenticatorData),
            clientDataJSON: bufToB64Url(assertion.clientDataJSON),
            signature: bufToB64Url(assertion.signature),
            userHandle: assertion.userHandle ? bufToB64Url(assertion.userHandle) : undefined
          }
        }
      });
      setBusy(false);
      if (!verifyRes.ok) {
        setFeedback({ tone: 'error', code: verifyRes.code, message: verifyRes.message || 'Passkey verification failed.' });
        return;
      }
      setChallenge({ ...challenge, completed: { ...challenge.completed, passkey: true } });
      setFeedback({ tone: 'success', code: 'PASSKEY_VERIFIED', message: 'FIDO2 Hardware/Device Passkey verified.' });
    } catch (err) {
      setBusy(false);
      setFeedback({
        tone: 'error',
        code: 'WEBAUTHN_ERROR',
        message: err instanceof Error ? err.message : 'Passkey assertion failed.'
      });
    }
  };

  const handleCompleteLogin = async () => {
    if (!challenge) return;
    setBusy(true);
    setFeedback(null);
    const res = await centralApi.post<{
      accessToken: string;
      sessionScope?: 'FULL_CONTROL' | 'ENROLLMENT_ONLY';
      developer: DeveloperProfile;
    }>('/api/v1/identity/login/complete', { challengeToken: challenge.challengeToken });
    setBusy(false);

    if (!res.ok || !res.data?.accessToken) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'Could not finalize login.' });
      return;
    }

    centralApi.setAccessToken(res.data.accessToken);
    onAuthenticated({
      ...res.data.developer,
      sessionScope: res.data.sessionScope || 'FULL_CONTROL'
    });
  };

  const handleGoogleOidc = async () => {
    setBusy(true);
    setFeedback(null);
    const res = await centralApi.post<{ authorizationUrl?: string }>('/api/v1/auth/google/start', {});
    setBusy(false);
    if (!res.ok) {
      setFeedback({
        tone: 'warning',
        code: res.code,
        message: res.message || 'Google OAuth 2.0 / OIDC is not configured on this server.'
      });
      return;
    }
    if (res.data?.authorizationUrl) {
      window.location.href = res.data.authorizationUrl;
    }
  };

  const handleBootstrapOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    const res = await centralApi.post<{
      developer: { email: string; role: string };
      emergencyRecoveryCodes?: string[];
    }>(
      '/api/v1/identity/bootstrap',
      {
        email: bootEmail.trim(),
        fullName: bootFullName.trim(),
        password: bootPassword
      },
      { 'X-Bootstrap-Token': bootstrapToken.trim() }
    );
    setBusy(false);

    if (!res.ok) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'Owner bootstrap failed.' });
      return;
    }

    setRecoveryCodesIssued(res.data?.emergencyRecoveryCodes || null);
    setBootPassword('');
    setBootstrapToken('');
    setFeedback({
      tone: 'success',
      code: 'OWNER_BOOTSTRAPPED',
      message: 'Initial DEVELOPER_OWNER created cleanly. Save your one-time emergency recovery codes immediately and proceed to Sign In.'
    });
  };

  const handleEmergencyRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    const res = await centralApi.post('/api/v1/identity/recovery/execute', {
      email: recEmail.trim(),
      recoveryCode: recCode.trim(),
      newPassword: recNewPassword
    });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'error', code: res.code, message: res.message || 'Emergency recovery failed.' });
      return;
    }
    setRecCode('');
    setRecNewPassword('');
    setFeedback({
      tone: 'success',
      code: 'ACCOUNT_RECOVERED',
      message: 'Account unlocked, password rotated, and all prior sessions revoked. Sign in with your new credentials.'
    });
    setMode('SIGN_IN');
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-gbs-dark via-gbs-maroon to-[#2A0409] flex flex-col justify-between p-4 sm:p-8">
      <div className="max-w-6xl w-full mx-auto my-auto">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-6 text-white">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-gbs-gold text-gbs-dark flex items-center justify-center shadow-lg border-2 border-gbs-goldBright shrink-0">
              <Shield className="w-7 h-7" />
            </div>
            <div>
              <div className="text-xs font-display font-bold tracking-[0.22em] text-gbs-goldBright uppercase">
                GBS COMPANY OF MANAGEMENT SYSTEM
              </div>
              <h1 className="text-2xl sm:text-3xl font-display font-bold text-white leading-tight">
                Central Developer Ecosystem — Global Control Plane
              </h1>
              <p className="text-xs text-stone-200 italic mt-0.5">
                Intelligence Talks to Wisdom • Layer A Independent Zero-Trust Governance Infrastructure
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 bg-black/25 border border-white/15 rounded-xl px-3.5 py-2 shrink-0 self-start lg:self-center">
            <span className="text-xs font-display font-bold text-stone-200 uppercase whitespace-nowrap">Control Plane API:</span>
            <StatusBadge status={apiHealth?.status || 'UNKNOWN'} />
            {apiHealth?.phase && (
              <span className="text-xs font-mono text-gbs-goldBright whitespace-nowrap">v1.P{apiHealth.phase}</span>
            )}
          </div>
        </div>

        <div className="bg-gbs-ivory rounded-2xl shadow-2xl border border-gbs-gold/40 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* Left Security Posture Column */}
          <div className="lg:col-span-4 bg-gbs-dark text-white p-6 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-gbs-gold/25">
            <div className="space-y-5">
              <div>
                <div className="text-xs font-display font-bold uppercase tracking-widest text-gbs-goldBright">
                  Multi-Stage Zero-Trust Gate
                </div>
                <p className="text-sm text-stone-200 mt-2 leading-relaxed">
                  Authorized individual GBS developers authenticate through layered cryptographic verification before accessing any ecosystem command, tenant, billing, or secrets console.
                </p>
              </div>

              <ol className="space-y-2.5 text-sm">
                {[
                  { n: '01', label: 'Developer Identity + Argon2id Password', done: Boolean(challenge) },
                  { n: '02', label: 'Explicit Consented Camera Quality Check', done: Boolean(challenge?.completed.camera) },
                  { n: '03', label: 'FIDO2 / WebAuthn Hardware Passkey', done: Boolean(challenge?.completed.passkey) },
                  { n: '04', label: 'RFC 6238 Authenticator TOTP MFA', done: Boolean(challenge?.completed.mfa) },
                  { n: '05', label: 'Short-Lived JWT + Rotating HttpOnly Cookie', done: false }
                ].map((s) => (
                  <li key={s.n} className="flex items-center gap-3">
                    <span
                      className={`w-7 h-7 rounded-full text-xs font-mono font-bold flex items-center justify-center shrink-0 border ${
                        s.done
                          ? 'bg-emerald-600 border-emerald-400 text-white'
                          : 'bg-white/10 border-gbs-gold/50 text-gbs-goldBright'
                      }`}
                    >
                      {s.done ? <CheckCircle2 className="w-4 h-4" /> : s.n}
                    </span>
                    <span className={s.done ? 'text-emerald-200 font-bold' : 'text-stone-100'}>{s.label}</span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="mt-8 pt-4 border-t border-white/15 text-xs text-stone-300 space-y-1">
              <div className="font-display font-bold text-gbs-goldBright uppercase">Privacy & Non-Covert Guarantee</div>
              <p>
                Zero covert camera/mic/GPS activation. Camera frames are evaluated in volatile RAM and zeroized immediately; raw images are never stored.
              </p>
            </div>
          </div>

          {/* Right Interactive Auth Panel */}
          <div className="lg:col-span-8 p-6 sm:p-8 space-y-5">
            <div className="flex flex-wrap gap-2 border-b border-stone-200 pb-3">
              {(
                [
                  ['SIGN_IN', 'Developer Sign In'],
                  ['BOOTSTRAP', 'Initial Owner Bootstrap'],
                  ['RECOVERY', 'Emergency Recovery']
                ] as const
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => {
                    setMode(tabKey);
                    setFeedback(null);
                  }}
                  className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-display font-bold transition-colors ${
                    mode === tabKey
                      ? 'bg-gbs-maroon text-white'
                      : 'bg-white border border-stone-300 text-gbs-ink hover:bg-stone-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {feedback && (
              <FeedbackBanner
                tone={feedback.tone}
                code={feedback.code}
                message={feedback.message}
                onDismiss={() => setFeedback(null)}
              />
            )}

            {mode === 'SIGN_IN' && !challenge && (
              <form onSubmit={handleStep1Identify} className="space-y-4">
                <div>
                  <label htmlFor="dev-email" className="gbs-label">
                    Authorized Developer Email
                  </label>
                  <input
                    id="dev-email"
                    type="email"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="developer@gbs-system.org"
                    className="gbs-input"
                  />
                </div>
                <div>
                  <label htmlFor="dev-pass" className="gbs-label">
                    Developer Password (Argon2id Verified)
                  </label>
                  <input
                    id="dev-pass"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter individual developer password"
                    className="gbs-input"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button type="submit" disabled={busy} className="gbs-btn-primary">
                    <KeyRound className="w-4 h-4" />
                    {busy ? 'Verifying Credentials...' : 'Begin Multi-Stage Verification'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleGoogleOidc}
                    className="gbs-btn-secondary"
                  >
                    <ShieldCheck className="w-4 h-4 text-gbs-maroon" />
                    Sign In with Official Google OIDC
                    {googleStatus && !googleStatus.configured && (
                      <span className="text-xs font-mono text-amber-800">(Unconfigured)</span>
                    )}
                  </button>
                </div>
              </form>
            )}

            {mode === 'SIGN_IN' && challenge && (
              <div className="space-y-5">
                <div className="flex items-center justify-between bg-white border border-stone-200 rounded-xl p-3.5">
                  <div>
                    <div className="text-xs font-display font-bold uppercase text-gbs-muted">Active Verification Challenge</div>
                    <div className="text-sm font-bold text-gbs-ink">
                      {challenge.developerSummary?.fullName || email} ({challenge.developerSummary?.role || 'DEVELOPER'})
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      stopCamera();
                      setChallenge(null);
                      setCameraReport(null);
                      setCapturedDataUrl(null);
                    }}
                    className="gbs-btn-secondary text-xs"
                  >
                    Reset Sign In
                  </button>
                </div>

                {/* Step 2: Consented Live Camera Quality */}
                <div className="gbs-card p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-display font-bold text-gbs-maroon flex items-center gap-2">
                      <Camera className="w-4 h-4" />
                      Step 2: Consented Camera Quality Verification
                    </h3>
                    <StatusBadge status={challenge.completed.camera ? 'VERIFIED' : 'PENDING'} />
                  </div>

                  <label className="flex items-start gap-2.5 text-xs text-gbs-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cameraConsent}
                      onChange={(e) => setCameraConsent(e.target.checked)}
                      className="mt-0.5 accent-gbs-maroon"
                    />
                    <span>
                      I explicitly consent to capture one live frame for server-side clarity/lighting/contrast quality verification. I understand the frame is zeroized from RAM immediately and never saved.
                    </span>
                  </label>

                  {cameraOpen && (
                    <div className="space-y-2">
                      <video
                        ref={videoRef}
                        playsInline
                        muted
                        className="w-full max-w-sm rounded-xl border-2 border-gbs-gold bg-black"
                      />
                      <div className="flex gap-2">
                        <button type="button" onClick={handleCaptureFrame} className="gbs-btn-gold">
                          Capture Live Frame
                        </button>
                        <button type="button" onClick={stopCamera} className="gbs-btn-secondary">
                          Close Camera
                        </button>
                      </div>
                    </div>
                  )}

                  {capturedDataUrl && (
                    <div className="flex flex-col sm:flex-row items-start gap-4">
                      <img
                        src={capturedDataUrl}
                        alt="Captured verification preview"
                        className="w-44 h-32 object-cover rounded-lg border border-stone-300"
                      />
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busy || !cameraConsent}
                            onClick={handleVerifyCamera}
                            className="gbs-btn-primary"
                          >
                            Submit Frame for Quality Check
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCapturedDataUrl(null);
                              setCameraReport(null);
                            }}
                            className="gbs-btn-secondary"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Retake
                          </button>
                        </div>
                        {cameraReport && (
                          <div className="text-xs font-mono font-bold text-gbs-ink">
                            Server Verdict: {cameraReport.displayMessage}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {!cameraOpen && !capturedDataUrl && (
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={!cameraConsent}
                        onClick={handleOpenCamera}
                        className="gbs-btn-secondary"
                      >
                        <Camera className="w-4 h-4 text-gbs-maroon" />
                        Open Consented Camera
                      </button>
                      <label className="gbs-btn-secondary cursor-pointer">
                        <Upload className="w-4 h-4 text-gbs-maroon" />
                        Upload Portrait Frame
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={handleUploadFrameFile}
                          className="hidden"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {/* Step 3 & 4: Passkey + TOTP */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="gbs-card p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-base font-display font-bold text-gbs-maroon flex items-center gap-2">
                        <Fingerprint className="w-4 h-4" />
                        Step 3: WebAuthn Passkey
                      </h3>
                      <StatusBadge status={challenge.completed.passkey ? 'VERIFIED' : 'PENDING'} />
                    </div>
                    <p className="text-xs text-gbs-muted">
                      Verify possession of your enrolled FIDO2 security key or platform authenticator.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handlePasskeyAuth}
                      className="gbs-btn-secondary w-full"
                    >
                      <Fingerprint className="w-4 h-4 text-gbs-maroon" />
                      Verify Passkey
                    </button>
                  </div>

                  <div className="gbs-card p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-base font-display font-bold text-gbs-maroon flex items-center gap-2">
                        <Smartphone className="w-4 h-4" />
                        Step 4: Authenticator TOTP
                      </h3>
                      <StatusBadge status={challenge.completed.mfa ? 'VERIFIED' : 'PENDING'} />
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={8}
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value)}
                        placeholder="6-digit code"
                        className="gbs-input font-mono"
                      />
                      <button
                        type="button"
                        disabled={busy || totpCode.trim().length < 6}
                        onClick={handleVerifyTotp}
                        className="gbs-btn-secondary shrink-0"
                      >
                        Verify
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button type="button" disabled={busy} onClick={handleCompleteLogin} className="gbs-btn-primary">
                    <ShieldCheck className="w-4 h-4" />
                    {busy ? 'Issuing Verified Session...' : 'Complete Authentication & Enter Control Plane'}
                  </button>
                </div>
              </div>
            )}

            {mode === 'BOOTSTRAP' && (
              <form onSubmit={handleBootstrapOwner} className="space-y-4">
                <p className="text-sm text-gbs-muted">
                  One-time owner initialization for a brand-new Control Plane database. Permanently disabled (HTTP 409) once the first DEVELOPER_OWNER exists.
                </p>
                <div>
                  <label htmlFor="boot-tok" className="gbs-label">
                    One-Time Server Bootstrap Token (X-Bootstrap-Token)
                  </label>
                  <input
                    id="boot-tok"
                    type="password"
                    required
                    autoComplete="off"
                    value={bootstrapToken}
                    onChange={(e) => setBootstrapToken(e.target.value)}
                    placeholder="Enter INITIAL_BOOTSTRAP_TOKEN from secure server config"
                    className="gbs-input font-mono"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="boot-name" className="gbs-label">
                      Owner Full Name
                    </label>
                    <input
                      id="boot-name"
                      type="text"
                      required
                      autoComplete="name"
                      value={bootFullName}
                      onChange={(e) => setBootFullName(e.target.value)}
                      placeholder="Full legal name"
                      className="gbs-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="boot-email" className="gbs-label">
                      Owner Email
                    </label>
                    <input
                      id="boot-email"
                      type="email"
                      required
                      autoComplete="username"
                      value={bootEmail}
                      onChange={(e) => setBootEmail(e.target.value)}
                      placeholder="owner@gbs-system.org"
                      className="gbs-input"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="boot-pass" className="gbs-label">
                    Strong Password (14+ chars, upper/lower/digit/symbol)
                  </label>
                  <input
                    id="boot-pass"
                    type="password"
                    required
                    autoComplete="new-password"
                    value={bootPassword}
                    onChange={(e) => setBootPassword(e.target.value)}
                    className="gbs-input"
                  />
                </div>
                <button type="submit" disabled={busy} className="gbs-btn-gold">
                  Initialize First DEVELOPER_OWNER
                </button>

                {recoveryCodesIssued && (
                  <div className="bg-amber-50 border border-amber-400 rounded-xl p-4 space-y-2">
                    <div className="font-display font-bold text-amber-950 text-sm">
                      One-Time Emergency Recovery Codes (Shown Once — Store Offline!)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                      {recoveryCodesIssued.map((c) => (
                        <div key={c} className="bg-white border border-amber-300 rounded px-2 py-1 text-center font-bold">
                          {c}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </form>
            )}

            {mode === 'RECOVERY' && (
              <form onSubmit={handleEmergencyRecover} className="space-y-4">
                <p className="text-sm text-gbs-muted">
                  Consumes one single-use emergency recovery code to unlock an account, rotate the password, and revoke all existing sessions.
                </p>
                <div>
                  <label htmlFor="rec-email" className="gbs-label">
                    Developer Email
                  </label>
                  <input
                    id="rec-email"
                    type="email"
                    required
                    autoComplete="username"
                    value={recEmail}
                    onChange={(e) => setRecEmail(e.target.value)}
                    className="gbs-input"
                  />
                </div>
                <div>
                  <label htmlFor="rec-code" className="gbs-label">
                    Single-Use Recovery Code
                  </label>
                  <input
                    id="rec-code"
                    type="text"
                    required
                    autoComplete="one-time-code"
                    value={recCode}
                    onChange={(e) => setRecCode(e.target.value)}
                    className="gbs-input font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="rec-pass" className="gbs-label">
                    New Strong Password
                  </label>
                  <input
                    id="rec-pass"
                    type="password"
                    required
                    autoComplete="new-password"
                    value={recNewPassword}
                    onChange={(e) => setRecNewPassword(e.target.value)}
                    className="gbs-input"
                  />
                </div>
                <button type="submit" disabled={busy} className="gbs-btn-danger">
                  Execute Emergency Recovery
                </button>
              </form>
            )}
          </div>
        </div>
      </div>

      <footer className="text-center text-xs text-stone-300 mt-6">
        © {new Date().getFullYear()} GBS Company of Management System • Global Control Plane (Layer A) • Zero Hardcoded Credentials
      </footer>
    </div>
  );
}
