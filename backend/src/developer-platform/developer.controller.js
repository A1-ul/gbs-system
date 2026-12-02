"use strict";

const developerAuthService = require("./developer.auth.service");
const remoteControlService = require("./developer.remote-control.service");
const subscriptionService = require("./developer.subscription.service");
const backupService = require("./developer.backup.service");
const monitoringService = require("./developer.monitoring.service");
const aiDeveloperAssistant = require("./ai.developer-assistant.service");

class DeveloperController {
  async login(req, res, next) {
    try {
      const { username, password, pinCode } = req.body || {};
      const result = await developerAuthService.authenticateDeveloper(username, password, pinCode);
      return res.status(200).json(result);
    } catch (err) {
      if (!err.statusCode) err.statusCode = 401;
      return next(err);
    }
  }

  async getMetrics(req, res, next) {
    try {
      const metrics = await monitoringService.getLiveSystemMetrics();
      return res.status(200).json({ success: true, metrics });
    } catch (err) {
      return next(err);
    }
  }

  async lockSystem(req, res, next) {
    try {
      const { tenantId, reason } = req.body || {};
      const result = await remoteControlService.lockSystem(tenantId, reason);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }

  async unlockSystem(req, res, next) {
    try {
      const { tenantId } = req.body || {};
      const result = await remoteControlService.unlockSystem(tenantId);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }

  async triggerBackup(req, res, next) {
    try {
      const { backupType } = req.body || {};
      const result = await backupService.triggerBackup(backupType);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }

  async runAICrashAnalysis(req, res, next) {
    try {
      const { stackTrace } = req.body || {};
      if (!stackTrace || !String(stackTrace).trim()) {
        return res.status(400).json({ success: false, status: "fail", message: "stackTrace is required for crash analysis." });
      }
      const analysis = await aiDeveloperAssistant.analyzeCrash(stackTrace);
      return res.status(200).json({ success: true, analysis });
    } catch (err) {
      return next(err);
    }
  }

  async verifyBlueprint(req, res, next) {
    try {
      const report = await aiDeveloperAssistant.verifyBlueprintStructure();
      return res.status(200).json({ success: true, report });
    } catch (err) {
      return next(err);
    }
  }
}

module.exports = new DeveloperController();
