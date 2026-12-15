"use strict";

const loanManagementService = require("./loan-management.service");
const creditScoringEngine = require("./credit-scoring.engine");

const HR_FINANCE_REVIEW_ROLES = new Set([
  "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "ACCOUNTANT", "HR", "DEVELOPER"
]);

class LoanManagementController {
  async listApplications(req, res, next) {
    try {
      const tenantId = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
      const records = await loanManagementService.listLoanApplications(tenantId, req.user);
      return res.status(200).json({ success: true, results: records.length, data: { applications: records } });
    } catch (err) {
      return next(err);
    }
  }

  async submitApplication(req, res, next) {
    try {
      const body = req.body || {};
      const tenantId = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
      const role = String(req.user?.role || "").trim().toUpperCase();
      const canApplyForOthers = HR_FINANCE_REVIEW_ROLES.has(role);
      const borrowerId = canApplyForOthers ? (body.borrowerId || req.user?.id) : req.user?.id;
      const amount = Number(body.amountRequested ?? body.amount ?? body.principal ?? body.loanAmount);
      const termMonths = body.termMonths !== undefined ? parseInt(body.termMonths, 10) : 12;
      const monthlyIncome = body.monthlyIncome !== undefined ? Number(body.monthlyIncome) : 5000;
      const monthlyDebt = body.monthlyDebt !== undefined ? Number(body.monthlyDebt) : 0;

      if (!borrowerId) {
        return res.status(400).json({ success: false, status: "fail", message: "borrowerId is required." });
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({ success: false, status: "fail", message: "A positive loan amount is required." });
      }
      if (!Number.isInteger(termMonths) || termMonths < 1 || termMonths > 360) {
        return res.status(400).json({ success: false, status: "fail", message: "termMonths must be an integer between 1 and 360." });
      }
      if (!Number.isFinite(monthlyIncome) || monthlyIncome < 0 || !Number.isFinite(monthlyDebt) || monthlyDebt < 0) {
        return res.status(400).json({ success: false, status: "fail", message: "monthlyIncome and monthlyDebt must be valid non-negative numbers." });
      }
      const result = await loanManagementService.submitLoanApplication(
        borrowerId,
        { ...body, borrowerId, amount, amountRequested: amount, termMonths, monthlyIncome, monthlyDebt },
        tenantId,
        req.user
      );
      return res.status(201).json(result);
    } catch (err) {
      return next(err);
    }
  }

  async evaluateCredit(req, res, next) {
    try {
      const { monthlyIncome, monthlyDebt, rating } = req.body || {};
      const incomeNum = Number(monthlyIncome);
      const debtNum = Number(monthlyDebt || 0);
      if (monthlyIncome === undefined || !Number.isFinite(incomeNum) || incomeNum < 0 || !Number.isFinite(debtNum) || debtNum < 0) {
        return res.status(400).json({ success: false, status: "fail", message: "Valid non-negative monthlyIncome and monthlyDebt are required." });
      }
      const evaluation = creditScoringEngine.evaluateCreditScore(incomeNum, debtNum, rating);
      return res.status(200).json({ success: true, evaluation });
    } catch (err) {
      return next(err);
    }
  }

  async getSchedule(req, res, next) {
    try {
      const { loanAccountId, principal, termMonths } = req.body || {};
      const principalNum = Number(principal);
      const termNum = parseInt(termMonths, 10);
      if (!Number.isFinite(principalNum) || principalNum <= 0 || !Number.isInteger(termNum) || termNum < 1 || termNum > 360) {
        return res.status(400).json({ success: false, status: "fail", message: "Positive principal and termMonths (1-360) are required." });
      }
      const schedule = await loanManagementService.generateRepaymentSchedule(loanAccountId || `SCHED-${Date.now()}`, principalNum, termNum);
      return res.status(200).json({ success: true, schedule });
    } catch (err) {
      return next(err);
    }
  }
}

module.exports = new LoanManagementController();
