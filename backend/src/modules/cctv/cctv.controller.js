const cctvService = require('./cctv.service');
const { AppError } = require('../../middleware/error.middleware');

function resolveTenant(req) {
  const isDev = String(req.user?.role || '').toUpperCase() === 'DEVELOPER';
  const authTid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
  const reqTidRaw = req.query?.tenantId ?? req.body?.tenantId;
  if (reqTidRaw !== undefined && reqTidRaw !== null && String(reqTidRaw).trim() !== '') {
    const parsedReq = parseInt(reqTidRaw, 10);
    if (!Number.isInteger(parsedReq) || parsedReq <= 0) {
      throw new AppError('Invalid tenantId parameter.', 400);
    }
    if (!isDev && parsedReq !== authTid) {
      throw new AppError('Cross-tenant CCTV surveillance access is strictly forbidden.', 403);
    }
    return isDev ? parsedReq : authTid;
  }
  return authTid;
}

class CCTVController {
  async getStreams(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const streams = await cctvService.getStreams(tenantId);
      res.status(200).json({ success: true, count: streams.length, data: streams });
    } catch (err) {
      next(err);
    }
  }

  async getStreamById(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const stream = await cctvService.getStreamById(req.params.id, tenantId);
      res.status(200).json({ success: true, data: stream });
    } catch (err) {
      next(err);
    }
  }

  async createStream(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const stream = await cctvService.createStream(tenantId, req.body);
      res.status(201).json({ success: true, message: 'CCTV stream registered.', data: stream });
    } catch (err) {
      next(err);
    }
  }

  async updateStreamStatus(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const stream = await cctvService.updateStreamStatus(req.params.id, tenantId, req.body.status);
      res.status(200).json({ success: true, message: 'Camera status updated.', data: stream });
    } catch (err) {
      next(err);
    }
  }

  async getGateEvents(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const filters = {
        eventType: req.query.eventType,
        isFlagged: req.query.isFlagged
      };
      const events = await cctvService.getGateEvents(tenantId, filters);
      res.status(200).json({ success: true, count: events.length, data: events });
    } catch (err) {
      next(err);
    }
  }

  async recordGateEvent(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const event = await cctvService.recordGateEvent(tenantId, req.body);
      res.status(201).json({ success: true, message: 'Gate security event recorded.', data: event });
    } catch (err) {
      next(err);
    }
  }

  async toggleFlagEvent(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const event = await cctvService.toggleFlagEvent(req.params.id, tenantId);
      res.status(200).json({ success: true, message: 'Flag status toggled.', data: event });
    } catch (err) {
      next(err);
    }
  }

  async getStats(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const stats = await cctvService.getStats(tenantId);
      res.status(200).json({ success: true, data: stats });
    } catch (err) {
      next(err);
    }
  }

  getRecordings(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const recordings = cctvService.getRecordings(tenantId);
      res.status(200).json({ success: true, status: 'success', count: recordings.length, data: recordings });
    } catch (err) {
      next(err);
    }
  }

  saveRecording(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const saved = cctvService.saveRecording(tenantId, req.user, req.body || {});
      res.status(201).json({
        success: true,
        status: 'success',
        message: `CCTV footage "${saved.title}" saved permanently to the Security Footage Vault.`,
        data: saved
      });
    } catch (err) {
      next(err);
    }
  }

  streamRecordingMedia(req, res, next) {
    try {
      const fs = require('fs');
      const tenantId = resolveTenant(req);
      const isDev = String(req.user?.role || '').toUpperCase() === 'DEVELOPER';
      const { record, filePath } = cctvService.getRecordingMediaFile(req.params.id, tenantId, isDev);
      const stat = fs.statSync(filePath);
      const fileSize = stat.size;
      const mimeType = record.mimeType || 'video/webm';
      const range = req.headers.range;

      const safeDispositionName = String(record.fileName || 'recording.webm').replace(/[^A-Za-z0-9._-]/g, '_');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('Content-Disposition', `inline; filename="${safeDispositionName}"`);

      if (range) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        if (Number.isNaN(start) || start >= fileSize || end >= fileSize || start > end) {
          return res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        }
        const chunkSize = end - start + 1;
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Content-Length': chunkSize,
          'Content-Type': mimeType
        });
        return fs.createReadStream(filePath, { start, end }).pipe(res);
      }

      res.writeHead(200, {
        'Content-Length': fileSize,
        'Content-Type': mimeType
      });
      return fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      next(err);
    }
  }

  deleteRecording(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const isDev = String(req.user?.role || '').toUpperCase() === 'DEVELOPER';
      const result = cctvService.deleteRecording(req.params.id, tenantId, isDev);
      res.status(200).json({
        success: true,
        status: 'success',
        message: 'Saved CCTV recording removed from vault.',
        data: result
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new CCTVController();