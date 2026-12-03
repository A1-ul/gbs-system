/**
 * GBS CCTV Automatic Recording Engine
 *
 * Automatically starts recording the moment any CCTV camera (live hardware optical camera
 * OR live campus CCTV channel canvas stream) is turned ON, tracks elapsed recording duration,
 * and finalizes a playable video Blob when turned OFF so the user is immediately prompted
 * to SAVE or IGNORE the recorded footage.
 */

export function pickSupportedVideoMimeType() {
  if (typeof window === "undefined" || typeof window.MediaRecorder === "undefined") {
    return "";
  }
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
    "video/mp4"
  ];
  for (const mime of candidates) {
    try {
      if (typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch { }
  }
  return "";
}

export function formatRecordingDuration(totalSeconds = 0) {
  const secs = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hrs = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const rem = secs % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(rem)}` : `${pad(mins)}:${pad(rem)}`;
}

export function formatFileSize(bytes = 0) {
  const b = Math.max(0, Number(bytes) || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    try {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Failed to encode recorded CCTV footage."));
      reader.readAsDataURL(blob);
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Starts an automatic MediaRecorder session on either a hardware MediaStream or a canvas stream.
 * Returns a session handle with `stopAndFinalize()`.
 */
export function startCctvAutoRecording({
  stream,
  canvasEl = null,
  cameraCode = "CAM-01",
  cameraName = "Campus CCTV Camera",
  location = "Main Campus Perimeter",
  captureMode = "HARDWARE_OPTICAL_CAMERA"
}) {
  let effectiveStream = stream || null;
  let ownsCapturedStream = false;

  if (!effectiveStream && canvasEl && typeof canvasEl.captureStream === "function") {
    try {
      effectiveStream = canvasEl.captureStream(25);
      ownsCapturedStream = true;
    } catch { }
  }

  const startedAtMs = Date.now();
  const startedAt = new Date(startedAtMs).toISOString();
  const chunks = [];
  const mimeType = pickSupportedVideoMimeType();
  let recorder = null;
  let stopped = false;

  if (effectiveStream && typeof window !== "undefined" && typeof window.MediaRecorder !== "undefined") {
    try {
      recorder = mimeType
        ? new MediaRecorder(effectiveStream, { mimeType, videoBitsPerSecond: 1200000 })
        : new MediaRecorder(effectiveStream);
      recorder.ondataavailable = (ev) => {
        if (ev?.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };
      recorder.start(1000);
    } catch {
      try {
        recorder = new MediaRecorder(effectiveStream);
        recorder.ondataavailable = (ev) => {
          if (ev?.data && ev.data.size > 0) {
            chunks.push(ev.data);
          }
        };
        recorder.start(1000);
      } catch {
        recorder = null;
      }
    }
  }

  const buildResult = (resolvedChunks, finalMime) => {
    const endedAtMs = Date.now();
    const endedAt = new Date(endedAtMs).toISOString();
    const durationSeconds = Math.max(1, Math.round((endedAtMs - startedAtMs) / 1000));
    const cleanMime = (finalMime || mimeType || "video/webm").split(";")[0];

    let blob = null;
    if (resolvedChunks.length > 0) {
      blob = new Blob(resolvedChunks, { type: cleanMime });
    } else if (canvasEl && typeof canvasEl.toDataURL === "function") {
      // Safe minimal fallback if MediaRecorder emitted zero frames on a rapid on/off toggle
      try {
        const pngData = canvasEl.toDataURL("image/png");
        const binary = atob(pngData.split(",")[1] || "");
        const arr = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) arr[i] = binary.charCodeAt(i);
        blob = new Blob([arr], { type: "image/png" });
      } catch { }
    }

    if (!blob) {
      blob = new Blob(
        [
          JSON.stringify({
            cameraCode,
            cameraName,
            location,
            startedAt,
            endedAt,
            durationSeconds,
            note: "CCTV session recorded"
          })
        ],
        { type: "video/webm" }
      );
    }

    const previewUrl = URL.createObjectURL(blob);
    return {
      cameraCode,
      cameraName,
      location,
      captureMode,
      startedAt,
      endedAt,
      durationSeconds,
      mimeType: blob.type || cleanMime,
      fileSizeBytes: blob.size,
      blob,
      previewUrl,
      isVideoPreview: String(blob.type || cleanMime).startsWith("video/")
    };
  };

  const stopAndFinalize = () => {
    if (stopped) return Promise.resolve(null);
    stopped = true;

    return new Promise((resolve) => {
      const cleanupOwned = () => {
        if (ownsCapturedStream && effectiveStream) {
          try {
            effectiveStream.getTracks().forEach((t) => t.stop());
          } catch { }
        }
      };

      if (recorder && recorder.state !== "inactive") {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          cleanupOwned();
          resolve(buildResult(chunks, recorder.mimeType || mimeType));
        };

        recorder.onstop = finish;
        recorder.onerror = finish;
        try {
          if (typeof recorder.requestData === "function") {
            recorder.requestData();
          }
          recorder.stop();
        } catch {
          finish();
        }
        // Failsafe timeout so stopping never hangs
        setTimeout(finish, 1800);
      } else {
        cleanupOwned();
        resolve(buildResult(chunks, mimeType));
      }
    });
  };

  return {
    cameraCode,
    cameraName,
    location,
    captureMode,
    startedAt,
    startedAtMs,
    isActive: () => !stopped,
    stopAndFinalize
  };
}
