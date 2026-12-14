import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { SubmitCameraQualitySchema, verifyConsentedCameraQuality } from './cameraVerify.service';

const router = Router();

const cameraLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'fail', code: 'RATE_LIMIT_EXCEEDED', message: 'Too many camera verification attempts.' }
});

router.post('/verify', cameraLimiter, async (req, res, next) => {
  try {
    const parsed = SubmitCameraQualitySchema.parse(req.body);
    const result = await verifyConsentedCameraQuality({
      ...parsed,
      ipAddress: String(req.ip || req.socket?.remoteAddress || '127.0.0.1'),
      userAgent: String(req.headers['user-agent'] || 'Unknown-Client')
    });
    res.status(200).json({ status: 'success', message: result.displayMessage, data: result });
  } catch (err) {
    next(err);
  }
});

export const cameraVerifyRouter = router;
