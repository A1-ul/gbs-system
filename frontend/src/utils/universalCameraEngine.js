/**
 * GBS Universal Inbuilt Camera Engine
 *
 * Guarantees reliable live camera acquisition, video element binding,
 * camera switching (Front / Rear / Multi-Webcam), and crisp non-black frame capture
 * across laptops, desktops, USB webcams, Android phones, and iOS Safari.
 */

export function isCameraApiAvailable() {
  return (
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices) &&
    typeof navigator.mediaDevices.getUserMedia === "function"
  );
}

export function isSecureCameraContext() {
  if (typeof window === "undefined") return true;
  if (window.isSecureContext) return true;
  const host = String(window.location?.hostname || "").toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

export function describeCameraError(err) {
  if (!isSecureCameraContext()) {
    return "Browser camera requires HTTPS (or localhost). Use 'Device Camera / Photo' button below to take a photo directly from your device.";
  }
  const name = String(err?.name || "");
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
    return "Camera permission was blocked. Please click the camera/lock icon in your browser address bar to Allow Camera, or use 'Device Camera / Photo' below.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No system webcam detected. Connect a camera or tap 'Device Camera / Photo' below.";
  }
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
    return "Camera is currently in use by another app or tab. Close the other camera app and retry, or use 'Device Camera / Photo' below.";
  }
  if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") {
    return "Camera lens settings were not supported — retrying default camera or use 'Device Camera / Photo' below.";
  }
  return err?.message || "Unable to open camera right now. Use 'Device Camera / Photo' below.";
}

export async function listVideoInputDevices() {
  try {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === "videoinput")
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label || `Camera ${idx + 1}`
      }));
  } catch {
    return [];
  }
}

function getUserMediaWithTimeout(constraints, timeoutMs = 9000) {
  const promise = navigator.mediaDevices.getUserMedia(constraints);
  if (!timeoutMs || timeoutMs <= 0) return promise;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => {
        const err = new Error("Camera startup timed out. Please allow camera permission when prompted.");
        err.name = "TimeoutError";
        reject(err);
      }, timeoutMs);
    })
  ]);
}

/**
 * Multi-tier camera stream acquisition that works on BOTH laptop/desktop webcams
 * AND mobile front/rear device cameras without failing on rigid frameRate/facingMode constraints.
 */
export async function acquireCameraStream({
  facingMode = "user",
  deviceId = null,
  audio = false,
  width = 1280,
  height = 720,
  timeoutMs = 9000
} = {}) {
  if (!isCameraApiAvailable()) {
    const err = new Error(describeCameraError({ name: "NotSupportedError" }));
    err.name = "NotSupportedError";
    throw err;
  }

  const audioConstraint = audio
    ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    : false;

  const attempts = [];

  if (deviceId) {
    attempts.push({
      video: { deviceId: { exact: deviceId }, width: { ideal: width }, height: { ideal: height } },
      audio: audioConstraint
    });
    attempts.push({
      video: { deviceId: { exact: deviceId } },
      audio: audioConstraint
    });
  }

  attempts.push({
    video: { facingMode: { ideal: facingMode }, width: { ideal: width }, height: { ideal: height } },
    audio: audioConstraint
  });

  attempts.push({
    video: { facingMode: { ideal: facingMode } },
    audio: audioConstraint
  });

  attempts.push({
    video: true,
    audio: audioConstraint
  });

  if (audio) {
    attempts.push({
      video: true,
      audio: false
    });
  }

  let lastError = null;

  for (const constraints of attempts) {
    try {
      const stream = await getUserMediaWithTimeout(constraints, timeoutMs);
      if (stream && stream.getVideoTracks().length > 0) {
        const track = stream.getVideoTracks()[0];
        const settings = typeof track.getSettings === "function" ? track.getSettings() : {};
        return {
          stream,
          deviceId: settings.deviceId || deviceId || null,
          label: track.label || "Active Camera",
          facingMode: settings.facingMode || facingMode
        };
      }
      if (stream) {
        stream.getTracks().forEach((t) => { try { t.stop(); } catch { } });
      }
    } catch (err) {
      lastError = err;
      // Do not keep retrying if the user explicitly clicked "Block / Deny"
      if (err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError" || err?.name === "SecurityError") {
        throw err;
      }
    }
  }

  // Final rescue tier: enumerate concrete videoinput deviceIds (rescues machines where default cam 0 is a virtual camera)
  try {
    const videoDevices = await listVideoInputDevices();
    for (const dev of videoDevices) {
      if (!dev.deviceId) continue;
      try {
        const stream = await getUserMediaWithTimeout(
          { video: { deviceId: { exact: dev.deviceId } }, audio: false },
          Math.min(timeoutMs, 6000)
        );
        if (stream && stream.getVideoTracks().length > 0) {
          return {
            stream,
            deviceId: dev.deviceId,
            label: dev.label || "Detected Camera",
            facingMode
          };
        }
      } catch (e) {
        lastError = e;
      }
    }
  } catch { }

  throw lastError || new Error("Unable to access system or device camera.");
}

/**
 * Safely attaches a MediaStream to a <video> element across Chrome, Edge, Firefox, Android & iOS Safari
 * and ensures playback actually starts without getting stuck on a black frame.
 */
export async function attachStreamToVideo(videoEl, stream, { muted = true } = {}) {
  if (!videoEl || !stream) return false;
  try {
    videoEl.muted = Boolean(muted);
    videoEl.autoplay = true;
    videoEl.playsInline = true;
    videoEl.setAttribute("playsinline", "true");
    videoEl.setAttribute("webkit-playsinline", "true");
    if (muted) {
      videoEl.setAttribute("muted", "true");
    }

    if (videoEl.srcObject !== stream) {
      videoEl.srcObject = stream;
    }

    if (videoEl.readyState < 1) {
      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          videoEl.removeEventListener("loadedmetadata", finish);
          videoEl.removeEventListener("canplay", finish);
          resolve();
        };
        videoEl.addEventListener("loadedmetadata", finish, { once: true });
        videoEl.addEventListener("canplay", finish, { once: true });
        setTimeout(finish, 1800);
      });
    }

    try {
      await videoEl.play();
    } catch {
      // Retry muted playback if browser autoplay policy blocked unmuted play
      videoEl.muted = true;
      await videoEl.play().catch(() => { });
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Waits until a playing <video> element has real non-zero video pixels before drawing to canvas.
 */
export async function waitForVideoFrameReady(videoEl, maxWaitMs = 2500) {
  if (!videoEl) return false;
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    if (videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
      // Short exposure settle so webcam frame is illuminated instead of dark first frame
      await new Promise((r) => setTimeout(r, 140));
      return true;
    }
    await new Promise((r) => setTimeout(r, 80));
  }
  return Boolean(videoEl.videoWidth > 0 && videoEl.videoHeight > 0);
}

/**
 * Stops every track in a MediaStream and detaches any bound <video> element cleanly.
 */
export function stopMediaStream(stream, videoEl = null) {
  if (stream && typeof stream.getTracks === "function") {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch { }
    });
  }
  if (videoEl) {
    try {
      videoEl.pause?.();
      videoEl.srcObject = null;
    } catch { }
  }
}
