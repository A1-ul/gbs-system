/**
 * GBS HD Profile & Login Background Image Utility
 *
 * Preserves full HD photographic clarity (up to 1920px longest edge) without
 * squashing uploads or live camera captures into blurry 400x400 thumbnails.
 * Always produces genuine high-clarity JPEG/WebP output cleanly below the
 * backend 4 MB security limit.
 */

const MAX_HD_LONGEST_EDGE = 1920;
const TARGET_MAX_DATAURL_BYTES = 3.2 * 1024 * 1024;
const ALLOWED_INPUT_MIMES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

function estimateBase64Bytes(dataUrl = "") {
  const idx = dataUrl.indexOf(",");
  if (idx === -1) return dataUrl.length;
  return Math.floor(((dataUrl.length - idx - 1) * 3) / 4);
}

function renderHdCanvasDataUrl(sourceEl, naturalWidth, naturalHeight) {
  const longest = Math.max(naturalWidth, naturalHeight);
  const scale = longest > MAX_HD_LONGEST_EDGE ? MAX_HD_LONGEST_EDGE / longest : 1;
  const outW = Math.max(64, Math.round(naturalWidth * scale));
  const outH = Math.max(64, Math.round(naturalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(sourceEl, 0, 0, outW, outH);

  // Start at crystal-clear HD JPEG 0.94, stepping gently only if above safe size ceiling
  let quality = 0.94;
  let dataUrl = canvas.toDataURL("image/jpeg", quality);
  while (estimateBase64Bytes(dataUrl) > TARGET_MAX_DATAURL_BYTES && quality > 0.78) {
    quality = Number((quality - 0.04).toFixed(2));
    dataUrl = canvas.toDataURL("image/jpeg", quality);
  }

  return {
    dataUrl,
    width: outW,
    height: outH,
    byteSize: estimateBase64Bytes(dataUrl),
    isHd: Math.max(outW, outH) >= 720
  };
}

/**
 * Decodes an uploaded image File into a crisp HD data URL preserving natural aspect ratio.
 */
export function encodeHdProfilePhotoFromFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error("Please choose an image file to upload."));
      return;
    }
    const mime = String(file.type || "").toLowerCase();
    if (mime && !ALLOWED_INPUT_MIMES.has(mime)) {
      reject(new Error("Only JPEG, PNG, and WebP photographs are supported."));
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      reject(new Error("Source image exceeds 12 MB. Please pick a standard HD photograph."));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read selected image file."));
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === "string" ? reader.result : "";
      if (!rawDataUrl) {
        reject(new Error("Selected file could not be decoded."));
        return;
      }

      const img = new Image();
      img.onload = () => {
        if (!img.naturalWidth || !img.naturalHeight) {
          reject(new Error("Uploaded file is not a valid readable photograph."));
          return;
        }
        // If original JPEG/PNG/WebP is already <= 1920px and <= 3.2MB, keep the exact untouched original bytes!
        const rawBytes = estimateBase64Bytes(rawDataUrl);
        if (
          Math.max(img.naturalWidth, img.naturalHeight) <= MAX_HD_LONGEST_EDGE &&
          rawBytes <= TARGET_MAX_DATAURL_BYTES &&
          /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(rawDataUrl)
        ) {
          resolve({
            dataUrl: rawDataUrl,
            width: img.naturalWidth,
            height: img.naturalHeight,
            byteSize: rawBytes,
            isHd: Math.max(img.naturalWidth, img.naturalHeight) >= 720
          });
          return;
        }

        try {
          resolve(renderHdCanvasDataUrl(img, img.naturalWidth, img.naturalHeight));
        } catch (err) {
          reject(new Error(err?.message || "Failed to encode HD photograph."));
        }
      };
      img.onerror = () => reject(new Error("Invalid or corrupted photograph file."));
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Captures a crisp Full HD frame directly from a live <video> element without square cropping.
 */
export function encodeHdProfilePhotoFromVideo(videoEl) {
  if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) {
    throw new Error("Camera stream is still warming up — please try capturing again.");
  }
  return renderHdCanvasDataUrl(videoEl, videoEl.videoWidth, videoEl.videoHeight);
}
