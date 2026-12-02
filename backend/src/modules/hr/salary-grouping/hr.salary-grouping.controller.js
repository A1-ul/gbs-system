"use strict";

const salaryGroupingService = require("./hr.salary-grouping.service");
const salaryCalculator = require("./hr.salary-calculator.service");

class HRSalaryGroupingController {
  async getQualificationLevels(req, res, next) {
    try {
      const levels = await salaryGroupingService.getQualificationLevels();
      return res.status(200).json({ success: true, levels });
    } catch (err) {
      return next(err);
    }
  }

  async getSalaryGrades(req, res, next) {
    try {
      const grades = await salaryGroupingService.getSalaryGrades();
      return res.status(200).json({ success: true, grades });
    } catch (err) {
      return next(err);
    }
  }

  async calculateSalary(req, res, next) {
    try {
      if (!req.body || typeof req.body !== "object" || Object.keys(req.body).length === 0) {
        return res.status(400).json({ success: false, status: "fail", message: "Salary calculation parameters are required." });
      }
      const result = salaryCalculator.calculateGrossSalary(req.body);
      return res.status(200).json({ success: true, result });
    } catch (err) {
      return next(err);
    }
  }

  async assignProfile(req, res, next) {
    try {
      const { userId } = req.body || {};
      if (!userId) {
        return res.status(400).json({ success: false, status: "fail", message: "userId is required to assign a salary profile." });
      }
      const result = await salaryGroupingService.assignSalaryProfile(userId, req.body);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
}

module.exports = new HRSalaryGroupingController();
