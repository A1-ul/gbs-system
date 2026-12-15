"use strict";

const logger = require("../../utils/logger");
const creditScoringEngine = require("./credit-scoring.engine");
const { readPersistentStore, writePersistentStore } = require("../../core/database/persistentStore");
const currencyService = require("../currency/currency.service");

const REVIEW_ROLES = new Set([
  "ADMIN", "SUPER_ADMIN", "HEADMASTER", "PRINCIPAL", "CHANCELLOR", "ACCOUNTANT", "HR", "DEVELOPER"
]);

class LoanManagementService {
  async listLoanApplications(tenantId = 1, actorUser = null) {
    const tid = String(parseInt(tenantId, 10) || 1);
    const store = readPersistentStore();
    const list = Array.isArray(store.staffLoanApplications?.[tid]) ? store.staffLoanApplications[tid] : [];
    const role = String(actorUser?.role || "").trim().toUpperCase();
    if (!actorUser || REVIEW_ROLES.has(role)) return list;
    const ownId = String(actorUser?.id || "");
    const ownEmail = String(actorUser?.email || "").trim().toLowerCase();
    return list.filter((item) =>
      (ownId && String(item.borrowerId || "") === ownId) ||
      (ownEmail && String(item.borrowerEmail || "").trim().toLowerCase() === ownEmail)
    );
  }

  async submitLoanApplication(borrowerId, data, tenantId = 1, actorUser = null) {
    const tidNum = parseInt(tenantId, 10) || 1;
    const tid = String(tidNum);
    logger.info("SUBMIT_LOAN_APPLICATION", { borrowerId, tenantId: tidNum });

    const monthlyIncome = Number(data.monthlyIncome ?? 5000);
    const monthlyDebt = Number(data.monthlyDebt ?? 0);
    const amountRequested = Number(data.amountRequested ?? data.amount ?? 10000);
    const termMonths = parseInt(data.termMonths ?? 12, 10);
    const creditEvaluation = creditScoringEngine.evaluateCreditScore(monthlyIncome, monthlyDebt);

    const applicationId = `LOAN-APP-${Date.now()}`;
    const monthlyRate = 0.015; // 1.5% monthly
    const estimatedMonthlyInstallment = parseFloat(((amountRequested * (1 + monthlyRate * termMonths)) / termMonths).toFixed(2));
    const cur = currencyService.getTenantCurrency(tidNum)?.currencyCode || "GHS";
    const borrowerName = `${actorUser?.firstName || ""} ${actorUser?.lastName || ""}`.trim() || actorUser?.email || `Staff #${borrowerId}`;

    const record = {
      success: true,
      applicationId,
      tenantId: tidNum,
      borrowerId,
      borrowerName,
      borrowerEmail: String(actorUser?.email || "").trim().toLowerCase(),
      loanType: String(data.loanType || "PERSONAL").trim().toUpperCase(),
      amountRequested: Number(amountRequested.toFixed(2)),
      currency: cur,
      termMonths,
      purpose: String(data.purpose || "Staff Credit Facility").trim(),
      estimatedMonthlyInstallment,
      creditEvaluation,
      status: creditEvaluation.approvedForLoan ? "APPROVED_PENDING_DISBURSEMENT" : "REJECTED_CREDIT_SCORE",
      createdAt: new Date().toISOString()
    };

    writePersistentStore((curr) => ({
      ...curr,
      staffLoanApplications: {
        ...(curr.staffLoanApplications || {}),
        [tid]: [record, ...((curr.staffLoanApplications || {})[tid] || [])].slice(0, 500)
      }
    }));

    return record;
  }

  async generateRepaymentSchedule(loanAccountId, principal, termMonths, annualInterestRate = 18.0) {
    logger.info("GENERATING_REPAYMENT_SCHEDULE", { loanAccountId, principal, termMonths });

    const monthlyInterestRate = annualInterestRate / 100 / 12;
    const monthlyPrincipal = principal / termMonths;
    const schedule = [];
    let currentBalance = principal;

    for (let i = 1; i <= termMonths; i++) {
      const interestAmount = currentBalance * monthlyInterestRate;
      currentBalance -= monthlyPrincipal;
      
      const dueDate = new Date();
      dueDate.setMonth(dueDate.getMonth() + i);

      schedule.push({
        installmentNumber: i,
        dueDate,
        principalAmount: parseFloat(monthlyPrincipal.toFixed(2)),
        interestAmount: parseFloat(interestAmount.toFixed(2)),
        penaltyAmount: 0.0,
        totalInstallment: parseFloat((monthlyPrincipal + interestAmount).toFixed(2)),
        status: "PENDING"
      });
    }

    return {
      loanAccountId,
      totalInstallments: termMonths,
      schedule
    };
  }
}

module.exports = new LoanManagementService();
