"use strict";

const pushService = require("./push.service");

async function getStatus(req, res, next) {
  try {
    const data = await pushService.getStatus();
    return res.status(200).json({ status: "success", data });
  } catch (error) {
    return next(error);
  }
}

async function registerDevice(req, res, next) {
  try {
    const { userId, userRole, devicePlatform, subscription } = req.body || {};
    const result = await pushService.registerDeviceSubscription({
      userId: userId || req.user?.id,
      userRole: userRole || req.user?.role,
      devicePlatform,
      subscription
    });
    return res.status(201).json({
      status: "success",
      message: "Device registered for instant lock screen push notifications.",
      data: result
    });
  } catch (error) {
    return next(error);
  }
}

async function dispatchNotification(req, res, next) {
  try {
    const { title, body, category, targetRole, targetUserId, url, icon, badge } = req.body || {};
    if (!title || !body) {
      return res.status(400).json({ status: "fail", message: "title and body are required for lock screen push dispatch." });
    }
    const result = await pushService.dispatchPushNotification({ title, body, category, targetRole, targetUserId, url, icon, badge });
    return res.status(200).json({
      status: "success",
      message: "Push notification successfully broadcast to subscriber lock screens.",
      data: result
    });
  } catch (error) {
    return next(error);
  }
}

async function getLogs(req, res, next) {
  try {
    const logs = await pushService.getLogs();
    return res.status(200).json({ status: "success", count: logs.length, data: logs });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  getStatus,
  registerDevice,
  dispatchNotification,
  getLogs
};
