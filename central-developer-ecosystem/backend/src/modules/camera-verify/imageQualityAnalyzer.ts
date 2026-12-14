import sharp from 'sharp';

export const MAX_CAMERA_FRAME_BYTES = 4 * 1024 * 1024;
export const MIN_CAMERA_WIDTH = 320;
export const MIN_CAMERA_HEIGHT = 240;

export interface CameraQualityMetrics {
  width: number;
  height: number;
  focusScore: number;         // 0..100 (Laplacian variance sharpness)
  lightingScore: number;      // 0..100 (balanced luminance)
  clarityScore: number;       // 0..100 (dynamic contrast std-dev)
  framingScore: number;       // 0..100 (central subject framing energy)
  completenessScore: number;  // 0..100 (resolution & framing integrity)
  obstructionDetected: boolean;
  accepted: boolean;
  displayMessage: 'IMAGE QUALITY ACCEPTED' | 'IMAGE UNCLEAR - PLEASE RETAKE';
  verdict: 'IMAGE_QUALITY_ACCEPTED' | 'IMAGE_UNCLEAR_PLEASE_RETAKE';
  rejectionReasons: string[];
}

function hasValidImageMagicBytes(buf: Buffer): boolean {
  if (buf.length < 16) return false;
  // Reject SVG/HTML/EXE
  const head = buf.subarray(0, 64).toString('latin1').trimStart().toLowerCase();
  if (head.startsWith('<svg') || head.startsWith('<html') || head.startsWith('<!doctype') || head.startsWith('<script')) {
    return false;
  }
  if ((buf[0] === 0x4d && buf[1] === 0x5a) || (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46)) {
    return false;
  }
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng =
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
  const isWebp = buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  return isJpeg || isPng || isWebp;
}

export function decodeBase64CameraFrame(dataUrlOrBase64: string): Buffer | null {
  const trimmed = String(dataUrlOrBase64 || '').trim();
  const match = trimmed.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\r\n]+)$/i);
  const rawB64 = match ? match[2] : trimmed;
  if (!rawB64 || rawB64.length < 64) return null;
  try {
    const buf = Buffer.from(rawB64.replace(/\s+/g, ''), 'base64');
    if (buf.length < 64 || buf.length > MAX_CAMERA_FRAME_BYTES) return null;
    if (!hasValidImageMagicBytes(buf)) return null;
    return buf;
  } catch {
    return null;
  }
}

/**
 * Evaluates live camera frame quality strictly in RAM and zeroizes buffers before returning.
 * Assesses: image completeness, lighting, clarity/contrast, camera focus (Laplacian variance),
 * centered face/subject positioning, and obstruction/occlusion.
 */
