"use strict";

const express = require("express");
const router = express.Router();
const omrScannerService = require("./omr-scanner.service");
const autoGradingEngine = require("./auto-grading.engine");
const { protect } = require("../../middleware/auth.middleware");
const { restrictTo } = require("../../middleware/rbac.middleware");
const { tenantStatusGuard, tenantIsolationGuard } = require("../../middleware/tenant.middleware");

const EXAM_SCANNER_ROLES = ['TEACHER', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'DEVELOPER'];

router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);
router.use(restrictTo(...EXAM_SCANNER_ROLES));

router.post("/scan-sheet", async (req, res, next) => {
  try {
    const { imageBase64, examId, studentId } = req.body || {};
    if (!imageBase64 || typeof imageBase64 !== "string" || !imageBase64.trim()) {
      return res.status(400).json({
        success: false,
        status: "fail",
        message: "imageBase64 (captured exam script image) is required."
      });
    }
    const imageBuffer = Buffer.from(imageBase64, "base64");
    const scanResult = await omrScannerService.processExamSheetImage(imageBuffer, examId, studentId);
    return res.status(200).json(scanResult);
  } catch (err) {
    return next(err);
  }
});

router.post("/grade", async (req, res, next) => {
  try {
    const { extractedAnswers, answerKey, weights, negativeMarkRatio } = req.body || {};
    if (!extractedAnswers || typeof extractedAnswers !== "object" || !answerKey || typeof answerKey !== "object") {
      return res.status(400).json({
        success: false,
        status: "fail",
        message: "Both extractedAnswers and answerKey objects are required to grade an exam script."
      });
    }
    const gradeResult = await autoGradingEngine.gradeSheet(extractedAnswers, answerKey, weights, negativeMarkRatio);
    return res.status(200).json({ success: true, result: gradeResult });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
