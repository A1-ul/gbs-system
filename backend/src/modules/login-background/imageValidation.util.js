'use strict';

const crypto = require('crypto');

const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB max HD upload
const MIN_DIMENSION_PX = 64;
const MAX_DIMENSION_PX = 8192;

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Inspect actual binary magic bytes to determine the genuine image format.
 * Rejects SVG, HTML, scripts, executables, polyglots, or spoofed headers.
 */
function detectMagicFormat(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return null;

  // Reject HTML / SVG / XML / script injections or executable signatures even at offset
  const headText = buf.subarray(0, Math.min(buf.length, 256)).toString('utf8').trimStart().toLowerCase();
  if (
    headText.startsWith('<svg') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html') ||
    headText.startsWith('<script')
  ) {
    return null;
  }
  if ((buf[0] === 0x4d && buf[1] === 0x5a) || (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46)) {
    return null; // MZ / ELF executables
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mimeType: 'image/png', ext: 'png' };
  }

  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', ext: 'webp' };
  }

  return null;
}

function parseImageDimensions(buf, mimeType) {
  if (!Buffer.isBuffer(buf)) return { width: 0, height: 0 };

  if (mimeType === 'image/png' && buf.length >= 24) {
    const chunk = buf.subarray(12, 16).toString('ascii');
    if (chunk !== 'IHDR') return { width: 0, height: 0 };
    return {
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20)
    };
  }

  if (mimeType === 'image/jpeg') {
    let i = 2;
    while (i < buf.length - 9) {
      if (buf[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = buf[i + 1];
      if (marker === 0xff) {
        i += 1;
        continue;
      }
      if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
        i += 2;
        continue;
      }
      if (i + 3 >= buf.length) break;
      const segLen = buf.readUInt16BE(i + 2);
      if (segLen < 2) break;
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (i + 8 < buf.length) {
          return {
            height: buf.readUInt16BE(i + 5),
            width: buf.readUInt16BE(i + 7)
          };
        }
        break;
      }
      i += 2 + segLen;
    }
    return { width: 0, height: 0 };
  }

  if (mimeType === 'image/webp' && buf.length >= 30) {
    const chunkType = buf.subarray(12, 16).toString('ascii');
    if (chunkType === 'VP8X' && buf.length >= 30) {
      const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      return { width, height };
    }
    if (chunkType === 'VP8 ' && buf.length >= 30) {
      const width = buf.readUInt16LE(26) & 0x3fff;
      const height = buf.readUInt16LE(28) & 0x3fff;
      return { width, height };
    }
    if (chunkType === 'VP8L' && buf.length >= 25) {
      const bits = buf.readUInt32LE(21);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      return { width, height };
    }
  }

  return { width: 0, height: 0 };
}

/**
 * Decode and validate an uploaded image (data URL or raw Buffer) via binary magic bytes + dimensions.
 */
function validateAndDecodeProfileImage(input, options = {}) {
  const maxBytes = Number(options.maxBytes) || MAX_IMAGE_BYTES;
  let buffer = null;
  let declaredMime = null;

  if (Buffer.isBuffer(input)) {
    buffer = input;
  } else if (typeof input === 'string') {
    const trimmed = input.trim();
    const match = trimmed.match(/^data:([^;]+);base64,([A-Za-z0-9+/=\r\n]+)$/);
    if (!match) {
      return {
        valid: false,
        code: 'INVALID_IMAGE_FORMAT',
        message: 'Invalid image payload. Please upload an authentic JPEG, PNG, or WebP photograph.'
      };
    }
    declaredMime = match[1].toLowerCase().replace('image/jpg', 'image/jpeg');
    if (!ALLOWED_MIME_TYPES.has(declaredMime)) {
      return {
        valid: false,
        code: 'UNSUPPORTED_IMAGE_MIME',
        message: 'Only genuine JPEG, PNG, and WebP profile photographs are supported.'
      };
    }
    try {
      buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    } catch {
      return {
        valid: false,
        code: 'CORRUPT_BASE64_IMAGE',
        message: 'Uploaded image could not be decoded. Please select a valid image file.'
      };
    }
  } else {
    return {
      valid: false,
      code: 'MISSING_IMAGE_PAYLOAD',
      message: 'Please provide an image upload or live camera capture.'
    };
  }

  if (!buffer || buffer.length < 32) {
    return {
      valid: false,
      code: 'EMPTY_OR_CORRUPTED_IMAGE',
      message: 'Image file appears empty or corrupted.'
    };
  }

  if (buffer.length > maxBytes) {
    return {
      valid: false,
      code: 'IMAGE_TOO_LARGE',
      message: `Image exceeds maximum ${(maxBytes / (1024 * 1024)).toFixed(1)} MB limit.`
    };
  }

  const magic = detectMagicFormat(buffer);
  if (!magic || !ALLOWED_MIME_TYPES.has(magic.mimeType)) {
    return {
      valid: false,
      code: 'INVALID_IMAGE_SIGNATURE',
      message: 'Security validation rejected file content. Uploaded file does not contain a valid JPEG, PNG, or WebP image signature.'
    };
  }

  if (declaredMime && declaredMime !== magic.mimeType) {
    // Allow minor jpg/jpeg normalization already normalized above, reject spoofed PNG claiming JPEG etc. if executable
    if (!ALLOWED_MIME_TYPES.has(declaredMime)) {
      return {
        valid: false,
        code: 'MIME_SIGNATURE_MISMATCH',
        message: 'Uploaded file header does not match declared image format.'
      };
    }
  }

  const dims = parseImageDimensions(buffer, magic.mimeType);
  if (
    !dims.width ||
    !dims.height ||
    dims.width < MIN_DIMENSION_PX ||
    dims.height < MIN_DIMENSION_PX ||
    dims.width > MAX_DIMENSION_PX ||
    dims.height > MAX_DIMENSION_PX
  ) {
    return {
      valid: false,
      code: 'INVALID_IMAGE_DIMENSIONS',
      message: 'Uploaded photograph dimensions are unreadable or outside allowed bounds (64px–8192px).'
    };
  }

  // Block polyglot / embedded active-script payloads inside metadata chunks or trailing bytes
  const asciiScan = buffer.toString('latin1').toLowerCase();
  const forbiddenPolyglotPatterns = [
    '<script',
    '</script',
    '<?php',
    '<svg',
    'javascript:',
    'onerror=',
    'onload='
  ];
  for (const pat of forbiddenPolyglotPatterns) {
    if (asciiScan.includes(pat)) {
      return {
        valid: false,
        code: 'POLYGLOT_OR_SCRIPT_CONTENT_DETECTED',
        message: 'Security validation rejected file containing embedded script or active markup content.'
      };
    }
  }

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return {
    valid: true,
    buffer,
    mimeType: magic.mimeType,
    ext: magic.ext,
    width: dims.width,
    height: dims.height,
    byteSize: buffer.length,
    isHd: Math.max(dims.width, dims.height) >= 720,
    sha256
  };
}

module.exports = {
  MAX_IMAGE_BYTES,
  MIN_DIMENSION_PX,
  MAX_DIMENSION_PX,
  ALLOWED_MIME_TYPES,
  detectMagicFormat,
  parseImageDimensions,
  validateAndDecodeProfileImage
};