export async function analyzeCameraFrameQuality(rawBuffer: Buffer): Promise<CameraQualityMetrics> {
  let grayPixels: Buffer | null = null;
  const rejectionReasons: string[] = [];

  try {
    const meta = await sharp(rawBuffer).metadata();
    const origW = meta.width || 0;
    const origH = meta.height || 0;

    if (origW < MIN_CAMERA_WIDTH || origH < MIN_CAMERA_HEIGHT) {
      rejectionReasons.push('RESOLUTION_TOO_LOW');
    }
    const aspect = origH > 0 ? origW / origH : 0;
    if (aspect < 0.45 || aspect > 2.6) {
      rejectionReasons.push('INCOMPLETE_OR_CROPPED_FRAME');
    }

    // Normalize to 240x180 grayscale strictly in RAM for deterministic quality grading
    const w = 240;
    const h = 180;
    const { data } = await sharp(rawBuffer)
      .resize(w, h, { fit: 'fill' })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    grayPixels = data;
    const n = w * h;

    // 1. Lighting & Contrast across full frame
    let sum = 0;
    for (let i = 0; i < n; i += 1) sum += grayPixels[i];
    const meanLum = sum / n;

    let varSum = 0;
    for (let i = 0; i < n; i += 1) {
      const d = grayPixels[i] - meanLum;
      varSum += d * d;
    }
    const stdDev = Math.sqrt(varSum / n);

    if (meanLum < 45) rejectionReasons.push('TOO_DARK_POOR_LIGHTING');
    if (meanLum > 222) rejectionReasons.push('OVEREXPOSED_LIGHTING');
    if (stdDev < 18) rejectionReasons.push('LOW_CLARITY_OR_FLAT_IMAGE');

    // 2. Center subject window (middle 50% width x 60% height) for focus, positioning & obstruction
    const cx0 = Math.floor(w * 0.25);
    const cx1 = Math.floor(w * 0.75);
    const cy0 = Math.floor(h * 0.18);
    const cy1 = Math.floor(h * 0.78);

    let centerPixels = 0;
    let centerDarkClipped = 0;
    let centerWhiteClipped = 0;
    let lapSum = 0;
    let lapSqSum = 0;
    let centerEdgeEnergy = 0;
    let borderEdgeEnergy = 0;
    let borderCount = 0;

    for (let y = 1; y < h - 1; y += 1) {
      for (let x = 1; x < w - 1; x += 1) {
        const idx = y * w + x;
        const p = grayPixels[idx];
        // Discrete 2D Laplacian operator (4-neighbor)
        const lap =
          grayPixels[idx - 1] +
          grayPixels[idx + 1] +
          grayPixels[idx - w] +
          grayPixels[idx + w] -
          4 * p;
        const absLap = Math.abs(lap);

        const inCenter = x >= cx0 && x < cx1 && y >= cy0 && y < cy1;
        if (inCenter) {
          centerPixels += 1;
          if (p <= 16) centerDarkClipped += 1;
          if (p >= 245) centerWhiteClipped += 1;
          lapSum += lap;
          lapSqSum += lap * lap;
          centerEdgeEnergy += absLap;
        } else {
          borderCount += 1;
          borderEdgeEnergy += absLap;
        }
      }
    }

    const lapMean = centerPixels > 0 ? lapSum / centerPixels : 0;
    const lapVariance = centerPixels > 0 ? lapSqSum / centerPixels - lapMean * lapMean : 0;
    const avgCenterEdge = centerPixels > 0 ? centerEdgeEnergy / centerPixels : 0;
    const avgBorderEdge = borderCount > 0 ? borderEdgeEnergy / borderCount : 0;
    const darkClipRatio = centerPixels > 0 ? centerDarkClipped / centerPixels : 1;
    const whiteClipRatio = centerPixels > 0 ? centerWhiteClipped / centerPixels : 1;

    // Focus threshold: blurry/Gaussian-smoothed images drop Laplacian variance sharply
    if (lapVariance < 95) {
      rejectionReasons.push('BLURRY_OR_OUT_OF_FOCUS');
    }

    // Obstruction check: covered lens or severe central blockage
    const obstructionDetected = darkClipRatio > 0.52 || whiteClipRatio > 0.62 || avgCenterEdge < 2.2;
    if (obstructionDetected) {
      rejectionReasons.push('OBSTRUCTION_OR_UNVISIBLE_SUBJECT');
    }

    // Face/subject positioning check: center subject must have clear detail relative to frame edges
    const positioningRatio = avgBorderEdge > 0.5 ? avgCenterEdge / avgBorderEdge : (avgCenterEdge >= 4 ? 1.5 : 0.2);
    if (avgCenterEdge < 3.5 || positioningRatio < 0.55) {
      rejectionReasons.push('SUBJECT_OFF_CENTER_OR_MISSING');
    }

    // Normalized 0..100 scores
    const lightingScore = Math.max(0, Math.min(100, Math.round(100 - Math.abs(meanLum - 128) * 1.05)));
    const clarityScore = Math.max(0, Math.min(100, Math.round((stdDev / 55) * 100)));
    const focusScore = Math.max(0, Math.min(100, Math.round((Math.min(lapVariance, 800) / 800) * 100)));
    const framingScore = Math.max(0, Math.min(100, Math.round((Math.min(positioningRatio, 1.8) / 1.8) * 100)));
    const completenessScore =
      origW >= MIN_CAMERA_WIDTH && origH >= MIN_CAMERA_HEIGHT && aspect >= 0.45 && aspect <= 2.6 ? 100 : 25;

    const accepted = rejectionReasons.length === 0;
    return {
      width: origW,
      height: origH,
      focusScore,
      lightingScore,
      clarityScore,
      framingScore,
      completenessScore,
      obstructionDetected,
      accepted,
      displayMessage: accepted ? 'IMAGE QUALITY ACCEPTED' : 'IMAGE UNCLEAR - PLEASE RETAKE',
      verdict: accepted ? 'IMAGE_QUALITY_ACCEPTED' : 'IMAGE_UNCLEAR_PLEASE_RETAKE',
      rejectionReasons
    };
  } finally {
    // Immediate zeroization of raw camera frame pixels from memory
    if (grayPixels) grayPixels.fill(0);
    rawBuffer.fill(0);
  }
}
