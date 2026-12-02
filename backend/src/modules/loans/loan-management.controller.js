"use strict";

const loanManagementService = require("./loan-management.service");
const creditScoringEngine = require("./credit-scoring.engine");

class LoanManagementController {
  async submitApplication(req, res, next) {
    try {
      const body = req.body || {};
      const borrowerId = body.borrowerId || req.user?.id;
      const amount = Number(body.amount ?? body.principal ?? body.loanAmount);
      if (!borrowerId) {
        return res.status(400).json({ success: false, status: "fail", message: "borrowerId is required." });
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({ success: false, status: "fail", message: "A positive loan amount is required." });
      }
      const result = await loanManagementService.submitLoanApplication(borrowerId, { ...body, borrowerId, amount });
      return res.status(201).json(result);
    } catch (err) {
      return next(err);
    }
  }

  async evaluateCredit(req, res, next) {
    try {
      const { monthlyIncome, monthlyDebt, rating } = req.body || {};
      if (monthlyIncome === undefined || Number.isNaN(Number(monthlyIncome)) || Number(monthlyIncome) < 0) {
        return res.status(400).json({ success: false, status: "fail", message: "Valid non-negative monthlyIncome is required." });
      }
      const evaluation = creditScoringEngine.evaluateCreditScore(Number(monthlyIncome), Number(monthlyDebt || 0), rating);
      return res.status(200).json({ success: true, evaluation });
    } catch (err) {
      return next(err);
    }
  }

  async getSchedule(req, res, next) {
    try {
      const { loanAccountId, principal, termMonths } = req.body || {};
      if (!Number.isFinite(Number(principal)) || Number(principal) <= 0 || !Number.isFinite(Number(termMonths)) || Number(termMonths) <= 0) {
        return res.status(400).json({ success: false, status: "fail", message: "Positive principal and termMonths are required." });
      }
      const schedule = await loanManagementService.generateRepaymentSchedule(loanAccountId, Number(principal), Number(termMonths));
      return res.status(200).json({ success: true, schedule });
    } catch (err) {
      return next(err);
    }
  }
}

module.exports = new LoanManagementController();
