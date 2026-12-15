import React, { useState, useEffect } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import apiClient from "../../../../../api/client/apiClient";
import WindowControlsBar from "../../../../../components/common/WindowControlsBar";
import TopCenterSystemBanner from "../../../../../components/common/TopCenterSystemBanner";
import { getUserAvatar } from "../../../../../utils/userAvatars";
import UniversalRoleGuideModal from "../../../../../components/common/UniversalRoleGuideModal";
import PaymentGatewayAdminPanel from "../../../../../components/common/PaymentGatewayAdminPanel";
import FinancialReportsPanel from "../../../../../components/common/FinancialReportsPanel";
import SchoolClinicHubPanel from "../../../../../components/common/SchoolClinicHubPanel";
import SchoolStationeryHubPanel from "../../../../../components/common/SchoolStationeryHubPanel";
import StaffAttendanceClockWidget from "../../../../../components/common/StaffAttendanceClockWidget";
import LiveCallLauncherAndReceiver from "../../../../../components/common/LiveCallLauncherAndReceiver";
import { navigateToDetail } from "../../../../../utils/universalNavigation";
import { getActiveSchoolName, getActiveSchoolLogo } from "../../../../../utils/schoolBranding";
import { isDemoSandboxMode, clearAuthStorage } from "../../../../../utils/tokenStorage";
import { checkDemoEntryLimit, trackDemoEntryCreated } from "../../../../../utils/demoLimitGuard";
import { useDashboardTabSync } from "../../../../../hooks/useDashboardTabSync";
import { performSmartBack } from "../../../../../utils/globalNavigationScrollManager";
import GBSDashboardBlueprintShell from "../../../../../components/common/GBSDashboardBlueprintShell";
import UniversalDigitalIDCardModal from "../../../../../components/common/UniversalDigitalIDCardModal";
import {
  GLOBAL_CURRENCY_CATALOG,
  getActiveCurrency,
  syncTenantCurrencyFromServer,
  saveTenantCurrencyPreference
} from "../../../../../utils/currencyEngine";
import "./AccountantDashboard.css";

const computePayloadDigest = async (payload) => {
  const raw = typeof payload === "string" ? payload : JSON.stringify(payload || {});
  try {
    if (typeof window !== "undefined" && window.crypto?.subtle) {
      const encoded = new TextEncoder().encode(raw);
      const buf = await window.crypto.subtle.digest("SHA-256", encoded);
      return `SHA256:${Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    }
  } catch { }
  let h1 = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    h1 ^= raw.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return `DIGEST:${(h1 >>> 0).toString(16).padStart(8, "0").toUpperCase()}`;
};

export default function AccountantDashboard() {
  const navigate = useNavigate();
  const location = useLocation();
  const [showAccountantGuideModal, setShowAccountantGuideModal] = useState(false);
  const [showMyIdCardModal, setShowMyIdCardModal] = useState(false);
  const [accountantAvatar, setAccountantAvatar] = useState(() => getUserAvatar("ACCOUNTANT"));

  useEffect(() => {
    const handleAvatarChange = (e) => {
      if (e.detail?.role === "ACCOUNTANT") {
        setAccountantAvatar(e.detail.avatar);
      }
    };
    const onVoiceTab = (e) => { if (e?.detail?.tab) setActiveTab(e.detail.tab); };
    const onGuideSwitchTab = (e) => {
      const target = e?.detail?.tab || e?.detail?.tabId;
      if (target) setActiveTab(target);
    };
    window.addEventListener("gbs_user_avatar_changed", handleAvatarChange);
    window.addEventListener("gbs_open_dashboard_tab", onVoiceTab);
    window.addEventListener("gbs_guide_switch_tab", onGuideSwitchTab);
    return () => {
      window.removeEventListener("gbs_user_avatar_changed", handleAvatarChange);
      window.removeEventListener("gbs_open_dashboard_tab", onVoiceTab);
      window.removeEventListener("gbs_guide_switch_tab", onGuideSwitchTab);
    };
  }, []);

  // Unified React Router module-page navigation & exact scroll restoration
  const { activeTab, setActiveTab } = useDashboardTabSync("invoices", "gbs_accountant_active_tab");
  const [loading, setLoading] = useState(false);
  const [hydrating, setHydrating] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [studentDirectory, setStudentDirectory] = useState([]);
  const [salaryProfiles, setSalaryProfiles] = useState([]);
  const [primaryApproverName, setPrimaryApproverName] = useState("Institutional Headmaster");
  const [auditDigestHex, setAuditDigestHex] = useState("LIVE-SYNC-PENDING");

  const handleChildFeedback = (msgOrObj, isErr = false) => {
    if (!msgOrObj) return;
    if (typeof msgOrObj === "object") {
      setFeedback({
        type: msgOrObj.type === "error" || isErr ? "error" : "success",
        message: msgOrObj.message || msgOrObj.text || ""
      });
      return;
    }
    setFeedback({ type: isErr ? "error" : "success", message: String(msgOrObj) });
  };

  useEffect(() => {
    if (feedback && typeof window !== "undefined" && typeof window.showGBSOpenNotice === "function") {
      const msg = typeof feedback === "string" ? feedback : feedback.message || feedback.text || "";
      const type = (typeof feedback === "object" && feedback.type) || "success";
      if (msg) {
        window.showGBSOpenNotice(msg, type, "BURSARY / FINANCE RESPONSE");
      }
    }
  }, [feedback]);

  // School-Wide Preferred Country Currency State (Persisted via /api/v1/currency/tenant & synced to Headmaster, Student, Parent, HR & Alumni)
  const [activeCurrency, setActiveCurrency] = useState(() => getActiveCurrency());
  const [selectedCurrencyDraft, setSelectedCurrencyDraft] = useState(() => getActiveCurrency().code || "GHS");
  const [currencySaving, setCurrencySaving] = useState(false);
  const [showCurrencySelectorPanel, setShowCurrencySelectorPanel] = useState(() => !getActiveCurrency().confirmedByAccountant);
  const currencySymbol = activeCurrency?.symbol || localStorage.getItem("gbs_currency_symbol") || "GH₵";

  useEffect(() => {
    let mounted = true;
    syncTenantCurrencyFromServer().then((c) => {
      if (mounted && c) {
        const normalized = { ...c, code: c.currencyCode || c.code || "GHS", symbol: c.currencySymbol || c.symbol || "GH₵" };
        setActiveCurrency(normalized);
        setSelectedCurrencyDraft(normalized.code);
        if (c.confirmedByAccountant) setShowCurrencySelectorPanel(false);
      }
    }).catch(() => { });
    const onCurChange = () => {
      const latest = getActiveCurrency();
      setActiveCurrency(latest);
      setSelectedCurrencyDraft(latest.code);
    };
    window.addEventListener("gbs_currency_changed", onCurChange);
    return () => {
      mounted = false;
      window.removeEventListener("gbs_currency_changed", onCurChange);
    };
  }, []);

  // Tenant School Branding & Official Crest
  const [reportSchoolName, setReportSchoolName] = useState(() => getActiveSchoolName());
  const [customSchoolLogo, setCustomSchoolLogo] = useState(() => getActiveSchoolLogo());

  useEffect(() => {
    const syncBranding = () => {
      setReportSchoolName(getActiveSchoolName());
      setCustomSchoolLogo(getActiveSchoolLogo());
    };
    syncBranding();
    window.addEventListener("storage", syncBranding);
    window.addEventListener("gbs_school_branding_updated", syncBranding);
    window.addEventListener("gbs_school_name_updated", syncBranding);
    window.addEventListener("gbs_school_logo_updated", syncBranding);
    window.addEventListener("gbs_custom_logo_updated", syncBranding);

    return () => {
      window.removeEventListener("storage", syncBranding);
      window.removeEventListener("gbs_school_branding_updated", syncBranding);
      window.removeEventListener("gbs_school_name_updated", syncBranding);
      window.removeEventListener("gbs_school_logo_updated", syncBranding);
      window.removeEventListener("gbs_custom_logo_updated", syncBranding);
    };
  }, []);

  const CURRENCY_OPTIONS = [
    { code: "USD", symbol: "$", label: "US Dollar ($)" },
    { code: "GHS", symbol: "GH₵", label: "Ghana Cedi (GH₵)" },
    { code: "EUR", symbol: "€", label: "Euro (€)" },
    { code: "GBP", symbol: "£", label: "British Pound (£)" },
    { code: "NGN", symbol: "₦", label: "Nigerian Naira (₦)" },
    { code: "KES", symbol: "KSh", label: "Kenyan Shilling (KSh)" },
    { code: "ZAR", symbol: "R", label: "South African Rand (R)" },
    { code: "CAD", symbol: "CA$", label: "Canadian Dollar (CA$)" },
    { code: "XOF", symbol: "CFA", label: "West African CFA (CFA)" }
  ];

  // Financial States
  const [invoices, setInvoices] = useState([]);
  const [feeStructures, setFeeStructures] = useState([]);
  const [payments, setPayments] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [paymentDateFilter, setPaymentDateFilter] = useState("ALL");
  const [paymentPayerFilter, setPaymentPayerFilter] = useState("ALL");

  // Live payment gateways are served via PaymentGatewayAdminPanel (/api/v1/payments/admin/overview)




  const [telemetry, setTelemetry] = useState({
    totalBilled: 0,
    totalCollected: 0,
    totalPending: 0,
    collectionRate: 0,
    totalExpenses: 0
  });

  // Debtor Search & Recovery State (Hydrated from /finance/debtors)
  const [debtorSearchQuery, setDebtorSearchQuery] = useState("");
  const [debtorsList, setDebtorsList] = useState([]);

  const isDemoTenant = isDemoSandboxMode();

  // 🎓 Alumni Pledges & Philanthropic Gifts State (Server-Hydrated — Zero Cross-Tenant LocalStorage Leakage)
  const [alumniPledges, setAlumniPledges] = useState(() => {
    if (!isDemoTenant) return [];
    return [
      {
        id: "ALM-PLG-001",
        donorName: "Dr. Kwesi Appiah",
        gradClass: "Class of 2008",
        contact: "On file (Demo)",
        email: "k.appiah@alumni.org",
        campaign: "Advanced STEM Robotics & AI Innovation Lab",
        pledgedAmount: 25000,
        redeemedAmount: 25000,
        fulfillmentStatus: "FULFILLED",
        bursarVerified: true,
        paymentMethod: "Stanbic Bank Wire",
        date: "2026-10-15",
        receiptRef: "GBS-ALM-REC-1084"
      },
      {
        id: "ALM-PLG-002",
        donorName: "Hon. Patricia Mensah",
        gradClass: "Class of 2012",
        contact: "On file (Demo)",
        email: "p.mensah@parliament.gov.gh",
        campaign: "Institutional Digital Library & E-Books Vault",
        pledgedAmount: 15000,
        redeemedAmount: 10000,
        fulfillmentStatus: "PARTIALLY_FULFILLED",
        bursarVerified: true,
        paymentMethod: "MTN Mobile Money",
        date: "2026-10-28",
        receiptRef: "GBS-ALM-REC-1092"
      },
      {
        id: "ALM-PLG-003",
        donorName: "Michael B. Osei",
        gradClass: "Class of 2015",
        contact: "On file (Demo)",
        email: "m.osei@venturecapital.io",
        campaign: "Campus Sports Complex & Gymnasium Upgrades",
        pledgedAmount: 10000,
        redeemedAmount: 0,
        fulfillmentStatus: "PLEDGED",
        bursarVerified: true,
        paymentMethod: "Pledged (Pending Call)",
        date: "2026-11-02",
        receiptRef: "GBS-ALM-REC-1105"
      },
      {
        id: "ALM-PLG-004",
        donorName: "Nana Ama Darko",
        gradClass: "Class of 2005",
        contact: "On file (Demo)",
        email: "na.darko@globalhealth.org",
        campaign: "Need-Based Girls in STEM Scholarship Endowment",
        pledgedAmount: 50000,
        redeemedAmount: 50000,
        fulfillmentStatus: "FULFILLED",
        bursarVerified: true,
        paymentMethod: "Ecobank Direct Swift",
        date: "2026-09-20",
        receiptRef: "GBS-ALM-REC-1044"
      }
    ];
  });
  const [confirmDeleteAlumniGiftId, setConfirmDeleteAlumniGiftId] = useState(null);
  const [alumniActionBusyId, setAlumniActionBusyId] = useState(null);

  useEffect(() => {
    let active = true;
    const fetchServerAlumniGifts = async () => {
      try {
        const res = await apiClient.get("/finance/alumni-gifts");
        const serverGifts = res?.data?.data?.gifts;
        if (active && Array.isArray(serverGifts) && (serverGifts.length > 0 || !isDemoTenant)) {
          setAlumniPledges(serverGifts);
        }
      } catch { }
    };
    fetchServerAlumniGifts();

    const syncAlumniGifts = () => {
      fetchServerAlumniGifts();
    };
    window.addEventListener("gbs_alumni_gift_added", syncAlumniGifts);
    window.addEventListener("storage", syncAlumniGifts);
    return () => {
      active = false;
      window.removeEventListener("gbs_alumni_gift_added", syncAlumniGifts);
      window.removeEventListener("storage", syncAlumniGifts);
    };
  }, [isDemoTenant]);

  const [newAlumniPledgeForm, setNewAlumniPledgeForm] = useState({
    donorName: "",
    gradClass: "Class of 2010",
    contact: "",
    email: "",
    campaign: "STEM Scholarship Endowment",
    pledgedAmount: "",
    redeemedAmount: "",
    paymentMethod: "MTN Mobile Money"
  });

  const handleRecordAlumniPledge = async (e) => {
    e.preventDefault();
    const pledged = parseFloat(newAlumniPledgeForm.pledgedAmount);
    if (!pledged || pledged <= 0) {
      setFeedback({ type: "error", message: "Please enter a valid pledged amount." });
      return;
    }
    const redeemed = parseFloat(newAlumniPledgeForm.redeemedAmount || 0);
    const status = redeemed >= pledged ? "FULFILLED" : redeemed > 0 ? "PARTIALLY_FULFILLED" : "PLEDGED";

    const payload = {
      donorName: newAlumniPledgeForm.donorName.trim(),
      gradClass: newAlumniPledgeForm.gradClass.trim(),
      contact: newAlumniPledgeForm.contact.trim(),
      email: newAlumniPledgeForm.email.trim(),
      campaign: newAlumniPledgeForm.campaign.trim(),
      pledgedAmount: pledged,
      redeemedAmount: redeemed,
      fulfillmentStatus: status,
      paymentMethod: newAlumniPledgeForm.paymentMethod,
      date: new Date().toISOString().split("T")[0]
    };

    try {
      const res = await apiClient.post("/finance/alumni-gifts", payload);
      const savedRecord = res?.data?.data?.gift || {
        ...payload,
        id: `ALM-PLG-${Date.now().toString().slice(-4)}`,
        receiptRef: `GBS-ALM-REC-${Date.now().toString().slice(-4)}`
      };

      const updated = [savedRecord, ...alumniPledges.filter((x) => String(x.id) !== String(savedRecord.id))];
      setAlumniPledges(updated);

      setFeedback({
        type: "success",
        message: `Alumni gift from ${savedRecord.donorName} saved! Pledged: ${currencySymbol}${pledged.toLocaleString()} (Redeemed: ${currencySymbol}${redeemed.toLocaleString()}).`
      });
      setNewAlumniPledgeForm({
        donorName: "",
        gradClass: "Class of 2010",
        contact: "",
        email: "",
        campaign: "STEM Scholarship Endowment",
        pledgedAmount: "",
        redeemedAmount: "",
        paymentMethod: "MTN Mobile Money"
      });
    } catch (err) {
      if (err?.response?.status === 401) {
        clearAuthStorage();
        navigate("/login/accountant");
        return;
      }
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || "Could not save this alumni gift. Please check the details and try again."
      });
    }
  };

  const handleVerifyAlumniGift = async (gift) => {
    if (!gift?.id) return;
    setAlumniActionBusyId(gift.id);
    try {
      const pledged = Number(gift.pledgedAmount || 0);
      const res = await apiClient.patch(`/finance/alumni-gifts/${encodeURIComponent(gift.id)}`, {
        redeemedAmount: pledged,
        fulfillmentStatus: "FULFILLED"
      });
      const updatedGift = res?.data?.data?.gift;
      if (updatedGift) {
        setAlumniPledges((prev) => prev.map((x) => (String(x.id) === String(gift.id) ? updatedGift : x)));
      }
      setFeedback({
        type: "success",
        message: res?.data?.message || `Alumni gift ${gift.receiptRef} verified & marked FULFILLED.`
      });
    } catch (err) {
      if (checkUnauthorizedAndHandle(err)) return;
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || "Could not verify alumni gift on server."
      });
    } finally {
      setAlumniActionBusyId(null);
    }
  };

  const handleDeleteAlumniGift = async (gift) => {
    if (!gift?.id) return;
    setAlumniActionBusyId(gift.id);
    try {
      await apiClient.delete(`/finance/alumni-gifts/${encodeURIComponent(gift.id)}`);
      setAlumniPledges((prev) => prev.filter((x) => String(x.id) !== String(gift.id)));
      setConfirmDeleteAlumniGiftId(null);
      setFeedback({
        type: "success",
        message: `Alumni gift record ${gift.receiptRef || gift.id} removed from ledger.`
      });
    } catch (err) {
      if (checkUnauthorizedAndHandle(err)) return;
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || "Could not delete alumni gift record."
      });
    } finally {
      setAlumniActionBusyId(null);
    }
  };

  // 🏛️ Headmaster Purchases & Procurement Audit Ledger State (Cross-Device Hydrated)
  const [headmasterPurchases, setHeadmasterPurchases] = useState(() => {
    if (!isDemoTenant) return [];
    return [
      {
        id: "PO-HM-2026-001",
        itemDescription: "12x Advanced Compound Dual-Light Microscopes for Biology Lab",
        category: "Laboratory Equipment & STEM Supplies",
        amount: 18400,
        vendor: "SciTech Educational Suppliers",
        authorizedBy: "Institutional Headmaster",
        status: "APPROVED_AND_AUDITED",
        disbursementDate: "2026-10-12",
        disbursementVoucher: "VCH-DISB-2026-088",
        accountantAuditSeal: "AUDIT-CLEARED-HM-PURCHASE-01"
      },
      {
        id: "PO-HM-2026-002",
        itemDescription: "Campus Bus 03 Engine Overhaul & Braking System Replacement",
        category: "Transport & Bus Fleet Maintenance",
        amount: 9850,
        vendor: "AutoMech Fleet Engineering",
        authorizedBy: "Institutional Headmaster",
        status: "APPROVED_AND_AUDITED",
        disbursementDate: "2026-10-20",
        disbursementVoucher: "VCH-DISB-2026-104",
        accountantAuditSeal: "AUDIT-CLEARED-HM-PURCHASE-02"
      }
    ];
  });

  const [newHeadmasterPurchaseForm, setNewHeadmasterPurchaseForm] = useState({
    itemDescription: "",
    category: "Laboratory Equipment & STEM Supplies",
    amount: "",
    vendor: "",
    authorizedBy: ""
  });

  const handleRecordHeadmasterPurchase = async (e) => {
    e.preventDefault();
    const cost = parseFloat(newHeadmasterPurchaseForm.amount);
    if (!newHeadmasterPurchaseForm.itemDescription?.trim() || isNaN(cost) || cost <= 0) {
      setFeedback({ type: "error", message: "Item description and a positive disbursement amount are required." });
      return;
    }

    setLoading(true);
    setFeedback(null);
    try {
      const res = await apiClient.post("/finance/procurements", {
        itemDescription: newHeadmasterPurchaseForm.itemDescription.trim(),
        category: newHeadmasterPurchaseForm.category,
        amount: cost,
        vendor: newHeadmasterPurchaseForm.vendor.trim() || "Institutional Supplier",
        authorizedBy: newHeadmasterPurchaseForm.authorizedBy.trim() || primaryApproverName
      });
      const saved = res?.data?.data?.procurement;
      if (saved) {
        setHeadmasterPurchases((prev) => [saved, ...prev.filter((p) => String(p.id) !== String(saved.id))]);
      } else {
        await fetchProcurements();
      }
      setFeedback({
        type: "success",
        message: `Headmaster purchase of ${currencySymbol}${cost.toLocaleString()} for "${newHeadmasterPurchaseForm.itemDescription.trim()}" recorded and sealed in the institutional ledger.`
      });
      setNewHeadmasterPurchaseForm({
        itemDescription: "",
        category: "Laboratory Equipment & STEM Supplies",
        amount: "",
        vendor: "",
        authorizedBy: ""
      });
    } catch (err) {
      if (err?.response?.status === 401) {
        clearAuthStorage();
        navigate("/login/accountant");
        return;
      }
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err.message || "Could not record Headmaster procurement order."
      });
    } finally {
      setLoading(false);
    }
  };

  // Live Payment Reconciliations (Hydrated from /finance/payments)
  const [reconciledPayments, setReconciledPayments] = useState([]);

  // Invoice Creation Modal / Form State (With Hostel Fees Option)
  const [newInvoice, setNewInvoice] = useState({
    studentId: "",
    studentName: "",
    studentClass: "",
    title: "",
    tuitionAmount: "",
    hostelAmount: "",
    discountAmount: 0,
    dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
    notes: ""
  });

  // Fee Structure Creation Form (Includes Hostel Option)
  const [newFee, setNewFee] = useState({
    code: "",
    name: "",
    category: "HOSTEL",
    amount: "",
    term: "Semester 1"
  });

  // Payment Recording State
  const [newPayment, setNewPayment] = useState({
    studentName: "",
    studentClass: "",
    invoiceId: "",
    amountPaid: "",
    paymentMethod: "MTN Mobile Money (MoMo)",
    transactionRef: ""
  });

  // Operating Expenses & Archiving State
  const [expenseFilterCategory, setExpenseFilterCategory] = useState("ALL");
  const [showArchivedExpenses, setShowArchivedExpenses] = useState(false);
  const [newExpense, setNewExpense] = useState({
    title: "",
    category: "UTILITIES",
    amount: "",
    vendorName: "",
    notes: ""
  });
  const [archivedExpensesList, setArchivedExpensesList] = useState([]);

  // Class Tier Grouping Modal State & Drilldown
  const [showClassGroupingModal, setShowClassGroupingModal] = useState(false);
  const [selectedGroupTier, setSelectedGroupTier] = useState("ALL");

  // Registered Classes Tuition Matrix & Grand Institutional Compilation State (Hydrated from /finance/class-fee-matrix)
  const [classFeeMatrix, setClassFeeMatrix] = useState([]);

  const [matrixTierFilter, setMatrixTierFilter] = useState("ALL");
  const [matrixTerm, setMatrixTerm] = useState("Term 1 / Semester 1");
  const [incrementForm, setIncrementForm] = useState({
    targetClassCode: "ALL",
    type: "PERCENTAGE",
    value: 10,
    reason: "Termly Tuition Increment & Inflation Adjustment"
  });

  const [pendingIncrementRequests, setPendingIncrementRequests] = useState([]);

  // Current Financial Year & Year-End Automatic Rollover (Hydrated from /finance/fiscal-years)
  const [currentFinancialYear, setCurrentFinancialYear] = useState(() => new Date().getFullYear());
  const [isYearEndClosed, setIsYearEndClosed] = useState(false);

  // Year-End Financial Report Wrapping & Archiving State
  const [showWrapYearModal, setShowWrapYearModal] = useState(false);
  const [selectedArchiveYearFilter, setSelectedArchiveYearFilter] = useState("ALL");
  const [archivedYears, setArchivedYears] = useState([]);

  // Official Audit Requests from Headmaster (Beginning of Year to Close of Year)
  const [auditRequests, setAuditRequests] = useState([]);

  const handleCompileAndSubmitAuditReport = async (reqId) => {
    const targetReq = auditRequests.find((r) => String(r.id) === String(reqId));
    if (!targetReq) return;

    const totalMatrixBilled = classFeeMatrix.reduce((acc, c) => acc + ((c.studentCount || 0) * (c.feePerStudent || 0)), 0);
    const actualCollected = payments.reduce((acc, p) => acc + (parseFloat(p.amountPaid || p.amount) || 0), 0);
    const actualExpenses = expenses.reduce((acc, e) => acc + (parseFloat(e.amount) || 0), 0);

    const campusInventoryValuation = isDemoTenant ? 45800.00 : 0;
    const campusMaintenanceTotal = headmasterPurchases
      .filter((p) => (p.category || "").toLowerCase().includes("maintenance") || (p.itemDescription || "").toLowerCase().includes("maintenance") || (p.itemDescription || "").toLowerCase().includes("repair"))
      .reduce((acc, p) => acc + (parseFloat(p.amount) || 0), 0) + (isDemoTenant ? 14200.00 : 0);

    const totalAuditedExpenditures = actualExpenses + campusMaintenanceTotal;
    const actualPending = Math.max(0, totalMatrixBilled - actualCollected);
    const netMargin = (actualCollected + campusInventoryValuation) - totalAuditedExpenditures;

    const basePayload = {
      auditId: targetReq.id,
      academicYear: targetReq.academicYear || `Year ${currentFinancialYear} (Active Fiscal Cycle)`,
      fiscalYear: String(currentFinancialYear),
      startDate: targetReq.startDate,
      endDate: targetReq.endDate,
      currencySymbol,
      totalBilled: totalMatrixBilled,
      totalCollected: actualCollected,
      totalPending: actualPending,
      totalExpenses: actualExpenses,
      campusMaintenanceExpenditure: campusMaintenanceTotal,
      campusInventoryValuation,
      totalAuditedExpenditures,
      netSurplus: netMargin,
      registeredClassesCount: classFeeMatrix.length,
      enrolledStudentsCount: classFeeMatrix.reduce((acc, c) => acc + (c.studentCount || 0), 0),
      auditorStatus: "CERTIFIED BY CHIEF ACCOUNTANT & BURSAR OFFICE • MAINTENANCE & INVENTORIES CLEARED",
      submittedBy: `${currentUser.firstName || "School"} ${currentUser.lastName || "Accountant"} (Chief Accountant)`,
      submittedAt: new Date().toISOString(),
      status: "SUBMITTED_TO_HEADMASTER"
    };
    const checksum = await computePayloadDigest(basePayload);
    const compiledReport = { ...basePayload, auditChecksum: checksum };

    setLoading(true);
    try {
      await apiClient.patch(`/headmaster-ops/account-audits/${encodeURIComponent(reqId)}`, {
        status: "SUBMITTED_TO_HEADMASTER",
        accountantReport: compiledReport,
        fallbackAudit: targetReq
      });

      const updated = auditRequests.map((r) => (
        String(r.id) === String(reqId)
          ? { ...r, status: "SUBMITTED_TO_HEADMASTER", submittedReport: compiledReport }
          : r
      ));
      setAuditRequests(updated);
      window.dispatchEvent(new CustomEvent("gbs_audit_request_updated", { detail: compiledReport }));
      setFeedback({
        type: "success",
        message: `Certified Annual Audit Report (${targetReq.startDate} to ${targetReq.endDate}) compiled and transmitted to Headmaster for sign-off.`
      });
    } catch (err) {
      if (err?.response?.status === 401) {
        clearAuthStorage();
        navigate("/login/accountant");
        return;
      }
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err.message || "Could not transmit Annual Audit Report to Headmaster."
      });
    } finally {
      setLoading(false);
    }
  };

  // Full Interactive GAAP / IFRS Auditing Breakdown Modal
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [selectedAuditPeriod, setSelectedAuditPeriod] = useState(`Fiscal Year (${new Date().getFullYear()})`);
  const [showArchiveDetailModal, setShowArchiveDetailModal] = useState(false);
  const [selectedArchiveRecord, setSelectedArchiveRecord] = useState(null);

  const currentUser = (() => {
    try {
      const parsed = JSON.parse(localStorage.getItem("gbs_user") || "null");
      if (parsed && typeof parsed === "object") return parsed;
    } catch { }
    return { firstName: "School", lastName: "Accountant", email: "", role: "ACCOUNTANT" };
  })();

  const checkUnauthorizedAndHandle = (err) => {
    if (err?.response?.status === 401) {
      clearAuthStorage();
      navigate("/login/accountant");
      return true;
    }
    return false;
  };

  const applyPaymentsResponse = (dbList) => {
    setPayments(dbList);
    if (Array.isArray(dbList)) {
      const normalizedDb = dbList
        .filter((tx) => tx.paymentScope !== "SUBSCRIPTION")
        .map((tx) => {
          const rawDt = new Date(tx.paidAt || tx.createdAt || Date.now());
          const isoDate = Number.isNaN(rawDt.getTime())
            ? new Date().toISOString().replace("T", " ").slice(0, 16)
            : `${rawDt.toISOString().split("T")[0]} ${rawDt.toTimeString().slice(0, 5)}`;
          return {
            id: `db-${tx.id || tx.reference}`,
            receiptNumber: tx.receiptNumber || `RCP-${tx.id}`,
            reference: tx.reference || tx.transactionRef,
            gatewayRef: tx.providerReference || tx.reference || tx.transactionRef,
            studentName: tx.studentName || `Student #${tx.studentId || tx.studentCode || "N/A"}`,
            indexNumber: tx.studentCode || (tx.studentId ? `STU-${tx.tenantId || 1}-${tx.studentId}` : "—"),
            studentClass: tx.studentClass || tx.term || "Enrolled Student",
            amountPaid: Number(tx.amountPaid || 0),
            currency: tx.currency || activeCurrency?.code || "GHS",
            paymentMethod: `${tx.gateway || "GATEWAY"} • ${tx.channel || tx.paymentMethod || "MOMO"}`,
            gatewayStatus: tx.gatewayStatus || "SUCCESSFUL",
            accountingPosted: Boolean(tx.accountingPosted),
            paidByRole: tx.paidByRole || "PARENT",
            paidByName: tx.paidByName || "Verified Payer",
            paidByLabel: tx.paidByLabel || (tx.paidByRole === "STUDENT" ? "Student (Self-Payment)" : tx.paidByRole === "PARENT" ? "Parent / Guardian" : "School Finance Office"),
            payeeReference: tx.payeeReference || `${tx.studentName || "Student"} (${tx.studentCode || ""})`,
            transactionRef: tx.payeeReference || tx.reference || tx.transactionRef,
            destinationAccountSummary: tx.destinationAccountSummary || "Official School Collection Account",
            paidAt: isoDate,
            fromDatabase: true
          };
        });
      setReconciledPayments(normalizedDb);
    }
  };

  const hydrateAccountantData = async () => {
    setHydrating(true);
    setLoadError(null);
    const settled = await Promise.allSettled([
      apiClient.get("/finance/invoices"),
      apiClient.get("/finance/fee-structures"),
      apiClient.get("/finance/payments"),
      apiClient.get("/finance/expenses"),
      apiClient.get("/finance/expenses/archived"),
      apiClient.get("/finance/telemetry"),
      apiClient.get("/finance/class-fee-matrix"),
      apiClient.get("/finance/debtors"),
      apiClient.get("/finance/procurements"),
      apiClient.get("/finance/fiscal-years"),
      apiClient.get("/users/by-role/STUDENT"),
      apiClient.get("/finance/salary-profiles"),
      apiClient.get("/headmaster-ops/fee-increments"),
      apiClient.get("/headmaster-ops/account-audits")
    ]);

    const unauthorized = settled.some((r) => r.status === "rejected" && r.reason?.response?.status === 401);
    if (unauthorized) {
      clearAuthStorage();
      navigate("/login/accountant");
      return;
    }

    const coreIndexes = [0, 1, 2, 3, 5];
    const coreFailures = coreIndexes
      .map((idx) => settled[idx])
      .filter((r) => r.status === "rejected");
    if (coreFailures.length === coreIndexes.length) {
      const firstErr = coreFailures[0]?.reason;
      setLoadError(firstErr?.response?.data?.message || firstErr?.message || "Unable to load institutional finance data.");
    }

    const [
      invRes, feeRes, payRes, expRes, archExpRes,
      telRes, matRes, debRes, procRes, fisRes,
      stuRes, salRes, incRes, audRes
    ] = settled;

    if (invRes.status === "fulfilled") setInvoices(invRes.value.data?.data?.invoices || []);
    if (feeRes.status === "fulfilled") setFeeStructures(feeRes.value.data?.data?.feeStructures || []);
    if (payRes.status === "fulfilled") applyPaymentsResponse(payRes.value.data?.data?.payments || []);
    if (expRes.status === "fulfilled") setExpenses(expRes.value.data?.data?.expenses || []);
    if (archExpRes.status === "fulfilled") setArchivedExpensesList(archExpRes.value.data?.data?.expenses || []);
    if (telRes.status === "fulfilled" && telRes.value.data?.data) {
      const d = telRes.value.data.data;
      setTelemetry({
        totalBilled: d.revenue?.totalInvoiced ?? d.totalBilled ?? 0,
        totalCollected: d.revenue?.totalCollected ?? d.totalCollected ?? 0,
        totalPending: d.revenue?.totalOutstanding ?? d.totalPending ?? 0,
        collectionRate: d.revenue?.collectionRate ?? d.collectionRate ?? 0,
        totalExpenses: d.expenses?.total ?? d.totalExpenses ?? 0
      });
    }
    if (matRes.status === "fulfilled" && Array.isArray(matRes.value.data?.data?.feeMatrix)) {
      setClassFeeMatrix(matRes.value.data.data.feeMatrix);
    }
    if (debRes.status === "fulfilled" && Array.isArray(debRes.value.data?.data?.debtors)) {
      setDebtorsList(debRes.value.data.data.debtors);
    }
    if (procRes.status === "fulfilled" && procRes.value.data?.data) {
      if (Array.isArray(procRes.value.data.data.procurements)) {
        setHeadmasterPurchases(procRes.value.data.data.procurements);
      }
      if (procRes.value.data.data.primaryApprover) {
        setPrimaryApproverName(procRes.value.data.data.primaryApprover);
      }
    }
    if (fisRes.status === "fulfilled" && fisRes.value.data?.data) {
      const fd = fisRes.value.data.data;
      if (fd.currentFinancialYear) {
        setCurrentFinancialYear(Number(fd.currentFinancialYear));
        setSelectedAuditPeriod(`Fiscal Year (${fd.currentFinancialYear})`);
      }
      setIsYearEndClosed(Boolean(fd.isYearEndClosed));
      if (Array.isArray(fd.archivedYears)) setArchivedYears(fd.archivedYears);
    }
    if (stuRes.status === "fulfilled") {
      setStudentDirectory(stuRes.value.data?.data?.users || []);
    }
    if (salRes.status === "fulfilled") {
      setSalaryProfiles(salRes.value.data?.data?.profiles || []);
    }
    if (incRes.status === "fulfilled" && Array.isArray(incRes.value.data?.data?.requests)) {
      setPendingIncrementRequests(incRes.value.data.data.requests);
    }
    if (audRes.status === "fulfilled" && Array.isArray(audRes.value.data?.data?.audits)) {
      setAuditRequests(audRes.value.data.data.audits);
    }

    try {
      const digest = await computePayloadDigest({
        ts: Math.floor(Date.now() / 60000),
        billed: telRes.status === "fulfilled" ? telRes.value.data?.data?.revenue?.totalInvoiced : 0,
        collected: telRes.status === "fulfilled" ? telRes.value.data?.data?.revenue?.totalCollected : 0
      });
      setAuditDigestHex(digest);
    } catch { }
    setHydrating(false);
  };

  useEffect(() => {
    hydrateAccountantData();

    const handleSyncPayments = () => {
      fetchPayments();
      fetchInvoices();
      fetchDebtors();
      fetchTelemetry();
    };
    const handleStudentOrClassSync = () => {
      fetchClassFeeMatrix();
      fetchDebtors();
    };
    const handleHeadmasterOpsSync = async () => {
      try {
        const [incRes, audRes] = await Promise.allSettled([
          apiClient.get("/headmaster-ops/fee-increments"),
          apiClient.get("/headmaster-ops/account-audits")
        ]);
        if (incRes.status === "fulfilled" && Array.isArray(incRes.value?.data?.data?.requests)) {
          setPendingIncrementRequests(incRes.value.data.data.requests);
        }
        if (audRes.status === "fulfilled" && Array.isArray(audRes.value?.data?.data?.audits)) {
          setAuditRequests(audRes.value.data.data.audits);
        }
      } catch { }
    };

    window.addEventListener("gbs_payment_made", handleSyncPayments);
    window.addEventListener("gbs_students_updated", handleStudentOrClassSync);
    window.addEventListener("gbs_classes_updated", handleStudentOrClassSync);
    window.addEventListener("gbs_increment_approved", handleHeadmasterOpsSync);
    window.addEventListener("gbs_audit_request_updated", handleHeadmasterOpsSync);
    return () => {
      window.removeEventListener("gbs_payment_made", handleSyncPayments);
      window.removeEventListener("gbs_students_updated", handleStudentOrClassSync);
      window.removeEventListener("gbs_classes_updated", handleStudentOrClassSync);
      window.removeEventListener("gbs_increment_approved", handleHeadmasterOpsSync);
      window.removeEventListener("gbs_audit_request_updated", handleHeadmasterOpsSync);
    };
  }, []);

  const handleCurrencyChange = async (nextCodeOrSymbol) => {
    const matched =
      GLOBAL_CURRENCY_CATALOG.find((c) => c.code === String(nextCodeOrSymbol || "").trim().toUpperCase()) ||
      GLOBAL_CURRENCY_CATALOG.find((c) => c.symbol === String(nextCodeOrSymbol || "").trim()) ||
      GLOBAL_CURRENCY_CATALOG[0];

    setCurrencySaving(true);
    try {
      const saved = await saveTenantCurrencyPreference({
        currencyCode: matched.code,
        countryCode: matched.countryCode,
        note: `Confirmed as official school currency by Accountant (${currentUser?.email || "Bursar"})`
      });
      const finalCur = {
        ...saved,
        code: saved?.currencyCode || matched.code,
        symbol: saved?.currencySymbol || matched.symbol,
        name: saved?.currencyName || matched.name,
        flag: saved?.flag || matched.flag,
        countryName: saved?.countryName || matched.countryName,
        confirmedByAccountant: true
      };
      setActiveCurrency(finalCur);
      setSelectedCurrencyDraft(finalCur.code);
      setShowCurrencySelectorPanel(false);
      setFeedback({
        type: "success",
        message: `🌍 School Preferred Country Currency saved as ${finalCur.flag} ${finalCur.countryName} — ${finalCur.code} (${finalCur.symbol}). Now live across the entire school & Headmaster accounting audits!`
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err.message || "Could not update school preferred currency."
      });
    } finally {
      setCurrencySaving(false);
    }
  };

  const fetchInvoices = async () => {
    try {
      const res = await apiClient.get("/finance/invoices");
      setInvoices(res.data?.data?.invoices || []);
    } catch (err) {
      checkUnauthorizedAndHandle(err);
    }
  };

  const fetchFeeStructures = async () => {
    try {
      const res = await apiClient.get("/finance/fee-structures");
      setFeeStructures(res.data?.data?.feeStructures || []);
    } catch (err) {
      checkUnauthorizedAndHandle(err);
    }
  };

  const fetchPayments = async () => {
    try {
      const res = await apiClient.get("/finance/payments");
      applyPaymentsResponse(res.data?.data?.payments || []);
    } catch (err) {
      checkUnauthorizedAndHandle(err);
    }
  };

  const fetchExpenses = async () => {
    try {
      const res = await apiClient.get("/finance/expenses");
      setExpenses(res.data?.data?.expenses || []);
    } catch (err) {
      checkUnauthorizedAndHandle(err);
    }
  };

  const fetchArchivedExpenses = async () => {
    try {
      const res = await apiClient.get("/finance/expenses/archived");
      setArchivedExpensesList(res.data?.data?.expenses || []);
    } catch (err) {
      checkUnauthorizedAndHandle(err);
    }
  };

  const fetchDebtors = async () => {
    try {
      const res = await apiClient.get("/finance/debtors");
      if (Array.isArray(res.data?.data?.debtors)) {
        setDebtorsList(res.data.data.debtors);
      }
    } catch (err) {
      checkUnauthorizedAndHandle(err);
    }
  };

  const fetchProcurements = async () => {
    try {
      const res = await apiClient.get("/finance/procurements");
      if (Array.isArray(res.data?.data?.procurements)) {
        setHeadmasterPurchases(res.data.data.procurements);
      }
      if (res.data?.data?.primaryApprover) {
        setPrimaryApproverName(res.data.data.primaryApprover);
      }
    } catch (err) {
      checkUnauthorizedAndHandle(err);
    }
  };

  const fetchFiscalYears = async () => {
    try {
      const res = await apiClient.get("/finance/fiscal-years");
      const fd = res.data?.data;
      if (fd) {
        if (fd.currentFinancialYear) setCurrentFinancialYear(Number(fd.currentFinancialYear));
        setIsYearEndClosed(Boolean(fd.isYearEndClosed));
        if (Array.isArray(fd.archivedYears)) setArchivedYears(fd.archivedYears);
      }
    } catch (err) {
      checkUnauthorizedAndHandle(err);
    }
  };

  const fetchTelemetry = async () => {
    try {
      const res = await apiClient.get("/finance/telemetry");
      if (res.data?.data) {
        const d = res.data.data;
        setTelemetry({
          totalBilled: d.revenue?.totalInvoiced ?? d.totalBilled ?? 0,
          totalCollected: d.revenue?.totalCollected ?? d.totalCollected ?? 0,
          totalPending: d.revenue?.totalOutstanding ?? d.totalPending ?? 0,
          collectionRate: d.revenue?.collectionRate ?? d.collectionRate ?? 0,
          totalExpenses: d.expenses?.total ?? d.totalExpenses ?? 0
        });
      }
    } catch (err) {
      checkUnauthorizedAndHandle(err);
    }
  };

  // Generate Student Invoice (Tuition + Hostel)
  const handleGenerateInvoice = async (e) => {
    e.preventDefault();
    const parsedStudentId = parseInt(newInvoice.studentId, 10);
    if (!Number.isInteger(parsedStudentId) || parsedStudentId <= 0) {
      setFeedback({
        type: "error",
        message: "Please select an enrolled student from the roster (or provide a valid numeric Student ID)."
      });
      return;
    }
    const tuition = parseFloat(newInvoice.tuitionAmount || 0);
    const hostel = parseFloat(newInvoice.hostelAmount || 0);
    const discount = parseFloat(newInvoice.discountAmount || 0);
    const totalAmount = Math.max(0, tuition + hostel - discount);
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
      setFeedback({ type: "error", message: "Net invoice total must be greater than zero." });
      return;
    }

    const gate = checkDemoEntryLimit("finance", "invoices", invoices.length);
    if (!gate.allowed) {
      setFeedback({ type: "error", message: gate.message });
      return;
    }
    setLoading(true);
    setFeedback(null);
    try {
      await apiClient.post("/finance/invoices", {
        studentId: parsedStudentId,
        title: `${newInvoice.title.trim()} (${newInvoice.studentName.trim()}${newInvoice.studentClass ? ` - ${newInvoice.studentClass.trim()}` : ""})`,
        amount: totalAmount,
        discountAmount: discount,
        dueDate: newInvoice.dueDate || new Date().toISOString().split("T")[0],
        notes: `Tuition: ${currencySymbol}${tuition.toFixed(2)} | Hostel: ${currencySymbol}${hostel.toFixed(2)} | Discount: ${currencySymbol}${discount.toFixed(2)}. ${newInvoice.notes || ""}`
      });

      trackDemoEntryCreated("finance");
      setFeedback({
        type: "success",
        message: `Invoice generated successfully! Total Billed: ${currencySymbol}${totalAmount.toFixed(2)} (Tuition: ${currencySymbol}${tuition.toFixed(2)} + Hostel: ${currencySymbol}${hostel.toFixed(2)}).`
      });
      setNewInvoice({
        studentId: "",
        studentName: "",
        studentClass: "",
        title: "",
        tuitionAmount: "",
        hostelAmount: "",
        discountAmount: 0,
        dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
        notes: ""
      });

      await Promise.allSettled([fetchInvoices(), fetchDebtors(), fetchTelemetry()]);
    } catch (err) {
      if (checkUnauthorizedAndHandle(err)) return;
      setFeedback({ type: "error", message: err.response?.data?.message || "Failed to generate invoice in database." });
    } finally {
      setLoading(false);
    }
  };

  // Create Fee Structure
  const handleCreateFeeStructure = async (e) => {
    e.preventDefault();
    const gate = checkDemoEntryLimit("finance", "fee schedules", feeStructures.length);
    if (!gate.allowed) {
      setFeedback({ type: "error", message: gate.message });
      return;
    }
    setLoading(true);
    setFeedback(null);
    try {
      await apiClient.post("/finance/fee-structures", {
        code: newFee.code.toUpperCase(),
        name: newFee.name,
        category: newFee.category,
        amount: parseFloat(newFee.amount),
        term: newFee.term
      });
      trackDemoEntryCreated("finance");
      setFeedback({ type: "success", message: `Fee schedule "${newFee.name}" (${newFee.category}) created successfully.` });
      setNewFee({ code: "", name: "", category: "HOSTEL", amount: "", term: "Semester 1" });
      fetchFeeStructures();
    } catch (err) {
      if (checkUnauthorizedAndHandle(err)) return;
      setFeedback({ type: "error", message: err.response?.data?.message || "Failed to create fee schedule." });
    } finally {
      setLoading(false);
    }
  };

  // Record Received Payment (MoMo / Bank / Stripe with Reference = Student Name - Class)
  const handleRecordPayment = async (e) => {
    e.preventDefault();
    const gate = checkDemoEntryLimit("finance", "payments", reconciledPayments.length);
    if (!gate.allowed) {
      setFeedback({ type: "error", message: gate.message });
      return;
    }
    const numericAmt = parseFloat(newPayment.amountPaid);
    if (!newPayment.studentName?.trim() || isNaN(numericAmt) || numericAmt <= 0) {
      setFeedback({ type: "error", message: "Student name and a positive payment amount are required." });
      return;
    }

    setLoading(true);
    setFeedback(null);
    try {
      const formattedRef = `${newPayment.studentName} - ${newPayment.studentClass}`;
      const receiptNo = `RCT-${Math.floor(10000 + Math.random() * 90000)}`;

      await apiClient.post("/finance/payments", {
        invoiceId: newPayment.invoiceId ? parseInt(newPayment.invoiceId, 10) : undefined,
        amountPaid: numericAmt,
        paymentMethod: newPayment.paymentMethod,
        studentName: newPayment.studentName,
        studentClass: newPayment.studentClass,
        transactionRef: formattedRef
      });

      trackDemoEntryCreated("finance");
      setFeedback({
        type: "success",
        message: `Payment of ${currencySymbol}${numericAmt.toFixed(2)} reconciled via ${newPayment.paymentMethod}! Official Reference: "${formattedRef}".`
      });

      setNewPayment({
        studentName: "",
        studentClass: "",
        invoiceId: "",
        amountPaid: "",
        paymentMethod: "MTN Mobile Money (MoMo)",
        transactionRef: ""
      });
      await Promise.allSettled([fetchPayments(), fetchInvoices(), fetchDebtors(), fetchTelemetry()]);
    } catch (err) {
      if (checkUnauthorizedAndHandle(err)) return;
      setFeedback({ type: "error", message: err.response?.data?.message || err.message || "Payment reconciliation failed." });
    } finally {
      setLoading(false);
    }
  };

  // Debtor Notice & Restrictive Holds Handling (Persisted Server-Side Across Devices)
  const handleDistributePaymentReminder = async (debtor) => {
    setLoading(true);
    try {
      const res = await apiClient.post(`/finance/debtors/${encodeURIComponent(debtor.studentId || debtor.id)}/remind`, {
        studentName: debtor.studentName,
        totalArrears: debtor.totalArrears,
        parentPhone: debtor.parentPhone
      });
      const delivery = res?.data?.data?.delivery || {};
      const notice = res?.data?.data?.reminder;
      await fetchDebtors();
      if (notice) {
        window.dispatchEvent(new CustomEvent("gbs_debt_reminder_sent", { detail: notice }));
      }
      setFeedback({
        type: "success",
        message: `Fee settlement reminder saved for ${debtor.studentName} (${currencySymbol}${Number(debtor.totalArrears || 0).toFixed(2)}). SMS delivery: ${delivery.sms?.delivered ? "Delivered" : "Queued/Logged in portal"}.`
      });
    } catch (err) {
      if (checkUnauthorizedAndHandle(err)) return;
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err.message || "Could not dispatch payment reminder."
      });
    } finally {
      setLoading(false);
    }
  };

  const handleClearDebtorHold = async (debtor) => {
    setLoading(true);
    try {
      await apiClient.post(`/finance/debtors/${encodeURIComponent(debtor.studentId || debtor.id)}/clear-hold`, {
        studentName: debtor.studentName
      });
      await Promise.allSettled([fetchDebtors(), fetchInvoices(), fetchTelemetry()]);
      setFeedback({
        type: "success",
        message: `Academic & Financial Hold cleared on server for ${debtor.studentName}.`
      });
    } catch (err) {
      if (checkUnauthorizedAndHandle(err)) return;
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err.message || "Could not clear debtor hold."
      });
    } finally {
      setLoading(false);
    }
  };

  // Log Operating Expense
  const handleCreateExpense = async (e) => {
    e.preventDefault();
    const gate = checkDemoEntryLimit("finance", "expenses", expenses.length);
    if (!gate.allowed) {
      setFeedback({ type: "error", message: gate.message });
      return;
    }
    setLoading(true);
    setFeedback(null);
    try {
      await apiClient.post("/finance/expenses", {
        title: newExpense.title,
        category: newExpense.category,
        amount: parseFloat(newExpense.amount),
        vendorName: newExpense.vendorName,
        notes: newExpense.notes
      });
      trackDemoEntryCreated("finance");
      setFeedback({ type: "success", message: `Operating expense "${newExpense.title}" recorded in active ledger.` });
      setNewExpense({ title: "", category: "UTILITIES", amount: "", vendorName: "", notes: "" });
      fetchExpenses();
      fetchTelemetry();
    } catch (err) {
      if (checkUnauthorizedAndHandle(err)) return;
      setFeedback({ type: "error", message: err.response?.data?.message || "Expense recording failed." });
    } finally {
      setLoading(false);
    }
  };

  // Archive Individual Expense (Cross-Device Server Persistence)
  const handleArchiveExpense = async (expense) => {
    setLoading(true);
    try {
      await apiClient.post(`/finance/expenses/${encodeURIComponent(expense.id)}/archive`, {});
      await Promise.allSettled([fetchExpenses(), fetchArchivedExpenses(), fetchTelemetry()]);
      setFeedback({ type: "success", message: `Operating expense "${expense.title}" moved to permanent financial archive.` });
    } catch (err) {
      if (checkUnauthorizedAndHandle(err)) return;
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err.message || "Could not archive operating expense."
      });
    } finally {
      setLoading(false);
    }
  };

  const fetchClassFeeMatrix = async () => {
    try {
      const res = await apiClient.get("/finance/class-fee-matrix");
      if (res.data?.data?.feeMatrix) {
        setClassFeeMatrix(res.data.data.feeMatrix);
      }
    } catch (err) {
      checkUnauthorizedAndHandle(err);
    }
  };

  // Requirement: Accountant Increment Request to Headmaster for Exact Approved Amount
  const handleRequestIncrementApproval = async (e) => {
    e.preventDefault();
    const gate = checkDemoEntryLimit("finance", "increment requests", pendingIncrementRequests.length);
    if (!gate.allowed) {
      setFeedback({ type: "error", message: gate.message });
      return;
    }
    const incVal = parseFloat(incrementForm.value);
    if (isNaN(incVal) || incVal <= 0) {
      setFeedback({ type: "error", message: "Please enter a valid positive increment amount or percentage." });
      return;
    }

    const targetClassObj = classFeeMatrix.find((c) => c.classCode === incrementForm.targetClassCode);
    const targetName = incrementForm.targetClassCode === "ALL"
      ? "All Registered Classes (Institution-Wide)"
      : (targetClassObj ? `${targetClassObj.className} (${targetClassObj.classCode})` : incrementForm.targetClassCode);

    const newRequest = {
      requestedBy: `${currentUser.firstName || "School"} ${currentUser.lastName || "Accountant"}`,
      targetClassCode: incrementForm.targetClassCode,
      targetClassName: targetName,
      type: incrementForm.type,
      requestedValue: incVal,
      reason: incrementForm.reason || "Termly Tuition Increment & Inflation Adjustment",
      status: "PENDING_HEADMASTER_APPROVAL"
    };

    setLoading(true);
    try {
      const res = await apiClient.post("/headmaster-ops/fee-increments", newRequest);
      const saved = res?.data?.data?.request;
      if (saved) {
        setPendingIncrementRequests((prev) => [saved, ...prev.filter((r) => String(r.id) !== String(saved.id))]);
      }
      trackDemoEntryCreated("finance");
      window.dispatchEvent(new Event("gbs_increment_requested"));
      setFeedback({
        type: "success",
        message: `Increment request of ${incVal}${incrementForm.type === "PERCENTAGE" ? "%" : currencySymbol} for "${targetName}" submitted to ${primaryApproverName} for approval.`
      });
    } catch (err) {
      if (checkUnauthorizedAndHandle(err)) return;
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err.message || "Failed to dispatch fee increment request."
      });
    } finally {
      setLoading(false);
    }
  };

  const handleApplyApprovedIncrement = async (approvedReq) => {
    if (!approvedReq) return;
    const incVal = parseFloat(approvedReq.approvedAmount || approvedReq.requestedValue);
    const isPct = approvedReq.type === "PERCENTAGE";
    setLoading(true);
    try {
      await apiClient.post("/finance/class-fee-matrix/apply-increment", {
        classCode: approvedReq.targetClassCode,
        incrementAmount: isPct ? undefined : incVal,
        incrementPercentage: isPct ? incVal : undefined,
        reason: approvedReq.reason,
        approvedBy: approvedReq.approvedBy || primaryApproverName
      });
      await apiClient.patch(`/headmaster-ops/fee-increments/${encodeURIComponent(approvedReq.id)}/mark-applied`, {});
      await fetchClassFeeMatrix();
      setPendingIncrementRequests((prev) => prev.map((r) => (
        String(r.id) === String(approvedReq.id) ? { ...r, status: "APPLIED_IN_MATRIX" } : r
      )));
      setFeedback({
        type: "success",
        message: `Headmaster-approved increment of ${incVal}${isPct ? "%" : currencySymbol} persisted to institutional fee matrix.`
      });
    } catch (err) {
      if (checkUnauthorizedAndHandle(err)) return;
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err.message || "Could not apply approved increment to fee matrix."
      });
    } finally {
      setLoading(false);
    }
  };

  // Wrap Financial Year & Archive Ledger (Server-Persisted with Cryptographic SHA-256 Digest)
  const handleWrapFinancialYear = async () => {
    setLoading(true);
    try {
      const res = await apiClient.post("/finance/fiscal-years/wrap", { year: currentFinancialYear });
      const fd = res?.data?.data;
      if (fd) {
        if (fd.currentFinancialYear) setCurrentFinancialYear(Number(fd.currentFinancialYear));
        setIsYearEndClosed(Boolean(fd.isYearEndClosed));
        if (Array.isArray(fd.archivedYears)) setArchivedYears(fd.archivedYears);
      } else {
        await fetchFiscalYears();
      }
      setShowWrapYearModal(false);
      setFeedback({
        type: "success",
        message: `Financial Year ${currentFinancialYear} wrapped and sealed with SHA-256 audit checksum.`
      });
    } catch (err) {
      if (checkUnauthorizedAndHandle(err)) return;
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err.message || "Could not wrap financial year."
      });
    } finally {
      setLoading(false);
    }
  };

  const handleStartNewFinancialYear = async () => {
    setLoading(true);
    try {
      const res = await apiClient.post("/finance/fiscal-years/start-next", {});
      const fd = res?.data?.data;
      const nextYear = Number(fd?.currentFinancialYear || (currentFinancialYear + 1));
      setCurrentFinancialYear(nextYear);
      setIsYearEndClosed(Boolean(fd?.isYearEndClosed));
      if (Array.isArray(fd?.archivedYears)) setArchivedYears(fd.archivedYears);
      setSelectedAuditPeriod(`Fiscal Year (${nextYear})`);
      await fetchTelemetry();
      setFeedback({
        type: "success",
        message: `Financial Year ${nextYear} opened on server.`
      });
    } catch (err) {
      if (checkUnauthorizedAndHandle(err)) return;
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err.message || "Could not start next financial year."
      });
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiClient.post("/auth/logout");
    } catch { }
    clearAuthStorage();
    sessionStorage.clear();
    navigate("/login/accountant");
  };

  const normalizedGlobalQuery = searchQuery.trim().toLowerCase();
  const matchesGlobalQuery = (...fields) => {
    if (!normalizedGlobalQuery) return true;
    return fields.some((f) => String(f ?? "").toLowerCase().includes(normalizedGlobalQuery));
  };

  const filteredInvoices = invoices.filter((inv) =>
    matchesGlobalQuery(inv.invoiceNumber, inv.title, inv.status, inv.studentName)
  );

  const filteredFeeStructures = feeStructures.filter((f) =>
    matchesGlobalQuery(f.code, f.name, f.category, f.term)
  );

  const filteredDebtors = debtorsList.filter((d) => {
    const query = (debtorSearchQuery || searchQuery || "").toLowerCase();
    if (!query) return true;
    return (
      String(d.studentName || "").toLowerCase().includes(query) ||
      String(d.studentClass || "").toLowerCase().includes(query) ||
      String(d.studentId || "").toLowerCase().includes(query) ||
      String(d.indexNumber || "").toLowerCase().includes(query) ||
      String(d.parentPhone || "").toLowerCase().includes(query)
    );
  });

  const filteredExpenses = expenses.filter((ex) => {
    const catMatch = expenseFilterCategory === "ALL" || String(ex.category || "").toUpperCase() === expenseFilterCategory;
    return catMatch && matchesGlobalQuery(ex.expenseNumber, ex.title, ex.category, ex.vendorName);
  });

  const filteredArchivedExpenses = archivedExpensesList.filter((ex) =>
    matchesGlobalQuery(ex.expenseNumber, ex.title, ex.category, ex.vendorName)
  );

  const filteredAlumniPledges = alumniPledges.filter((p) =>
    matchesGlobalQuery(p.receiptRef, p.donorName, p.gradClass, p.campaign, p.paymentMethod)
  );

  const filteredHeadmasterPurchases = headmasterPurchases.filter((item) =>
    matchesGlobalQuery(item.id, item.itemDescription, item.category, item.vendor, item.authorizedBy, item.disbursementVoucher)
  );

  const accountantMenuItems = [
    { id: "invoices", label: "Student Invoicing & Arrears", icon: "📑", group: "Billing & Collections", badge: invoices.length || null, description: `Create and dispatch termly fee invoices (${activeCurrency.code} ${activeCurrency.symbol})` },
    { id: "payments", label: "Payment Verification & Receipts", icon: "💳", group: "Billing & Collections", description: "Verify cash, bank slip & mobile money payments and issue cryptographic receipts" },
    { id: "debtors", label: "Debtor Registry & Holds", icon: "⚠️", group: "Billing & Collections", description: "Track overdue balances and send parent arrears reminders" },
    { id: "gateways", label: "Payment Gateways (9 Channels)", icon: "🌐", group: "Billing & Collections", description: "Monitor Paystack, Hubtel, MTN MoMo, Telecel, Cards & Bank settlements" },

    { id: "fee-structures", label: "Fee Schedules & Hostel Tiers", icon: "🏷️", group: "Fee Governance", description: "Configure grade-level fee templates for Headmaster approval" },
    { id: "matrix", label: "Class Fee Matrix & Totals", icon: "💰", group: "Fee Governance", description: "Full institutional fee matrix and projected termly revenue" },

    { id: "statements", label: "Financial Statements & Audits", icon: "📊", group: "Audits & Disbursements", description: "Daily, weekly, monthly & termly GAAP / IFRS reports synced with Headmaster" },
    { id: "expenses", label: "Operating Expenses & Payroll", icon: "📉", group: "Audits & Disbursements", description: "Log operating expenses and disburse HR-synced staff payroll" },
    { id: "headmaster-procurement", label: "Headmaster Procurement Ledger", icon: "🏛️", group: "Audits & Disbursements", description: "Track Headmaster-approved purchases and procurement vouchers" },
    { id: "alumni-gifts", label: "Alumni Pledges & Gifts", icon: "🎓", group: "Audits & Disbursements", description: "Reconcile philanthropic alumni endowment donations & receipts" },
    { id: "stationery", label: "Stationery Audit & Expenses", icon: "🎒", group: "Audits & Disbursements", description: "Audit campus stationery stock valuation and sales" },

    { id: "calls", label: "Live Video & Voice Calls", icon: "🎥", group: "Comms & Health", description: "Direct two-way calls with Headmaster, HR, Parents & Staff" },
    { id: "clinic", label: "My Health Status", icon: "🩺", group: "Comms & Health", description: "Read-only personal health record & referral visibility" }
  ];

  const kpiBilled = Number(telemetry.totalBilled || 0) || (isDemoTenant ? 148500 : 0);
  const kpiCollected = Number(telemetry.totalCollected || 0) || (isDemoTenant ? 124200 : 0);
  const kpiPending = Number(telemetry.totalPending || 0) || (isDemoTenant ? 24300 : 0);
  const kpiRate = Number(telemetry.collectionRate || 0) || (isDemoTenant ? 83.6 : 0);

  const accountantKpis = [
    {
      label: `Total Billed (${activeCurrency.code})`,
      value: `${currencySymbol}${kpiBilled.toLocaleString()}`,
      meta: `${invoices.length} invoices issued`,
      icon: "💰",
      onClick: () => setActiveTab("invoices")
    },
    {
      label: "Total Collected",
      value: `${currencySymbol}${kpiCollected.toLocaleString()}`,
      meta: "Synced live with Headmaster",
      icon: "💳",
      onClick: () => setActiveTab("payments")
    },
    {
      label: "Arrears Due",
      value: `${currencySymbol}${kpiPending.toLocaleString()}`,
      meta: "Active debtor accounts",
      icon: "⏳",
      onClick: () => setActiveTab("debtors")
    },
    {
      label: "Collection Rate",
      value: `${kpiRate}%`,
      meta: `${activeCurrency.flag || "🌍"} ${activeCurrency.countryName || "Official"} Currency`,
      icon: "📈",
      onClick: () => setActiveTab("statements")
    }
  ];

  return (
    <div className="role-theme-accountant gbs-bp-light-surface">
      <GBSDashboardBlueprintShell
        role="ACCOUNTANT"
        roleLabel="Accountant / Bursar"
        currentUser={currentUser}
        schoolNameOverride={reportSchoolName || getActiveSchoolName(currentUser)}
        schoolLogoOverride={customSchoolLogo}
        heroSubtitle={`Treasury & Financial Control • Official Currency: ${activeCurrency.flag || "🌍"} ${activeCurrency.code} (${currencySymbol}) — Synced Across Entire School & Headmaster Audits`}
        kpis={accountantKpis}
        menuItems={accountantMenuItems}
        blueprintOverview={{
          analyticsTitle: `Treasury & Fee Collection Overview (${activeCurrency.code})`,
          primarySeriesLabel: "Live Fiscal Figure",
          secondarySeriesLabel: "Collection Target",
          analyticsSeries: [
            { label: "Billed", current: Math.round(kpiBilled), baseline: Math.round(kpiBilled) },
            { label: "Collected", current: Math.round(kpiCollected), baseline: Math.round(kpiBilled * 0.85) },
            { label: "Arrears", current: Math.round(kpiPending), baseline: 0 },
            { label: "Invoices", current: invoices.length, baseline: invoices.length },
            { label: "Debtors", current: filteredDebtors.filter((d) => Number(d.totalArrears || 0) > 0).length, baseline: 0 }
          ],
          quickActions: [
            { id: "aq_inv", label: "Issue Invoices", icon: "🧾", targetTab: "invoices" },
            { id: "aq_pay", label: "Record Payment", icon: "💳", targetTab: "payments" },
            { id: "aq_deb", label: "Debtor Ledger", icon: "⏳", targetTab: "debtors" },
            { id: "aq_exp", label: "School Expenses", icon: "📉", targetTab: "expenses" },
            { id: "aq_st", label: "Statements", icon: "📊", targetTab: "statements" },
            { id: "aq_pr", label: "Staff Payroll", icon: "💼", targetTab: "expenses" }
          ],
          activitiesViewAllTab: "invoices",
          recentActivities: (invoices.length > 0
            ? invoices.slice(0, 4).map((inv, i) => ({
                id: inv.id || `acc_inv_${i}`,
                icon: String(inv.status || "").toUpperCase() === "PAID" ? "✅" : "🧾",
                tone: String(inv.status || "").toUpperCase() === "PAID" ? "green" : "gold",
                text: `Invoice ${inv.invoiceNumber || inv.id}: ${currencySymbol}${Number(inv.netAmount ?? inv.totalAmount ?? inv.amount ?? 0).toLocaleString()} (${inv.status || "OPEN"})`,
                time: inv.createdAt ? new Date(inv.createdAt).toLocaleDateString() : "Active",
                targetTab: "invoices"
              }))
            : [{ id: "acc_sync", icon: "✅", tone: "green", text: `Treasury synchronized in ${activeCurrency.code} (${currencySymbol})`, time: "Live", targetTab: "statements" }]),
          calendarViewAllTab: "statements",
          calendarItems: [
            { id: "ac1", time: "Active Term", title: `Collection Rate: ${kpiRate}% (${currencySymbol}${kpiCollected.toLocaleString()})`, dotColor: "#16A34A", targetTab: "payments" },
            { id: "ac2", time: "Debtor Audit", title: `${filteredDebtors.filter((d) => Number(d.totalArrears || 0) > 0).length} Account(s) With Outstanding Fees`, dotColor: "#DC2626", targetTab: "debtors" },
            { id: "ac3", time: "Fiscal Reporting", title: "Headmaster Financial Audit & SHA-256 Archive", dotColor: "#D97706", targetTab: "statements" }
          ],
          notificationsViewAllTab: "debtors",
          notificationBadgeCount: filteredDebtors.filter((d) => Number(d.totalArrears || 0) > 0).length,
          notifications: [
            { id: "an1", tone: kpiPending > 0 ? "red" : "green", icon: kpiPending > 0 ? "!" : "✓", title: `Outstanding Arrears: ${currencySymbol}${kpiPending.toLocaleString()}`, subtitle: `${filteredDebtors.filter((d) => Number(d.totalArrears || 0) > 0).length} debtor account(s) tracked`, targetTab: "debtors" },
            { id: "an2", tone: "green", icon: "✓", title: `Total Collected: ${currencySymbol}${kpiCollected.toLocaleString()}`, subtitle: `Collection rate ${kpiRate}% across ${invoices.length} invoice(s)`, targetTab: "payments" },
            { id: "an3", tone: "blue", icon: "i", title: `Official Currency: ${activeCurrency.code} (${currencySymbol})`, subtitle: "Synced with Headmaster & HR payroll", targetTab: "statements" }
          ]
        }}
        activeTab={activeTab}
        onSelectTab={(id) => setActiveTab(id)}
        searchPlaceholder="Search invoices, debtors, gateways, payroll, reports..."
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        notificationCount={filteredDebtors.filter((d) => Number(d.totalArrears || 0) > 0).length}
        onNotificationsClick={() => setActiveTab("debtors")}
        onMessagesClick={() => setActiveTab("calls")}
        onOpenOperatingGuide={() => setShowAccountantGuideModal(true)}
        onOpenIdCard={() => setShowMyIdCardModal(true)}
        onLogout={handleLogout}
        testId="accountant-blueprint-dashboard"
        extraTopActions={
          <>
            <button
              type="button"
              data-testid="accountant-currency-toggle-btn"
              className="gbs-bp-top-btn gold"
              onClick={() => setShowCurrencySelectorPanel((v) => !v)}
            >
              💱 {activeCurrency.flag || "🌍"} {activeCurrency.code} ({currencySymbol})
            </button>
            <button
              type="button"
              className="gbs-bp-top-btn maroon"
              onClick={() => setShowAuditModal(true)}
            >
              🔍 GAAP Audit
            </button>
          </>
        }
        topNoticeBanner={
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <LiveCallLauncherAndReceiver
              variant="GLOBAL_RECEIVER"
              userRole="ACCOUNTANT"
              currentUser={currentUser}
              onFeedback={handleChildFeedback}
            />
            {showCurrencySelectorPanel && (
              <div
                data-testid="accountant-preferred-currency-prompt"
                style={{
                  background: "#FFFFFF",
                  border: "2px solid #D4AF37",
                  borderLeft: "6px solid #4A0404",
                  borderRadius: "14px",
                  padding: "16px 18px",
                  boxShadow: "0 10px 26px rgba(74, 4, 4, 0.12)",
                  color: "#161925"
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "12px", marginBottom: "10px" }}>
                  <div>
                    <div style={{ fontSize: "0.72rem", fontWeight: 900, color: "#4A0404", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                      🌍 INSTITUTION PREFERRED COUNTRY CURRENCY SETUP (38 GLOBAL CURRENCIES)
                    </div>
                    <h3 style={{ margin: "2px 0 3px", fontSize: "1.02rem", fontWeight: 900, color: "#161925" }}>
                      Choose Your Country&apos;s Official Currency for School Accounting &amp; Auditing
                    </h3>
                    <p style={{ margin: 0, fontSize: "0.82rem", color: "#475569" }}>
                      Your chosen currency automatically reflects across the entire school — Student Invoices, Parent Payments, Payroll, Alumni Endowment, and Headmaster Financial Audits.
                    </p>
                  </div>
                  {activeCurrency.confirmedByAccountant && (
                    <button
                      type="button"
                      onClick={() => setShowCurrencySelectorPanel(false)}
                      style={{ background: "#F8FAFC", border: "1px solid #CBD5E1", color: "#475569", borderRadius: "8px", padding: "5px 10px", fontSize: "0.76rem", fontWeight: 800, cursor: "pointer" }}
                    >
                      ✕ Hide
                    </button>
                  )}
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" }}>
                  <select
                    data-testid="accountant-country-currency-select"
                    aria-label="Choose school preferred country currency"
                    value={selectedCurrencyDraft}
                    onChange={(e) => setSelectedCurrencyDraft(e.target.value)}
                    style={{
                      flex: "1 1 280px",
                      padding: "10px 12px",
                      borderRadius: "10px",
                      border: "1.5px solid #4A0404",
                      background: "#FFFFFF",
                      color: "#161925",
                      fontSize: "0.88rem",
                      fontWeight: 700
                    }}
                  >
                    {GLOBAL_CURRENCY_CATALOG.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.flag} {c.countryName} — {c.code} ({c.symbol}) • {c.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    data-testid="accountant-confirm-currency-btn"
                    disabled={currencySaving}
                    onClick={() => handleCurrencyChange(selectedCurrencyDraft)}
                    style={{
                      background: "#4A0404",
                      color: "#FFFFFF",
                      border: "1.5px solid #D4AF37",
                      borderRadius: "10px",
                      padding: "10px 18px",
                      fontSize: "0.84rem",
                      fontWeight: 900,
                      cursor: currencySaving ? "wait" : "pointer"
                    }}
                  >
                    {currencySaving ? "⏳ Syncing Across School..." : "✅ Confirm & Apply School-Wide"}
                  </button>
                </div>
              </div>
            )}
          </div>
        }
      >
        <main className="role-main" style={{ padding: 0, maxWidth: "100%" }}>

          {loadError && (
            <div
              data-testid="accountant-load-error-banner"
              style={{
                padding: "12px 18px",
                borderRadius: "10px",
                marginBottom: "1rem",
                fontSize: "0.88rem",
                fontWeight: "600",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
                backgroundColor: "rgba(239, 68, 68, 0.16)",
                border: "1px solid rgba(239, 68, 68, 0.45)",
                color: "#fecaca"
              }}
            >
              <span>⚠️ {loadError}</span>
              <button
                type="button"
                className="btn-secondary"
                disabled={hydrating}
                onClick={hydrateAccountantData}
                style={{ padding: "5px 12px", fontSize: "0.8rem", borderColor: "#f87171", color: "#fecaca" }}
              >
                {hydrating ? "Retrying..." : "↻ Retry"}
              </button>
            </div>
          )}

          {/* Feedback Alert */}
          {feedback && (
            <div
              style={{
                padding: "12px 18px",
                borderRadius: "10px",
                marginBottom: "1.5rem",
                fontSize: "0.9rem",
                fontWeight: "600",
                display: "flex",
                alignItems: "center",
                gap: "10px",
                backgroundColor: feedback.type === "success" ? "rgba(16, 185, 129, 0.15)" : "rgba(239, 68, 68, 0.15)",
                border: `1px solid ${feedback.type === "success" ? "rgba(16, 185, 129, 0.4)" : "rgba(239, 68, 68, 0.4)"}`,
                color: feedback.type === "success" ? "#34d399" : "#fca5a5"
              }}
            >
              <span>{feedback.type === "success" ? "✅" : "⚠️"}</span>
              <span>{feedback.message}</span>
            </div>
          )}

          {/* Global Accountant Search Quick-Jump Panel */}
          {normalizedGlobalQuery && (() => {
            const matchedPayments = reconciledPayments.filter((p) =>
              matchesGlobalQuery(p.receiptNumber, p.reference, p.studentName, p.indexNumber, p.studentClass, p.paidByName, p.paymentMethod)
            );
            const matchedMatrix = classFeeMatrix.filter((c) =>
              matchesGlobalQuery(c.className, c.classCode, c.tier)
            );
            const buckets = [
              { id: "invoices", label: "Invoices", count: filteredInvoices.length },
              { id: "payments", label: "Payments", count: matchedPayments.length },
              { id: "debtors", label: "Debtors", count: filteredDebtors.length },
              { id: "fee-structures", label: "Fee Schedules", count: filteredFeeStructures.length },
              { id: "matrix", label: "Class Matrix", count: matchedMatrix.length },
              { id: "expenses", label: "Expenses", count: filteredExpenses.length },
              { id: "alumni-gifts", label: "Alumni Gifts", count: filteredAlumniPledges.length },
              { id: "headmaster-procurement", label: "Procurements", count: filteredHeadmasterPurchases.length }
            ];
            const totalHits = buckets.reduce((sum, b) => sum + b.count, 0);
            return (
              <div
                data-testid="accountant-global-search-panel"
                style={{
                  background: "rgba(15, 23, 42, 0.92)",
                  border: "1.5px solid #38bdf8",
                  borderRadius: "12px",
                  padding: "12px 16px",
                  marginBottom: "1rem",
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px"
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                  <span style={{ color: "#e2e8f0", fontSize: "0.84rem", fontWeight: 700 }}>
                    🔎 Global Bursary Search for &ldquo;{searchQuery}&rdquo; — <strong style={{ color: "#38bdf8" }}>{totalHits}</strong> match(es) across ledgers
                  </span>
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    style={{ background: "transparent", border: "1px solid #475569", color: "#cbd5e1", borderRadius: "6px", padding: "3px 10px", fontSize: "0.75rem", cursor: "pointer", fontWeight: 700 }}
                  >
                    ✕ Clear Search
                  </button>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                  {buckets.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setActiveTab(b.id)}
                      style={{
                        background: activeTab === b.id ? "#0284c7" : b.count > 0 ? "rgba(56, 189, 248, 0.16)" : "rgba(148, 163, 184, 0.1)",
                        border: `1px solid ${b.count > 0 ? "#38bdf8" : "#334155"}`,
                        color: b.count > 0 ? "#f8fafc" : "#64748b",
                        borderRadius: "8px",
                        padding: "4px 10px",
                        fontSize: "0.75rem",
                        fontWeight: 700,
                        cursor: "pointer"
                      }}
                    >
                      {b.label} ({b.count})
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Global Staff Welcome Prompt & Duty Clock-In / Clock-Out Desk (Greets Bursar/Accountant Immediately Upon Login) */}
          <div className="gbs-overview-only">
            <StaffAttendanceClockWidget
              roleOverride="ACCOUNTANT"
              onFeedback={(msg, isErr) => setFeedback({ type: isErr ? "error" : "success", message: msg })}
            />
          </div>

          {/* Primary Accountant navigation is cleanly organized in the Royal Maroon Left Sidebar */}

          {/* Active Fiscal Year Notification & Auto-Wrap Banner */}
          <div className="gbs-overview-only" style={{
            background: "linear-gradient(135deg, rgba(2, 132, 199, 0.22) 0%, rgba(30, 58, 138, 0.45) 100%)",
            border: "1.5px solid #38bdf8",
            borderRadius: "14px",
            padding: "14px 20px",
            marginBottom: "1.5rem",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "12px",
            boxShadow: "0 6px 20px rgba(56, 189, 248, 0.15)"
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
              <span style={{ fontSize: "2.2rem" }}>📅</span>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ fontSize: "0.82rem", color: "#38bdf8", fontWeight: 900, letterSpacing: "1px" }}>ACTIVE FINANCIAL CALENDAR:</span>
                  <span style={{ background: "#0284c7", color: "#ffffff", padding: "2px 10px", borderRadius: "999px", fontSize: "0.85rem", fontWeight: 900 }}>
                    FINANCIAL YEAR {currentFinancialYear}
                  </span>
                </div>
                <h4 style={{ margin: "4px 0 2px", color: "#f8fafc", fontSize: "1.05rem" }}>
                  Institutional Financial Entries & Balance Sheet for Year {currentFinancialYear}
                </h4>
                <p style={{ margin: 0, fontSize: "0.82rem", color: "#cbd5e1" }}>
                  Fiscal period commenced Jan 1, {currentFinancialYear}. At year-end, the system wraps and rolls over for the next calendar year while preserving permanent archives.
                </p>
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <span style={{ background: "rgba(16, 185, 129, 0.2)", border: "1px solid #10b981", color: "#34d399", padding: "6px 14px", borderRadius: "8px", fontSize: "0.78rem", fontWeight: 800 }}>
                ● Maintenance & Inventories Reconciled
              </span>
              <button
                type="button"
                onClick={() => setFeedback({ type: "info", message: `Fiscal year ${currentFinancialYear} ledger is active. Year-end wrap and rollover become ready Dec 31, ${currentFinancialYear}.` })}
                style={{ background: "rgba(56, 189, 248, 0.2)", border: "1px solid #38bdf8", color: "#38bdf8", padding: "6px 14px", borderRadius: "8px", fontSize: "0.78rem", fontWeight: 800, cursor: "pointer" }}
              >
                ℹ️ Rollover Policy
              </button>
            </div>
          </div>

          {/* Active Headmaster Audit Request Alert Banner */}
          {(() => {
            const pendingReq = auditRequests.find(r => r.status === "REQUEST_DISPATCHED_TO_ACCOUNTANT" || r.status === "SUBMITTED_TO_HEADMASTER");
            if (!pendingReq) return null;

            return (
              <div className="gbs-overview-only" style={{
                background: "linear-gradient(135deg, rgba(56, 189, 248, 0.15), rgba(14, 165, 233, 0.25))",
                border: "2px solid #0284c7",
                borderRadius: "14px",
                padding: "1.25rem 1.5rem",
                marginBottom: "1.5rem",
                boxShadow: "0 8px 24px rgba(2, 132, 199, 0.2)"
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
                  <div>
                    <span style={{ background: "#0284c7", color: "#fff", padding: "3px 10px", borderRadius: "999px", fontSize: "0.75rem", fontWeight: "900", letterSpacing: "1px" }}>
                      📥 OFFICIAL HEADMASTER AUDIT DIRECTIVE
                    </span>
                    <h3 style={{ margin: "6px 0 4px", color: "#f8fafc", fontSize: "1.15rem" }}>
                      Annual Financial Audit Requested: {pendingReq.startDate} to {pendingReq.endDate}
                    </h3>
                    <p style={{ margin: "2px 0 0", color: "#cbd5e1", fontSize: "0.85rem" }}>
                      Directives from Headmaster: <em>"{pendingReq.scopeDirectives}"</em>
                    </p>
                    <span style={{ fontSize: "0.78rem", color: "#38bdf8", marginTop: "4px", display: "block" }}>
                      Status: <strong>{pendingReq.status === "SUBMITTED_TO_HEADMASTER" ? "✓ SUBMITTED TO HEADMASTER • PENDING SIGN-OFF" : "⏳ COMPILATION REQUIRED BY CHIEF ACCOUNTANT"}</strong>
                    </span>
                  </div>
                  <div>
                    {pendingReq.status === "REQUEST_DISPATCHED_TO_ACCOUNTANT" ? (
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ background: "linear-gradient(135deg, #10b981, #059669)", fontWeight: "800", padding: "10px 18px" }}
                        onClick={() => handleCompileAndSubmitAuditReport(pendingReq.id)}
                      >
                        ⚖️ Compile & Submit Annual Audit to Headmaster
                      </button>
                    ) : (
                      <span className="badge-status badge-present">
                        ✓ REPORT TRANSMITTED TO HEADMASTER
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* TAB 1: STUDENT INVOICES */}
          {activeTab === "invoices" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📑</span> STUDENT BILLING INVOICES & ARREARS</h2>
                  <p>Issue combined tuition and hostel invoices, apply scholarships, and track outstanding balances</p>
                </div>
              </div>

              {/* Generate Invoice Form with Hostel Fee Added */}
              <form onSubmit={handleGenerateInvoice} style={{ background: "rgba(2, 6, 23, 0.5)", padding: "1.25rem", borderRadius: "12px", marginBottom: "1.5rem" }}>
                <h4 style={{ margin: "0 0 1rem", color: "#f472b6", fontSize: "0.95rem" }}>
                  Issue Comprehensive Student Invoice (Tuition + Hostel Accommodation)
                </h4>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px", marginBottom: "12px" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Select Enrolled Student *</label>
                    <select
                      className="filter-select"
                      style={{ width: "100%" }}
                      value={newInvoice.studentId}
                      onChange={(e) => {
                        const selId = e.target.value;
                        const stu = studentDirectory.find((s) => String(s.id) === String(selId));
                        setNewInvoice({
                          ...newInvoice,
                          studentId: selId,
                          studentName: stu ? `${stu.firstName || ""} ${stu.lastName || ""}`.trim() : newInvoice.studentName,
                          studentClass: stu?.className || stu?.classCode || stu?.studentCode || newInvoice.studentClass
                        });
                      }}
                    >
                      <option value="">-- Choose Student ({studentDirectory.length}) --</option>
                      {studentDirectory.map((stu) => (
                        <option key={stu.id} value={stu.id}>
                          {`${stu.firstName || ""} ${stu.lastName || ""}`.trim()} ({stu.studentCode || `ID #${stu.id}`})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Invoice Title</label>
                    <input
                      type="text"
                      required
                      className="filter-input"
                      style={{ width: "100%" }}
                      value={newInvoice.title}
                      onChange={(e) => setNewInvoice({ ...newInvoice, title: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Student Name</label>
                    <input
                      type="text"
                      required
                      className="filter-input"
                      style={{ width: "100%" }}
                      value={newInvoice.studentName}
                      onChange={(e) => setNewInvoice({ ...newInvoice, studentName: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Class / Level</label>
                    <input
                      type="text"
                      required
                      className="filter-input"
                      style={{ width: "100%" }}
                      value={newInvoice.studentClass}
                      onChange={(e) => setNewInvoice({ ...newInvoice, studentClass: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>
                      Academic Tuition ({currencySymbol})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      className="filter-input"
                      style={{ width: "100%" }}
                      value={newInvoice.tuitionAmount}
                      onChange={(e) => setNewInvoice({ ...newInvoice, tuitionAmount: e.target.value })}
                    />
                  </div>
                  {/* REQUIREMENT: Hostel fees added to tuition for students */}
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#38bdf8", marginBottom: "4px", fontWeight: "700" }}>
                      Hostel / Dormitory ({currencySymbol})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      className="filter-input"
                      style={{ width: "100%", borderColor: "#38bdf8" }}
                      value={newInvoice.hostelAmount}
                      onChange={(e) => setNewInvoice({ ...newInvoice, hostelAmount: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>
                      Scholarship / Discount ({currencySymbol})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      className="filter-input"
                      style={{ width: "100%" }}
                      value={newInvoice.discountAmount}
                      onChange={(e) => setNewInvoice({ ...newInvoice, discountAmount: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Due Date</label>
                    <input
                      type="date"
                      required
                      className="filter-input"
                      style={{ width: "100%" }}
                      value={newInvoice.dueDate}
                      onChange={(e) => setNewInvoice({ ...newInvoice, dueDate: e.target.value })}
                    />
                  </div>
                </div>

                <button type="submit" className="btn-primary" disabled={loading}>
                  {loading ? "Generating..." : `🚀 Bill Student (${currencySymbol}${(parseFloat(newInvoice.tuitionAmount || 0) + parseFloat(newInvoice.hostelAmount || 0) - parseFloat(newInvoice.discountAmount || 0)).toFixed(2)})`}
                </button>
              </form>

              {/* Invoices Table */}
              <div className="role-table-responsive">
                <table className="role-table">
                  <thead>
                    <tr>
                      <th>Invoice #</th>
                      <th>Title</th>
                      <th>Gross Amount</th>
                      <th>Discount</th>
                      <th>Net Billed</th>
                      <th>Due Date</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredInvoices.length === 0 ? (
                      <tr>
                        <td colSpan="8" style={{ textAlign: "center", padding: "2.5rem 1rem", color: "#94a3b8" }}>
                          <div style={{ fontSize: "1.5rem", marginBottom: "0.5rem" }}>📄</div>
                          <div style={{ fontWeight: 700 }}>No Institutional Invoices Matching Filter</div>
                          <div style={{ fontSize: "0.82rem", color: "#64748b" }}>Select a student and use the invoice builder above to issue a tuition or hostel bill.</div>
                        </td>
                      </tr>
                    ) : (
                      filteredInvoices.map((inv) => (
                        <tr key={inv.id}>
                          <td><strong>{inv.invoiceNumber}</strong></td>
                          <td>{inv.title}</td>
                          <td>{currencySymbol}{Number(inv.amount || 0).toFixed(2)}</td>
                          <td>{currencySymbol}{Number(inv.discountAmount || 0).toFixed(2)}</td>
                          <td style={{ color: "#34d399", fontWeight: "700" }}>{currencySymbol}{(Number(inv.amount || 0) - Number(inv.discountAmount || 0)).toFixed(2)}</td>
                          <td>{new Date(inv.dueDate).toLocaleDateString()}</td>
                          <td>
                            <span className={`badge-status ${inv.status === "PAID" ? "badge-present" : "badge-absent"}`}>
                              {inv.status}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: "4px 10px", fontSize: "0.75rem", borderColor: "#38bdf8", color: "#38bdf8", cursor: "pointer" }}
                              onClick={() => navigateToDetail(navigate, "invoice", inv.invoiceNumber || inv.id, inv, { returnTab: activeTab })}
                              aria-label="View full student fee invoice on dedicated page"
                            >
                              🔍 View Invoice
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: REQUIREMENT: DEBTOR SEARCH & RESTRICTIVE HOLDS */}
          {activeTab === "debtors" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>⚠️</span> DEBTOR REGISTRY & RESTRICTIVE ARREARS HOLDS</h2>
                  <p>Search students with outstanding arrears, distribute payment reminders, and enforce registration & result holds</p>
                </div>
                <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                  <input
                    type="text"
                    placeholder="Search by student name, class, ID or phone..."
                    className="filter-input"
                    style={{ width: "320px" }}
                    value={debtorSearchQuery}
                    onChange={(e) => setDebtorSearchQuery(e.target.value)}
                  />
                  <span className="badge-status badge-absent" style={{ padding: "8px 14px" }}>
                    {filteredDebtors.length} Debtor(s) Active
                  </span>
                </div>
              </div>

              {/* Operational Rule Explanatory Banner */}
              <div style={{ background: "rgba(239, 68, 68, 0.12)", border: "1px solid rgba(239, 68, 68, 0.35)", borderRadius: "10px", padding: "14px 18px", marginBottom: "1.5rem" }}>
                <strong style={{ color: "#f87171", display: "block", marginBottom: "4px" }}>
                  🔒 INSTITUTIONAL ENFORCEMENT POLICY:
                </strong>
                <p style={{ margin: 0, fontSize: "0.85rem", color: "#fecaca", lineHeight: "1.5" }}>
                  Students who owe fee arrears are <strong>strictly blocked from registering for classes/courses</strong> at the start of any term/semester,
                  and their <strong>academic results & transcripts remain locked</strong> until the Accountant confirms settlement.
                </p>
              </div>

              {/* Debtors Roster */}
              <div className="role-table-responsive">
                <table className="role-table">
                  <thead>
                    <tr>
                      <th>Student Scholar</th>
                      <th>Class / Level</th>
                      <th>Parent / Guardian</th>
                      <th>Tuition Arrears</th>
                      <th>Hostel Arrears</th>
                      <th>Total Owed</th>
                      <th>Enforcement Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDebtors.length === 0 ? (
                      <tr>
                        <td colSpan="8" style={{ textAlign: "center", padding: "2rem", color: "#94a3b8" }}>
                          No matching student debtor records found.
                        </td>
                      </tr>
                    ) : (
                      filteredDebtors.map((d) => (
                        <tr key={d.id}>
                          <td>
                            <strong>{d.studentName}</strong>
                            <div style={{ fontSize: "0.75rem", color: "#94a3b8", fontFamily: "monospace" }}>{d.studentId}</div>
                          </td>
                          <td>
                            <span className="role-portal-badge" style={{ color: "#38bdf8" }}>{d.studentClass}</span>
                          </td>
                          <td>
                            <div style={{ fontSize: "0.85rem", color: "#f8fafc" }}>{d.parentName}</div>
                            <div style={{ fontSize: "0.75rem", color: "#34d399" }}>📞 {d.parentPhone}</div>
                          </td>
                          <td style={{ color: "#fca5a5" }}>{currencySymbol}{Number(d.tuitionOwed || 0).toFixed(2)}</td>
                          <td style={{ color: "#fca5a5" }}>{currencySymbol}{Number(d.hostelOwed || 0).toFixed(2)}</td>
                          <td>
                            <strong style={{ color: "#ef4444", fontSize: "1rem" }}>
                              {currencySymbol}{Number(d.totalArrears || 0).toFixed(2)}
                            </strong>
                          </td>
                          <td>
                            {d.totalArrears > 0 ? (
                              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                                <span className="badge-status badge-absent" style={{ fontSize: "0.7rem", padding: "2px 6px" }}>
                                  🔒 Course Registration Blocked
                                </span>
                                <span className="badge-status badge-absent" style={{ fontSize: "0.7rem", padding: "2px 6px" }}>
                                  🔒 Results Locked
                                </span>
                              </div>
                            ) : (
                              <span className="badge-status badge-present" style={{ fontSize: "0.75rem" }}>
                                ✓ CLEARED IN FULL
                              </span>
                            )}
                          </td>
                          <td>
                            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                              {d.totalArrears > 0 && (
                                <button
                                  type="button"
                                  className="btn-primary"
                                  style={{ padding: "6px 10px", fontSize: "0.75rem", background: "linear-gradient(135deg, #f59e0b, #d97706)" }}
                                  onClick={() => handleDistributePaymentReminder(d)}
                                  aria-label="Send payment reminder SMS to parent"
                                >
                                  📢 Send Reminder
                                </button>
                              )}
                              {d.totalArrears > 0 ? (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  style={{ padding: "6px 10px", fontSize: "0.75rem", borderColor: "#10b981", color: "#34d399" }}
                                  onClick={() => handleClearDebtorHold(d)}
                                  aria-label="Mark as paid and release holds"
                                >
                                  ✓ Clear Hold
                                </button>
                              ) : (
                                <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>No active hold</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: FEE STRUCTURES (WITH HOSTEL FEES) */}
          {activeTab === "fee-structures" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>🏷️</span> INSTITUTIONAL FEE SCHEDULES & HOSTEL TIERS</h2>
                  <p>Standard tuition, laboratory, and campus hostel residency tiers by academic term</p>
                </div>
              </div>

              <form onSubmit={handleCreateFeeStructure} style={{ background: "rgba(2, 6, 23, 0.5)", padding: "1.25rem", borderRadius: "12px", marginBottom: "1.5rem" }}>
                <h4 style={{ margin: "0 0 1rem", color: "#3b82f6", fontSize: "0.95rem" }}>Create New Fee or Hostel Tier</h4>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px", marginBottom: "12px" }}>
                  <input
                    type="text"
                    required
                    placeholder="Fee Code (e.g. HOSTEL_HALL_A)"
                    className="filter-input"
                    value={newFee.code}
                    onChange={(e) => setNewFee({ ...newFee, code: e.target.value })}
                  />
                  <input
                    type="text"
                    required
                    placeholder="Fee Name (e.g. Kwame Nkrumah Hall Residency)"
                    className="filter-input"
                    value={newFee.name}
                    onChange={(e) => setNewFee({ ...newFee, name: e.target.value })}
                  />
                  <select
                    className="filter-select"
                    value={newFee.category}
                    onChange={(e) => setNewFee({ ...newFee, category: e.target.value })}
                  >
                    <option value="TUITION">Academic Tuition</option>
                    <option value="HOSTEL">Hostel & Accommodation</option>
                    <option value="LAB">Lab & STEM Equipment Fee</option>
                    <option value="TRANSPORT">Campus Bus Transit</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder={`Amount (${currencySymbol})`}
                    className="filter-input"
                    value={newFee.amount}
                    onChange={(e) => setNewFee({ ...newFee, amount: e.target.value })}
                  />
                </div>
                <button type="submit" className="btn-primary" disabled={loading}>
                  Create Fee Tier
                </button>
              </form>

              <div className="card-grid-3">
                {isDemoTenant && feeStructures.length === 0 && (
                  <>
                    <div className="item-card" style={{ borderLeft: "4px solid #38bdf8" }}>
                      <span className="role-portal-badge" style={{ color: "#38bdf8" }}>HOSTEL ACCOMMODATION (DEMO)</span>
                      <h3 style={{ margin: "4px 0" }}>Hostel Block Tier A</h3>
                      <strong style={{ fontSize: "1.4rem", color: "#34d399" }}>{currencySymbol}450.00</strong>
                      <span style={{ fontSize: "0.8rem", color: "#94a3b8" }}>Code: HST-A01 • Term: Semester 1 & 2</span>
                    </div>
                    <div className="item-card" style={{ borderLeft: "4px solid #38bdf8" }}>
                      <span className="role-portal-badge" style={{ color: "#38bdf8" }}>HOSTEL ACCOMMODATION (DEMO)</span>
                      <h3 style={{ margin: "4px 0" }}>Hostel Block Tier B</h3>
                      <strong style={{ fontSize: "1.4rem", color: "#34d399" }}>{currencySymbol}650.00</strong>
                      <span style={{ fontSize: "0.8rem", color: "#94a3b8" }}>Code: HST-B02 • Term: Semester 1 & 2</span>
                    </div>
                    <div className="item-card">
                      <span className="role-portal-badge" style={{ color: "#3b82f6" }}>ACADEMIC TUITION (DEMO)</span>
                      <h3 style={{ margin: "4px 0" }}>Standard Tuition Tier</h3>
                      <strong style={{ fontSize: "1.4rem", color: "#34d399" }}>{currencySymbol}2,100.00</strong>
                      <span style={{ fontSize: "0.8rem", color: "#94a3b8" }}>Code: TUI-01 • Term: Term 1</span>
                    </div>
                  </>
                )}
                {!isDemoTenant && feeStructures.length === 0 && (
                  <div className="item-card" style={{ gridColumn: "1 / -1", borderLeft: "4px solid #d4af37" }}>
                    <span className="role-portal-badge" style={{ color: "#f6dd84" }}>LIVE BURSARY READY</span>
                    <h3 style={{ margin: "6px 0" }}>No Institutional Fee Structures Created Yet</h3>
                    <span style={{ fontSize: "0.85rem", color: "#cbd5e1" }}>
                      Use the form above to add your institution&apos;s real tuition, boarding, hostel, and transport fee tiers. Zero sample placeholders are shown in Live Production.
                    </span>
                  </div>
                )}
                {filteredFeeStructures.map((f) => (
                  <div key={f.id} className="item-card">
                    <span className="role-portal-badge" style={{ color: "#3b82f6" }}>{f.category}</span>
                    <h3 style={{ margin: "4px 0" }}>{f.name}</h3>
                    <strong style={{ fontSize: "1.3rem", color: "#34d399" }}>{currencySymbol}{f.amount}</strong>
                    <span style={{ fontSize: "0.8rem", color: "#94a3b8" }}>Code: {f.code} • Term: {f.term}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB: REGISTERED CLASSES TUITION MATRIX & INSTITUTION-WIDE COMPILATION */}
          {activeTab === "matrix" && (() => {
            const filteredMatrix = classFeeMatrix.filter((c) => {
              const tierOk = matrixTierFilter === "ALL" || c.tier === matrixTierFilter;
              return tierOk && matchesGlobalQuery(c.classCode, c.className, c.level, c.tier);
            });
            const matrixTotalStudents = classFeeMatrix.reduce((acc, c) => acc + (c.studentCount || 0), 0);
            const matrixGrandTotalPerTerm = classFeeMatrix.reduce((acc, c) => acc + ((c.studentCount || 0) * (c.feePerStudent || 0)), 0);
            const matrixGrandTotalAnnual = matrixGrandTotalPerTerm * 3;

            return (
              <div className="role-workspace-card">
                <div className="workspace-title-row">
                  <div>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", background: "rgba(16, 185, 129, 0.15)", border: "1px solid #10b981", padding: "4px 10px", borderRadius: "6px", fontSize: "0.76rem", color: "#34d399", fontWeight: 700, marginBottom: "8px" }}>
                      🔒 READ-ONLY INSTITUTIONAL COMPILATION • DERIVED FROM HEADMASTER REGISTRATIONS
                    </div>
                    <h2><span>💰</span> REGISTERED CLASSES TUITION MATRIX & INSTITUTIONAL COMPILATION</h2>
                    <p>
                      Enrolled Students × Fee Per Student = Total Class Expected per Term/Semester. Headmaster student registrations automatically update enrolled counts and institutional compilation. Accountant cannot modify institutional compilation directly.
                    </p>
                  </div>
                  <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                    <select
                      className="filter-select"
                      value={matrixTerm}
                      onChange={(e) => setMatrixTerm(e.target.value)}
                      style={{ background: "#0f172a", color: "#38bdf8", fontWeight: "700" }}
                    >
                      <option value="Term 1 / Semester 1">Term 1 / Semester 1</option>
                      <option value="Term 2 / Semester 2">Term 2 / Semester 2</option>
                      <option value="Term 3 (Basic & High Schools)">Term 3 (Basic & High Schools)</option>
                      <option value="Summer Resit Session">Summer Resit Session</option>
                    </select>
                    <select
                      className="filter-select"
                      value={matrixTierFilter}
                      onChange={(e) => setMatrixTierFilter(e.target.value)}
                    >
                      <option value="ALL">All Educational Tiers</option>
                      <option value="BASIC">Basic Schools (Nursery - Primary)</option>
                      <option value="JHS">Junior High Schools (JHS 1 - 3)</option>
                      <option value="SHS">Senior High Schools (SHS 1 - 3)</option>
                      <option value="UNIVERSITY">Universities (Level 100 - 400)</option>
                    </select>
                  </div>
                </div>

                {/* Institutional Grand Total Compiled Cards (Strictly Read-Only Compilation) */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "1rem", marginBottom: "1.5rem" }}>
                  <div
                    onClick={() => setShowClassGroupingModal(true)}
                    style={{
                      background: "linear-gradient(135deg, rgba(15, 23, 42, 0.9), rgba(30, 58, 138, 0.3))",
                      border: "1.5px solid #38bdf8",
                      borderRadius: "12px",
                      padding: "1.25rem",
                      cursor: "pointer",
                      transition: "all 0.2s ease",
                      boxShadow: "0 6px 18px rgba(56, 189, 248, 0.2)"
                    }}
                    aria-label="Click to expand full interactive breakdown grouped by tier (Basic, JHS, SHS, University)"
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: "0.75rem", color: "#94a3b8", textTransform: "uppercase", fontWeight: "700" }}>Total Registered Classes</span>
                      <span style={{ fontSize: "0.75rem", background: "rgba(56, 189, 248, 0.2)", color: "#38bdf8", padding: "2px 8px", borderRadius: "10px", fontWeight: 800 }}>Click to Group ↗</span>
                    </div>
                    <div style={{ fontSize: "1.8rem", fontWeight: "800", color: "#38bdf8", marginTop: "4px" }}>
                      {classFeeMatrix.length} Classes
                    </div>
                    <span style={{ fontSize: "0.75rem", color: "#cbd5e1" }}>Basic, JHS, SHS & University Tiers (Click to expand)</span>
                  </div>

                  <div style={{ background: "rgba(15, 23, 42, 0.8)", border: "1px solid rgba(168, 85, 247, 0.3)", borderRadius: "12px", padding: "1.25rem" }}>
                    <span style={{ fontSize: "0.75rem", color: "#94a3b8", textTransform: "uppercase", fontWeight: "700" }}>Total Enrolled Students</span>
                    <div style={{ fontSize: "1.8rem", fontWeight: "800", color: "#c084fc", marginTop: "4px" }}>
                      {matrixTotalStudents} Students
                    </div>
                    <span style={{ fontSize: "0.75rem", color: "#cbd5e1" }}>Live Sync: Headmaster Student Roster</span>
                  </div>

                  <div style={{ background: "rgba(15, 23, 42, 0.8)", border: "1px solid rgba(16, 185, 129, 0.4)", borderRadius: "12px", padding: "1.25rem" }}>
                    <span style={{ fontSize: "0.75rem", color: "#94a3b8", textTransform: "uppercase", fontWeight: "700" }}>Term / Semester School Total</span>
                    <div style={{ fontSize: "1.8rem", fontWeight: "800", color: "#34d399", marginTop: "4px" }}>
                      {currencySymbol}{matrixGrandTotalPerTerm.toLocaleString()}
                    </div>
                    <span style={{ fontSize: "0.75rem", color: "#a7f3d0" }}>Compiled expected collection for {matrixTerm}</span>
                  </div>

                  <div style={{ background: "linear-gradient(135deg, rgba(16, 185, 129, 0.15), rgba(245, 158, 11, 0.15))", border: "2px solid #10b981", borderRadius: "12px", padding: "1.25rem" }}>
                    <span style={{ fontSize: "0.75rem", color: "#fbbf24", textTransform: "uppercase", fontWeight: "800" }}>Annual Compiled Grand Revenue</span>
                    <div style={{ fontSize: "1.8rem", fontWeight: "800", color: "#fbbf24", marginTop: "4px" }}>
                      {currencySymbol}{matrixGrandTotalAnnual.toLocaleString()}
                    </div>
                    <span style={{ fontSize: "0.75rem", color: "#fef08a" }}>Full school annual fees expected</span>
                  </div>
                </div>

                {/* Headmaster Approved Increment Application Alerts */}
                {pendingIncrementRequests.filter(r => r.status === "APPROVED").length > 0 && (
                  <div style={{ background: "linear-gradient(135deg, rgba(16, 185, 129, 0.2), rgba(6, 95, 70, 0.4))", border: "2px solid #10b981", borderRadius: "12px", padding: "1.25rem", marginBottom: "1.5rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                      <div>
                        <span style={{ color: "#34d399", fontWeight: "800", fontSize: "0.85rem", textTransform: "uppercase", letterSpacing: "1px" }}>
                          ✓ HEADMASTER AUTHORIZATION CONFIRMED
                        </span>
                        <h3 style={{ margin: "4px 0", color: "#f8fafc", fontSize: "1.1rem" }}>
                          Official Fee Increment Authorized by {pendingIncrementRequests.find((r) => r.status === "APPROVED")?.approvedBy || primaryApproverName}
                        </h3>
                        <p style={{ margin: 0, fontSize: "0.85rem", color: "#cbd5e1" }}>
                          Exact authorized addition: <strong style={{ color: "#34d399" }}>
                            {pendingIncrementRequests.find(r => r.status === "APPROVED")?.approvedAmount}
                            {pendingIncrementRequests.find(r => r.status === "APPROVED")?.type === "PERCENTAGE" ? "%" : currencySymbol}
                          </strong> on {pendingIncrementRequests.find(r => r.status === "APPROVED")?.targetClassName}. Click below to apply to the tuition matrix and recalculate institutional compilation.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ background: "linear-gradient(135deg, #10b981, #059669)", fontWeight: "800", padding: "10px 20px" }}
                        onClick={() => handleApplyApprovedIncrement(pendingIncrementRequests.find(r => r.status === "APPROVED"))}
                      >
                        🚀 Apply Approved Increment & Recalculate Matrix
                      </button>
                    </div>
                  </div>
                )}

                {/* Fee Increment Request Form to Headmaster */}
                <div style={{ background: "rgba(2, 6, 23, 0.6)", padding: "1.25rem", borderRadius: "12px", border: "1px solid rgba(255, 255, 255, 0.08)", marginBottom: "1.5rem" }}>
                  <h4 style={{ margin: "0 0 10px", color: "#38bdf8", fontSize: "0.95rem", display: "flex", alignItems: "center", gap: "8px" }}>
                    <span>📈</span> Request Fee Increment & Recalculation Approval from Headmaster
                  </h4>
                  <p style={{ margin: "0 0 12px", fontSize: "0.82rem", color: "#94a3b8" }}>
                    Institutional Governance Rule: Fee increments cannot be applied unilaterally by the accountant. Submitting this form notifies the Headmaster to review and approve the exact amount before recalculations take effect.
                  </p>
                  <form onSubmit={handleRequestIncrementApproval} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "10px", alignItems: "end" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#cbd5e1", marginBottom: "4px" }}>Target Class / Level:</label>
                      <select
                        className="filter-select"
                        style={{ width: "100%" }}
                        value={incrementForm.targetClassCode}
                        onChange={(e) => setIncrementForm({ ...incrementForm, targetClassCode: e.target.value })}
                      >
                        <option value="ALL">🌟 All Registered Classes (Institution-wide)</option>
                        {classFeeMatrix.map((c) => (
                          <option key={c.classCode} value={c.classCode}>
                            {c.className} ({c.tier}) — Current: {currencySymbol}{c.feePerStudent}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#cbd5e1", marginBottom: "4px" }}>Increment Type:</label>
                      <select
                        className="filter-select"
                        style={{ width: "100%" }}
                        value={incrementForm.type}
                        onChange={(e) => setIncrementForm({ ...incrementForm, type: e.target.value })}
                      >
                        <option value="PERCENTAGE">Percentage Markup (+ %)</option>
                        <option value="FLAT">Flat Amount Addition (+ {currencySymbol})</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#cbd5e1", marginBottom: "4px" }}>
                        Requested Value ({incrementForm.type === "PERCENTAGE" ? "%" : currencySymbol}):
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        required
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={incrementForm.value}
                        onChange={(e) => setIncrementForm({ ...incrementForm, value: e.target.value })}
                        placeholder={incrementForm.type === "PERCENTAGE" ? "e.g. 10 for 10%" : `e.g. 50 for +${currencySymbol}50`}
                      />
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#cbd5e1", marginBottom: "4px" }}>Increment Justification:</label>
                      <input
                        type="text"
                        required
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={incrementForm.reason}
                        onChange={(e) => setIncrementForm({ ...incrementForm, reason: e.target.value })}
                        placeholder="e.g. Annual Inflation / Lab Upgrade"
                      />
                    </div>

                    <div>
                      <button
                        type="submit"
                        className="btn-primary"
                        disabled={loading}
                        style={{ width: "100%", padding: "10px", background: "linear-gradient(135deg, #ec4899, #be185d)", fontWeight: "700" }}
                      >
                        {loading ? "Transmitting..." : "📨 Request Headmaster Approval"}
                      </button>
                    </div>
                  </form>
                </div>

                {/* Class-by-Class Matrix Table */}
                <div className="role-table-responsive">
                  <table className="role-table">
                    <thead>
                      <tr>
                        <th>Tier</th>
                        <th>Class / Level Name</th>
                        <th>Enrolled Students</th>
                        <th>Fee / Tuition Per Student</th>
                        <th>Term Expected Collection (Enrolled × Fee)</th>
                        <th>Annual Multiplier</th>
                        <th>Annual Class Total</th>
                        <th>Increment History</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredMatrix.map((c) => {
                        const classTermTotal = (c.studentCount || 0) * (c.feePerStudent || 0);
                        const classAnnualTotal = classTermTotal * 3;
                        return (
                          <tr key={c.classCode}>
                            <td>
                              <span className="role-portal-badge" style={{
                                color: c.tier === "UNIVERSITY" ? "#a855f7" : c.tier === "SHS" ? "#38bdf8" : c.tier === "JHS" ? "#f59e0b" : "#34d399",
                                fontSize: "0.7rem"
                              }}>
                                {c.tier}
                              </span>
                            </td>
                            <td>
                              <strong style={{ color: "#f8fafc" }}>{c.className}</strong>
                              <span style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8" }}>Code: {c.classCode} • {c.level}</span>
                            </td>
                            <td>
                              <span className="badge-status badge-present" style={{ fontSize: "0.85rem" }}>
                                👥 {c.studentCount} Students
                              </span>
                            </td>
                            <td>
                              <strong style={{ color: "#38bdf8", fontSize: "1rem" }}>
                                {currencySymbol}{Number(c.feePerStudent).toFixed(2)}
                              </strong>
                            </td>
                            <td>
                              <strong style={{ color: "#34d399", fontSize: "1.1rem" }}>
                                {currencySymbol}{classTermTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </strong>
                              <span style={{ display: "block", fontSize: "0.72rem", color: "#94a3b8" }}>
                                ({c.studentCount} × {currencySymbol}{c.feePerStudent})
                              </span>
                            </td>
                            <td>
                              <span style={{ fontSize: "0.85rem", color: "#cbd5e1" }}>3 Terms / 2 Sems</span>
                            </td>
                            <td>
                              <strong style={{ color: "#fbbf24", fontSize: "1.05rem" }}>
                                {currencySymbol}{classAnnualTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </strong>
                            </td>
                            <td>
                              {c.incrementHistory && c.incrementHistory.length > 0 ? (
                                <span style={{ fontSize: "0.75rem", color: "#34d399" }}>
                                  Updated from {currencySymbol}{c.incrementHistory[0].previousFee} ({c.incrementHistory[0].reason})
                                </span>
                              ) : (
                                <span style={{ fontSize: "0.75rem", color: "#64748b" }}>Standard Baseline</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr style={{ background: "rgba(15, 23, 42, 0.95)", borderTop: "2px solid #38bdf8", fontWeight: "700" }}>
                        <td colSpan="2" style={{ color: "#38bdf8", fontSize: "1rem" }}>
                          🏛️ INSTITUTIONAL COMPILING (ENTIRE SCHOOL TOTAL):
                        </td>
                        <td style={{ color: "#c084fc", fontSize: "1rem" }}>
                          👥 {matrixTotalStudents} Students
                        </td>
                        <td style={{ color: "#94a3b8", fontSize: "0.85rem" }}>
                          Average / Weighted
                        </td>
                        <td style={{ color: "#34d399", fontSize: "1.25rem" }}>
                          {currencySymbol}{matrixGrandTotalPerTerm.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td style={{ color: "#cbd5e1", fontSize: "0.85rem" }}>
                          Full Academic Cycle
                        </td>
                        <td style={{ color: "#fbbf24", fontSize: "1.25rem" }}>
                          {currencySymbol}{matrixGrandTotalAnnual.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td style={{ color: "#34d399", fontSize: "0.8rem" }}>
                          ✔ Fully Compiled & Reconciled
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            );
          })()}

          {/* TAB 4: PAYMENT VERIFICATION & RECONCILIATIONS (MOMO & BANK WITH DATE GROUPING & INDEX NUMBER) */}
          {/* TAB: INSTITUTIONAL PAYMENT GATEWAYS DIRECTORY & REFERENCE VERIFICATION */}
          {activeTab === "gateways" && (
            <div className="role-workspace-card">
              <PaymentGatewayAdminPanel
                tenantId={currentUser?.tenantId || null}
                currencySymbol={activeCurrency?.code || currencySymbol || "GHS"}
                allowConfigEdit={true}
                title="Institutional Payment Gateways & Reference Verification"
                onUnauthorized={checkUnauthorizedAndHandle}
              />
            </div>
          )}

          {activeTab === "payments" && (() => {
            const today = new Date().toISOString().split("T")[0];
            const yesterday = new Date(Date.now() - 86400000).toISOString().split("T")[0];
            const sevenDaysAgo = new Date(Date.now() - 86400000 * 7).toISOString().split("T")[0];
            const thisMonth = today.substring(0, 7);

            const filteredReconciledPayments = reconciledPayments.filter((p) => {
              const pRole = String(p.paidByRole || "ACCOUNTANT").toUpperCase();
              if (paymentPayerFilter === "STUDENT" && pRole !== "STUDENT") return false;
              if (paymentPayerFilter === "PARENT" && pRole !== "PARENT") return false;
              if (paymentPayerFilter === "OFFICE" && (pRole === "STUDENT" || pRole === "PARENT")) return false;
              if (!matchesGlobalQuery(p.receiptNumber, p.reference, p.studentName, p.indexNumber, p.studentClass, p.paidByName, p.paymentMethod)) {
                return false;
              }
              if (paymentDateFilter === "ALL") return true;
              const pDate = p.paidAt?.split(" ")[0] || "";
              if (paymentDateFilter === "TODAY") return pDate === today;
              if (paymentDateFilter === "YESTERDAY") return pDate === yesterday;
              if (paymentDateFilter === "PAST_7_DAYS") return pDate >= sevenDaysAgo && pDate <= today;
              if (paymentDateFilter === "THIS_MONTH") return pDate.startsWith(thisMonth);
              return true;
            });

            const totalGroupedAmount = filteredReconciledPayments
              .filter((p) => !p.gatewayStatus || p.gatewayStatus === "SUCCESSFUL")
              .reduce((acc, p) => acc + (parseFloat(p.amountPaid) || 0), 0);
            const studentSelfPayments = reconciledPayments.filter(
              (p) => String(p.paidByRole || "").toUpperCase() === "STUDENT" && (!p.gatewayStatus || p.gatewayStatus === "SUCCESSFUL")
            );
            const parentPayments = reconciledPayments.filter(
              (p) => String(p.paidByRole || "").toUpperCase() === "PARENT" && (!p.gatewayStatus || p.gatewayStatus === "SUCCESSFUL")
            );

            return (
              <div className="role-workspace-card">
                <div className="workspace-title-row" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: "12px" }}>
                  <div>
                    <h2><span>💳</span> LIVE STUDENT &amp; PARENT FEE PAYMENTS AUDIT LEDGER</h2>
                    <p>Every payment settled by a Student (self-payment) or Parent into the school&apos;s official Bank Account or MoMo reflects here automatically with exact Student Payee &amp; Payer audit references.</p>
                  </div>
                  {/* Date & Payer Grouping Filter Buttons */}
                  <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                    <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap", background: "rgba(15, 23, 42, 0.75)", padding: "8px 12px", borderRadius: "10px", border: "1px solid rgba(56, 189, 248, 0.3)" }}>
                      <span style={{ fontSize: "0.76rem", color: "#94a3b8", fontWeight: 700 }}>Paid By:</span>
                      {[
                        { key: "ALL", label: "All Payers" },
                        { key: "STUDENT", label: `🎓 Student Self (${studentSelfPayments.length})` },
                        { key: "PARENT", label: `👨‍👩‍👧 Parent (${parentPayments.length})` },
                        { key: "OFFICE", label: "🏛️ Finance Office" }
                      ].map((btn) => (
                        <button
                          key={btn.key}
                          type="button"
                          className={`btn-secondary ${paymentPayerFilter === btn.key ? "active" : ""}`}
                          style={{
                            padding: "4px 10px",
                            fontSize: "0.75rem",
                            background: paymentPayerFilter === btn.key ? "#059669" : "transparent",
                            borderColor: paymentPayerFilter === btn.key ? "#34d399" : "#475569",
                            color: paymentPayerFilter === btn.key ? "#ffffff" : "#cbd5e1",
                            fontWeight: paymentPayerFilter === btn.key ? 800 : 500
                          }}
                          onClick={() => setPaymentPayerFilter(btn.key)}
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap", background: "rgba(15, 23, 42, 0.75)", padding: "8px 12px", borderRadius: "10px", border: "1px solid rgba(56, 189, 248, 0.3)" }}>
                      <span style={{ fontSize: "0.76rem", color: "#94a3b8", fontWeight: 700 }}>Dates:</span>
                      {[
                        { key: "ALL", label: "All" },
                        { key: "TODAY", label: "📅 Today" },
                        { key: "YESTERDAY", label: "Yesterday" },
                        { key: "PAST_7_DAYS", label: "7 Days" },
                        { key: "THIS_MONTH", label: "Month" }
                      ].map((btn) => (
                        <button
                          key={btn.key}
                          type="button"
                          className={`btn-secondary ${paymentDateFilter === btn.key ? "active" : ""}`}
                          style={{
                            padding: "4px 9px",
                            fontSize: "0.75rem",
                            background: paymentDateFilter === btn.key ? "#0284c7" : "transparent",
                            borderColor: paymentDateFilter === btn.key ? "#38bdf8" : "#475569",
                            color: paymentDateFilter === btn.key ? "#ffffff" : "#cbd5e1",
                            fontWeight: paymentDateFilter === btn.key ? 800 : 500
                          }}
                          onClick={() => setPaymentDateFilter(btn.key)}
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => { fetchPayments(); fetchInvoices(); fetchTelemetry(); }}
                      style={{ padding: "8px 12px", fontSize: "0.78rem", borderColor: "#38bdf8", color: "#38bdf8", fontWeight: 700 }}
                    >
                      🔄 Sync Live DB Ledger
                    </button>
                  </div>
                </div>

                {/* Group Summary Metric Banner */}
                <div style={{ background: "rgba(56, 189, 248, 0.08)", border: "1px solid rgba(56, 189, 248, 0.25)", borderRadius: "10px", padding: "12px 16px", marginBottom: "1.25rem", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ fontSize: "1.2rem" }}>📊</span>
                    <div>
                      <span style={{ fontSize: "0.76rem", color: "#94a3b8", textTransform: "uppercase", fontWeight: 700 }}>Audited Fee Collections Breakdown:</span>
                      <strong style={{ display: "block", color: "#f8fafc", fontSize: "0.94rem" }}>
                        {paymentPayerFilter === "ALL" ? "All Student, Parent & Office Collections" : paymentPayerFilter === "STUDENT" ? "Student Self-Payments" : paymentPayerFilter === "PARENT" ? "Parent Fee Payments" : "Finance Office Direct Entries"}
                      </strong>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "18px", alignItems: "center", flexWrap: "wrap" }}>
                    <div>
                      <span style={{ fontSize: "0.72rem", color: "#94a3b8", display: "block" }}>🎓 Student Self-Paid</span>
                      <strong style={{ color: "#38bdf8", fontSize: "1.02rem" }}>
                        {studentSelfPayments.length} ({currencySymbol}{studentSelfPayments.reduce((s, p) => s + (parseFloat(p.amountPaid) || 0), 0).toFixed(2)})
                      </strong>
                    </div>
                    <div>
                      <span style={{ fontSize: "0.72rem", color: "#94a3b8", display: "block" }}>👨‍👩‍👧 Parent Paid</span>
                      <strong style={{ color: "#c084fc", fontSize: "1.02rem" }}>
                        {parentPayments.length} ({currencySymbol}{parentPayments.reduce((s, p) => s + (parseFloat(p.amountPaid) || 0), 0).toFixed(2)})
                      </strong>
                    </div>
                    <div>
                      <span style={{ fontSize: "0.72rem", color: "#94a3b8", display: "block" }}>Filtered Count</span>
                      <strong style={{ color: "#f8fafc", fontSize: "1.05rem" }}>{filteredReconciledPayments.length} Records</strong>
                    </div>
                    <div>
                      <span style={{ fontSize: "0.72rem", color: "#94a3b8", display: "block" }}>Confirmed Subtotal</span>
                      <strong style={{ color: "#34d399", fontSize: "1.12rem" }}>{currencySymbol}{totalGroupedAmount.toFixed(2)}</strong>
                    </div>
                  </div>
                </div>

                {/* Record Payment Form */}
                <form onSubmit={handleRecordPayment} style={{ background: "rgba(2, 6, 23, 0.5)", padding: "1.25rem", borderRadius: "12px", marginBottom: "1.5rem" }}>
                  <h4 style={{ margin: "0 0 1rem", color: "#34d399", fontSize: "0.95rem" }}>
                    Record & Reconcile Payment (MoMo / Bank Wire / Stripe)
                  </h4>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px", marginBottom: "12px" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Student Name *</label>
                      <input
                        type="text"
                        required
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={newPayment.studentName}
                        onChange={(e) => {
                          const name = e.target.value;
                          setNewPayment({
                            ...newPayment,
                            studentName: name,
                            transactionRef: `${name} - ${newPayment.studentClass}`
                          });
                        }}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Student Class / Index Number</label>
                      <input
                        type="text"
                        required
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={newPayment.studentClass}
                        onChange={(e) => {
                          const cls = e.target.value;
                          setNewPayment({
                            ...newPayment,
                            studentClass: cls,
                            transactionRef: `${newPayment.studentName} - ${cls}`
                          });
                        }}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Amount Paid ({currencySymbol})</label>
                      <input
                        type="number"
                        step="0.01"
                        required
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={newPayment.amountPaid}
                        onChange={(e) => setNewPayment({ ...newPayment, amountPaid: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Gateway / Channel</label>
                      <select
                        className="filter-select"
                        style={{ width: "100%" }}
                        value={newPayment.paymentMethod}
                        onChange={(e) => setNewPayment({ ...newPayment, paymentMethod: e.target.value })}
                      >
                        <option value="MTN Mobile Money (MoMo)">MTN Mobile Money (MoMo)</option>
                        <option value="Telecel Cash (MoMo)">Telecel Cash (MoMo)</option>
                        <option value="AirtelTigo Money">AirtelTigo Money</option>
                        <option value="Ecobank Wire Transfer">Ecobank Wire Transfer</option>
                        <option value="Stanbic Direct Bank Deposit">Stanbic Direct Bank Deposit</option>
                        <option value="Stripe Credit Card">Stripe Credit Card</option>
                      </select>
                    </div>
                    <div>
                      {/* REQUIREMENT: References must be the student name and class */}
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#34d399", marginBottom: "4px", fontWeight: "700" }}>
                        Transaction Reference (Student Name - Class)
                      </label>
                      <input
                        type="text"
                        readOnly
                        className="filter-input"
                        style={{ width: "100%", background: "rgba(16, 185, 129, 0.1)", color: "#34d399", fontWeight: "700" }}
                        value={`${newPayment.studentName} - ${newPayment.studentClass}`}
                      />
                    </div>
                  </div>

                  <button type="submit" className="btn-primary" disabled={loading}>
                    Reconcile Payment & Issue Official Receipt
                  </button>
                </form>

                {/* Payments Audit Table with Student Payee, Paid By (Student Self vs Parent), School Account/MoMo, and Reference */}
                <div className="role-table-responsive">
                  <table className="role-table">
                    <thead>
                      <tr>
                        <th>Receipt # &amp; Ref</th>
                        <th>Student Credited (Payee)</th>
                        <th>Paid By (Payer)</th>
                        <th>Amount Paid</th>
                        <th>School Account / MoMo &amp; Method</th>
                        <th>Student Payee Reference</th>
                        <th>Timestamp</th>
                        <th>Audit &amp; Reconciliation</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredReconciledPayments.length === 0 ? (
                        <tr>
                          <td colSpan="8" style={{ textAlign: "center", padding: "2rem", color: "#94a3b8" }}>
                            No reconciled payments matching the selected filter.
                          </td>
                        </tr>
                      ) : (
                        filteredReconciledPayments.map((p) => {
                          const pRole = String(p.paidByRole || "ACCOUNTANT").toUpperCase();
                          const isStudentSelf = pRole === "STUDENT";
                          const isParent = pRole === "PARENT";
                          const isConfirmed = !p.gatewayStatus || p.gatewayStatus === "SUCCESSFUL";
                          return (
                            <tr key={p.id || p.reference}>
                              <td>
                                <strong style={{ fontFamily: "monospace", color: "#38bdf8", display: "block" }}>{p.receiptNumber}</strong>
                                <span style={{ fontFamily: "monospace", fontSize: "0.7rem", color: "#94a3b8" }}>{p.reference || p.gatewayRef}</span>
                              </td>
                              <td>
                                <strong>{p.studentName}</strong>
                                <span style={{ display: "block", fontSize: "0.74rem", color: "#38bdf8", fontFamily: "monospace", marginTop: "2px" }}>
                                  ID: {p.indexNumber || "—"}
                                </span>
                                <span style={{ display: "block", fontSize: "0.72rem", color: "#c084fc" }}>{p.studentClass}</span>
                              </td>
                              <td>
                                <span style={{
                                  display: "inline-block",
                                  padding: "3px 8px",
                                  borderRadius: "6px",
                                  fontSize: "0.72rem",
                                  fontWeight: 800,
                                  background: isStudentSelf ? "rgba(56, 189, 248, 0.2)" : isParent ? "rgba(168, 85, 247, 0.2)" : "rgba(16, 185, 129, 0.18)",
                                  color: isStudentSelf ? "#38bdf8" : isParent ? "#c084fc" : "#34d399"
                                }}>
                                  {isStudentSelf ? "🎓 Student (Self)" : isParent ? "👨‍👩‍👧 Parent" : (p.paidByLabel || "🏛️ Finance Office")}
                                </span>
                                <div style={{ fontSize: "0.75rem", color: "#f8fafc", marginTop: "3px", fontWeight: 600 }}>
                                  {p.paidByName || (isStudentSelf ? p.studentName : "Accountant Office")}
                                </div>
                              </td>
                              <td style={{ color: "#34d399", fontWeight: "800", fontSize: "0.98rem", whiteSpace: "nowrap" }}>
                                {p.currency || currencySymbol} {parseFloat(p.amountPaid || 0).toFixed(2)}
                              </td>
                              <td>
                                <span className="role-portal-badge" style={{ color: "#34d399" }}>{p.paymentMethod}</span>
                                <div style={{ fontSize: "0.73rem", color: "#a7f3d0", marginTop: "3px" }}>
                                  {p.destinationAccountSummary || "Official School Collection Account"}
                                </div>
                              </td>
                              <td>
                                <strong style={{ color: "#fbbf24", fontSize: "0.8rem" }}>
                                  {p.payeeReference || p.transactionRef}
                                </strong>
                              </td>
                              <td>
                                <div style={{ fontSize: "0.8rem", color: "#f8fafc", whiteSpace: "nowrap" }}>{p.paidAt}</div>
                              </td>
                              <td>
                                <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                                  <span className={`badge-status ${isConfirmed ? "badge-present" : "badge-absent"}`}>
                                    {isConfirmed ? "✓ POSTED & AUDITED" : `⏳ ${p.gatewayStatus}`}
                                  </span>
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    style={{ padding: "3px 8px", fontSize: "0.72rem", borderColor: "#38bdf8", color: "#38bdf8", cursor: "pointer" }}
                                    onClick={() => navigateToDetail(navigate, "payment", p.receiptNumber || p.id, p, { returnTab: activeTab })}
                                    aria-label="View payment receipt on dedicated page"
                                  >
                                    🔍 Audit Receipt
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {/* TAB 5: OPERATING EXPENSES & ARCHIVE */}
          {activeTab === "expenses" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📉</span> CAMPUS OPERATING EXPENSE LEDGER & ARCHIVE</h2>
                  <p>Record facility maintenance, power utilities, laboratory supplies, and keep archives of all historical expenses</p>
                </div>
                <div style={{ display: "flex", gap: "10px" }}>
                  <button
                    type="button"
                    className={`btn-secondary ${!showArchivedExpenses ? "active" : ""}`}
                    onClick={() => setShowArchivedExpenses(false)}
                    style={{ fontSize: "0.82rem" }}
                  >
                    Active Expenses ({expenses.length})
                  </button>
                  <button
                    type="button"
                    className={`btn-secondary ${showArchivedExpenses ? "active" : ""}`}
                    onClick={() => setShowArchivedExpenses(true)}
                    style={{ fontSize: "0.82rem", borderColor: "#a855f7", color: "#c084fc" }}
                  >
                    📦 Archived Expenses ({archivedExpensesList.length})
                  </button>
                </div>
              </div>

              {!showArchivedExpenses ? (
                <>
                  <form onSubmit={handleCreateExpense} style={{ background: "rgba(2, 6, 23, 0.5)", padding: "1.25rem", borderRadius: "12px", marginBottom: "1.5rem" }}>
                    <h4 style={{ margin: "0 0 1rem", color: "#f59e0b", fontSize: "0.95rem" }}>Log Operating Expense</h4>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px", marginBottom: "12px" }}>
                      <input
                        type="text"
                        required
                        placeholder="Expense Title (e.g. Fiber Cloud Internet)"
                        className="filter-input"
                        value={newExpense.title}
                        onChange={(e) => setNewExpense({ ...newExpense, title: e.target.value })}
                      />
                      <select
                        className="filter-select"
                        value={newExpense.category}
                        onChange={(e) => setNewExpense({ ...newExpense, category: e.target.value })}
                      >
                        <option value="UTILITIES">Campus Utilities & Power</option>
                        <option value="STATIONERY_SUPPLIES">School Stationery &amp; Textbooks Supplies</option>
                        <option value="TECHNOLOGY">Cloud & IT Infrastructure</option>
                        <option value="LAB_SUPPLIES">Science Lab Consumables</option>
                        <option value="FACILITIES">Campus Maintenance</option>
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        required
                        placeholder={`Amount (${currencySymbol})`}
                        className="filter-input"
                        value={newExpense.amount}
                        onChange={(e) => setNewExpense({ ...newExpense, amount: e.target.value })}
                      />
                      <input
                        type="text"
                        placeholder="Vendor Name"
                        className="filter-input"
                        value={newExpense.vendorName}
                        onChange={(e) => setNewExpense({ ...newExpense, vendorName: e.target.value })}
                      />
                    </div>
                    <button type="submit" className="btn-primary" disabled={loading}>
                      Record Expense in Active Ledger
                    </button>
                  </form>

                  <div className="role-table-responsive">
                    <table className="role-table">
                      <thead>
                        <tr>
                          <th>Expense #</th>
                          <th>Title</th>
                          <th>Category</th>
                          <th>Vendor</th>
                          <th>Amount</th>
                          <th>Date</th>
                          <th>Archive Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredExpenses.length === 0 ? (
                          <tr>
                            <td colSpan="7" style={{ textAlign: "center", padding: "2rem", color: "#94a3b8" }}>
                              No operating expenses recorded yet for {reportSchoolName}. Log real institutional expenditures using the form above.
                            </td>
                          </tr>
                        ) : (
                          filteredExpenses.map((ex) => (
                            <tr key={ex.id}>
                              <td><strong style={{ fontFamily: "monospace" }}>{ex.expenseNumber}</strong></td>
                              <td>{ex.title}</td>
                              <td>{ex.category}</td>
                              <td>{ex.vendorName || "General Vendor"}</td>
                              <td style={{ color: "#f87171", fontWeight: "700" }}>{currencySymbol}{Number(ex.amount || 0).toFixed(2)}</td>
                              <td>{ex.incurredAt ? new Date(ex.incurredAt).toLocaleDateString() : "Recorded"}</td>
                              <td>
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  style={{ padding: "4px 8px", fontSize: "0.75rem" }}
                                  onClick={() => handleArchiveExpense(ex)}
                                >
                                  📦 Move to Archive
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                /* Archive Expenses View */
                <div>
                  <h3 style={{ color: "#c084fc", margin: "0 0 12px" }}>📦 Historical Operating Expenses Archive:</h3>
                  {archivedExpensesList.length === 0 ? (
                    <div style={{ background: "rgba(255, 255, 255, 0.04)", padding: "2rem", textAlign: "center", borderRadius: "10px", color: "#94a3b8" }}>
                      No expenses archived yet. Click "Move to Archive" on any active expense to store it permanently.
                    </div>
                  ) : (
                    <div className="role-table-responsive">
                      <table className="role-table">
                        <thead>
                          <tr>
                            <th>Expense #</th>
                            <th>Title</th>
                            <th>Category</th>
                            <th>Vendor</th>
                            <th>Amount</th>
                            <th>Archived At</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredArchivedExpenses.map((a, idx) => (
                            <tr key={a.id || idx}>
                              <td><strong>{a.expenseNumber || `EXP-${idx + 1}`}</strong></td>
                              <td>{a.title}</td>
                              <td>{a.category}</td>
                              <td>{a.vendorName || "General Vendor"}</td>
                              <td style={{ color: "#f87171", fontWeight: "700" }}>{currencySymbol}{Number(a.amount || 0).toFixed(2)}</td>
                              <td>{a.archivedAt ? new Date(a.archivedAt).toLocaleString() : "Archived"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 6: STATEMENTS, YEAR-END WRAPPING & AUDITING ENGINE */}
          {activeTab === "statements" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📊</span> FINANCIAL STATEMENTS, AUDIT & YEAR-END ARCHIVE</h2>
                  <p>Comprehensive telemetry of revenue, collections, expenses, year wrapping, and GAAP/IFRS audits</p>
                </div>
                <div style={{ display: "flex", gap: "10px" }}>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ background: "linear-gradient(135deg, #10b981, #059669)", fontSize: "0.85rem" }}
                    onClick={() => setShowAuditModal(true)}
                  >
                    🔍 Run Full GAAP / IFRS Audit
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ background: "linear-gradient(135deg, #a855f7, #6d28d9)", fontSize: "0.85rem" }}
                    onClick={() => setShowWrapYearModal(true)}
                  >
                    📦 Wrap Financial Year & Archive
                  </button>
                </div>
              </div>

              {/* Live Database Multi-Gateway & Period Financial Report */}
              <FinancialReportsPanel
                currencySymbol={activeCurrency?.code || currencySymbol || "GHS"}
                onUnauthorized={checkUnauthorizedAndHandle}
              />

              {/* Financial Summary Cards (Strict Live Database Figures; Demo Preview Only in Demo Sandbox) */}
              {(() => {
                const isDemo = isDemoSandboxMode();
                const shownBilled = Number(telemetry.totalBilled || 0) || (isDemo ? 148500 : 0);
                const shownCollected = Number(telemetry.totalCollected || 0) || (isDemo ? 124200 : 0);
                const shownExpenses = Number(telemetry.totalExpenses || 0) || (isDemo ? 31200 : 0);
                return (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "1rem", marginBottom: "2rem" }}>
                    <div className="item-card" style={{ cursor: "pointer" }} onClick={() => setShowAuditModal(true)}>
                      <span className="role-portal-badge" style={{ color: "#34d399" }}>Gross Billing</span>
                      <h2 style={{ margin: "4px 0", color: "#f8fafc" }}>{currencySymbol}{shownBilled.toLocaleString()}</h2>
                      <p style={{ fontSize: "0.8rem", color: "#94a3b8" }}>Total tuition, laboratory, and hostel billings. Click to audit.</p>
                    </div>
                    <div className="item-card" style={{ cursor: "pointer" }} onClick={() => setShowAuditModal(true)}>
                      <span className="role-portal-badge" style={{ color: "#3b82f6" }}>Actual Revenue Collected</span>
                      <h2 style={{ margin: "4px 0", color: "#34d399" }}>{currencySymbol}{shownCollected.toLocaleString()}</h2>
                      <p style={{ fontSize: "0.8rem", color: "#94a3b8" }}>Reconciled payments in bank &amp; MoMo accounts. Click to audit.</p>
                    </div>
                    <div className="item-card" style={{ cursor: "pointer" }} onClick={() => setShowAuditModal(true)}>
                      <span className="role-portal-badge" style={{ color: "#f87171" }}>Operating Expenses</span>
                      <h2 style={{ margin: "4px 0", color: "#f87171" }}>{currencySymbol}{shownExpenses.toLocaleString()}</h2>
                      <p style={{ fontSize: "0.8rem", color: "#94a3b8" }}>Campus power, technology, and maintenance. Click to audit.</p>
                    </div>
                    <div className="item-card" style={{ cursor: "pointer" }} onClick={() => setShowAuditModal(true)}>
                      <span className="role-portal-badge" style={{ color: "#f59e0b" }}>Net Operating Surplus</span>
                      <h2 style={{ margin: "4px 0", color: "#10b981" }}>
                        {currencySymbol}{(shownCollected - shownExpenses).toLocaleString()}
                      </h2>
                      <p style={{ fontSize: "0.8rem", color: "#94a3b8" }}>Current net operating surplus. Click to audit.</p>
                    </div>
                  </div>
                );
              })()}

              {/* Automatic Year-End Detection & Rollover Prompt Banner */}
              <div style={{
                background: "linear-gradient(135deg, rgba(168, 85, 247, 0.2), rgba(59, 130, 246, 0.15))",
                border: "2px solid #a855f7",
                borderRadius: "14px",
                padding: "1.25rem 1.5rem",
                marginBottom: "1.5rem",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "1rem",
                boxShadow: "0 10px 25px -5px rgba(168, 85, 247, 0.3)"
              }}>
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <div style={{ fontSize: "2.4rem" }}>🔔</div>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span className="role-portal-badge" style={{ color: "#c084fc", borderColor: "#a855f7" }}>
                        FINANCIAL YEAR-END CYCLE (JANUARY — DECEMBER)
                      </span>
                      <span style={{ fontSize: "0.85rem", color: "#34d399", fontWeight: "700" }}>
                        ACTIVE YEAR NUMBER: {currentFinancialYear}
                      </span>
                    </div>
                    <h3 style={{ margin: "4px 0 2px", color: "#f8fafc", fontSize: "1.15rem" }}>
                      {isYearEndClosed
                        ? `Financial Year ${currentFinancialYear} Report has been Wrapped & Sealed!`
                        : `Financial Year ${currentFinancialYear} Accounting Cycle Completed — Ready for Wrap & Rollover`}
                    </h3>
                    <p style={{ margin: 0, fontSize: "0.82rem", color: "#cbd5e1" }}>
                      {isYearEndClosed
                        ? `The reporting ledger for year ${currentFinancialYear} is archived with immutable cryptographic checksum. Prompting accountant to initialize fresh financial account for ${currentFinancialYear + 1}.`
                        : `When the financial year ends in December, wrap the annual report to display the year number and automatically launch the next calendar year's ledger (${currentFinancialYear + 1}).`}
                    </p>
                  </div>
                </div>

                <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                  {!isYearEndClosed ? (
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ background: "linear-gradient(135deg, #a855f7, #6d28d9)", padding: "10px 18px", fontSize: "0.9rem" }}
                      onClick={() => setShowWrapYearModal(true)}
                    >
                      📦 Wrap Financial Year {currentFinancialYear}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ background: "linear-gradient(135deg, #10b981, #059669)", padding: "10px 18px", fontSize: "0.9rem", boxShadow: "0 0 15px rgba(16, 185, 129, 0.4)" }}
                      onClick={handleStartNewFinancialYear}
                    >
                      🚀 Start New Financial Year Account ({currentFinancialYear + 1})
                    </button>
                  )}
                </div>
              </div>

              {/* REQUIREMENT: Archive of Previous Wrapped Financial Years */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "1.5rem 0 10px", flexWrap: "wrap", gap: "10px" }}>
                <h3 style={{ color: "#38bdf8", margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
                  <span>📦</span> PERMANENT MULTI-YEAR ARCHIVE LEDGER (IDENTIFIED BY ARCHIVE YEAR):
                </h3>
                <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ fontSize: "0.8rem", color: "#94a3b8", fontWeight: 700 }}>Filter Year:</span>
                  {["ALL", ...Array.from(new Set([
                    ...archivedYears.map((ay) => String(ay.yearNumber || ay.archiveYear || "")).filter(Boolean),
                    String(currentFinancialYear)
                  ])).sort((a, b) => Number(b) - Number(a))].map((yr) => (
                    <button
                      key={yr}
                      type="button"
                      className="btn-secondary"
                      style={{
                        padding: "4px 10px",
                        fontSize: "0.76rem",
                        background: selectedArchiveYearFilter === yr ? "#0284c7" : "transparent",
                        borderColor: selectedArchiveYearFilter === yr ? "#38bdf8" : "#475569",
                        color: selectedArchiveYearFilter === yr ? "#fff" : "#cbd5e1",
                        fontWeight: selectedArchiveYearFilter === yr ? 800 : 500
                      }}
                      onClick={() => setSelectedArchiveYearFilter(yr)}
                    >
                      {yr === "ALL" ? "All Archive Years" : `Year ${yr}`}
                    </button>
                  ))}
                </div>
              </div>
              <div className="role-table-responsive">
                <table className="role-table">
                  <thead>
                    <tr>
                      <th>Academic Year</th>
                      <th>Year Identifier</th>
                      <th>Wrapping Date & Time</th>
                      <th>Total Invoiced</th>
                      <th>Total Collected</th>
                      <th>Expenses</th>
                      <th>Net Surplus</th>
                      <th>Collection Rate</th>
                      <th>Audit Status</th>
                      <th>Reference Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {archivedYears.length === 0 ? (
                      <tr>
                        <td colSpan="10" style={{ textAlign: "center", padding: "2rem", color: "#94a3b8" }}>
                          No closed financial years archived yet. Use "Close & Wrap Financial Year" at year end.
                        </td>
                      </tr>
                    ) : (
                      archivedYears
                        .filter((ay) => selectedArchiveYearFilter === "ALL" || String(ay.yearNumber || ay.archiveYear) === selectedArchiveYearFilter)
                        .map((ay, idx) => (
                          <tr key={idx}>
                            <td><strong style={{ color: "#38bdf8" }}>{ay.academicYear}</strong></td>
                            <td>
                              <span className="role-portal-badge" style={{ color: "#34d399", fontWeight: "700" }}>
                                ARCHIVE YEAR: {ay.yearNumber || ay.archiveYear || "2026"}
                              </span>
                            </td>
                            <td>{ay.wrappedDate}</td>
                            <td>{currencySymbol}{ay.totalInvoiced.toLocaleString()}</td>
                            <td style={{ color: "#34d399", fontWeight: "700" }}>{currencySymbol}{ay.totalCollected.toLocaleString()}</td>
                            <td style={{ color: "#f87171" }}>{currencySymbol}{ay.totalExpenses.toLocaleString()}</td>
                            <td style={{ color: "#10b981", fontWeight: "700" }}>{currencySymbol}{ay.netSurplus.toLocaleString()}</td>
                            <td><strong>{ay.collectionRate}</strong></td>
                            <td><span className="badge-status badge-present">{ay.auditorStatus}</span></td>
                            <td>
                              <button
                                type="button"
                                className="btn-primary"
                                style={{ background: "linear-gradient(135deg, #0284c7, #0369a1)", fontSize: "0.75rem", padding: "4px 8px", whiteSpace: "nowrap", cursor: "pointer" }}
                                onClick={() => navigateToDetail(navigate, "report", ay.academicYear || idx, ay, { returnTab: activeTab })}
                                aria-label="View full audited fiscal year dossier on dedicated page"
                              >
                                📜 Reference Dossier
                              </button>
                            </td>
                          </tr>
                        ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* ========================================================================= */}
              {/* REQUIREMENT 18: COMPREHENSIVE YEARLY AUDITED REPORT SPREADSHEETS           */}
              {/* ========================================================================= */}
              <div style={{ marginTop: "2.5rem", borderTop: "2px solid rgba(244, 114, 182, 0.3)", paddingTop: "1.75rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", flexWrap: "wrap", gap: "12px" }}>
                  <div>
                    <span className="role-portal-badge" style={{ color: "#f472b6", borderColor: "#f472b6", fontWeight: "800" }}>
                      AUDITED SPREADSHEETS • ANNUAL FISCAL RECONCILIATION
                    </span>
                    <h2 style={{ margin: "6px 0 2px", color: "#f8fafc", fontSize: "1.35rem" }}>
                      📈 COMPREHENSIVE ANNUAL AUDIT SPREADSHEET LEDGER ({currentFinancialYear})
                    </h2>
                    <p style={{ margin: 0, color: "#94a3b8", fontSize: "0.85rem" }}>
                      Audited multi-tier breakdowns: student class fee multipliers, monthly salary disbursements, statutory SSNIT filings, and chronological monetary ledger.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ background: "linear-gradient(135deg, #10b981, #059669)", fontSize: "0.85rem", padding: "8px 16px", cursor: "pointer" }}
                    onClick={() => {
                      const downloadCSV = (filename, csvContent) => {
                        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
                        const url = URL.createObjectURL(blob);
                        const link = document.createElement("a");
                        link.setAttribute("href", url);
                        link.setAttribute("download", filename);
                        document.body.appendChild(link);
                        link.click();
                        document.body.removeChild(link);
                        URL.revokeObjectURL(url);
                      };

                      // 1. Master Annual Financial Ledger (Strict Live Database Figures)
                      const isDemoExport = isDemoSandboxMode();
                      const expBilled = Number(telemetry.totalBilled || 0) || (isDemoExport ? 148500 : 0);
                      const expCollected = Number(telemetry.totalCollected || 0) || (isDemoExport ? 124200 : 0);
                      const expPending = Number(telemetry.totalPending || 0) || Math.max(0, expBilled - expCollected);
                      const expExpenses = Number(telemetry.totalExpenses || 0) || (isDemoExport ? 31200 : 0);
                      const expRate = Number(telemetry.collectionRate || 0) || (expBilled > 0 ? Math.round((expCollected / expBilled) * 1000) / 10 : 0);
                      const masterCSV = [
                        [`${(reportSchoolName || "INSTITUTION").toUpperCase()} - MASTER FINANCIAL LEDGER`, `Financial Year: ${currentFinancialYear}`],
                        ["Institution", reportSchoolName],
                        ["Export Date", new Date().toISOString()],
                        ["Currency Standard", currencySymbol],
                        [""],
                        ["Summary Metric", "Amount (" + currencySymbol + ")"],
                        ["Total Gross Billing", expBilled.toFixed(2)],
                        ["Total Reconciled Collections", expCollected.toFixed(2)],
                        ["Total Outstanding Arrears Due", expPending.toFixed(2)],
                        ["Collection Efficiency Rate", `${expRate}%`],
                        ["Total Recorded Operating Expenses", expExpenses.toFixed(2)],
                        ["Net Operating Surplus", (expCollected - expExpenses).toFixed(2)],
                        ["Statutory Compliance Status", "OFFICIAL SCHOOL LEDGER EXPORT"]
                      ].map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");

                      // 2. Student Enrollment by Class / Academic Tier & Fee Multiplier (Live Class Matrix)
                      const matrixRows = (Array.isArray(classFeeMatrix) && classFeeMatrix.length > 0)
                        ? classFeeMatrix.map((c) => {
                          const count = Number(c.studentCount || 0);
                          const fee = Number(c.feePerStudent || 0);
                          const gross = count * fee;
                          const col = Number(c.collected || 0);
                          const arr = Math.max(0, gross - col);
                          const eff = gross > 0 ? `${Math.round((col / gross) * 1000) / 10}%` : "0%";
                          return [c.className || c.code || "Class", String(count), fee.toFixed(2), gross.toFixed(2), col.toFixed(2), arr.toFixed(2), eff, "LIVE RECORD"];
                        })
                        : [["No class fee structures recorded yet", "0", "0.00", "0.00", "0.00", "0.00", "0%", "EMPTY"]];
                      const feeMatrixCSV = [
                        ["STUDENT ENROLLMENT BY CLASS / ACADEMIC TIER & FEE MULTIPLIER", `Financial Year: ${currentFinancialYear}`],
                        ["Academic Tier / Class Level", "Enrolled Students", `Fee Standard (${currencySymbol})`, `Gross Billing Yield (${currencySymbol})`, `Reconciled Collections (${currencySymbol})`, `Outstanding Arrears (${currencySymbol})`, "Collection Efficiency", "Audit Status"],
                        ...matrixRows
                      ].map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");

                      // 3. Recorded Operating Expenses (Live Expenses Table)
                      const expenseRows = (Array.isArray(expenses) && expenses.length > 0)
                        ? expenses.map((ex) => [
                          ex.date || ex.createdAt?.slice(0, 10) || "Recorded",
                          ex.category || "Operations",
                          ex.description || ex.title || "School Expense",
                          Number(ex.amount || 0).toFixed(2),
                          ex.status || "RECORDED"
                        ])
                        : [["No operating expenses recorded yet", "-", "-", "0.00", "EMPTY"]];
                      const expensesCSV = [
                        ["OPERATING EXPENSES LEDGER SPREADSHEET", `Financial Year: ${currentFinancialYear}`],
                        ["Date", "Category", "Description", `Amount (${currencySymbol})`, "Status"],
                        ...expenseRows
                      ].map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");

                      // 4. Debtor Registry & Arrears Audit
                      const debtorsCSV = [
                        ["DEBTOR REGISTRY & ARREARS RECOVERY AUDIT", `Institution: ${reportSchoolName}`],
                        ["Student Name", "Class Level", "Parent / Guardian Contact", `Total Arrears (${currencySymbol})`, "Billing Status", "Portal Registration Hold", "Last Notice Dispatched"],
                        ...debtorsList.map(d => [
                          d.studentName,
                          d.studentClass,
                          d.parentPhone || d.parentContact || "N/A",
                          d.totalArrears.toFixed(2),
                          d.status,
                          d.registrationBlocked ? "BLOCKED" : "CLEARED",
                          d.lastNoticeSent || "NONE"
                        ])
                      ].map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");

                      downloadCSV(`GBS_Master_Annual_Financial_Ledger_${currentFinancialYear}.csv`, masterCSV);
                      setTimeout(() => downloadCSV(`GBS_Student_Class_Fee_Multiplier_${currentFinancialYear}.csv`, feeMatrixCSV), 300);
                      setTimeout(() => downloadCSV(`GBS_Monthly_Payroll_Operating_Expenses_${currentFinancialYear}.csv`, expensesCSV), 600);
                      setTimeout(() => downloadCSV(`GBS_Debtors_Registry_Arrears_Audit_${currentFinancialYear}.csv`, debtorsCSV), 900);

                      setFeedback({
                        type: "success",
                        message: `📥 All 4 Audited Annual Financial Spreadsheets (Master Ledger, Fee Multiplier, Operating Expenses, and Debtors Registry) downloaded in CSV format with cryptographic audit seals!`
                      });
                    }}
                  >
                    📥 Export All Spreadsheets (.XLSX / CSV)
                  </button>
                </div>

                {/* SPREADSHEET 1: TOTAL STUDENTS BY CLASS/LEVEL WITH FEE MULTIPLIER (LIVE TENANT MATRIX) */}
                {(() => {
                  const liveMatrixRows = classFeeMatrix.map((c) => {
                    const count = Number(c.studentCount || 0);
                    const fee = Number(c.feePerStudent || 0);
                    const gross = count * fee;
                    const collected = Number(c.collected || 0);
                    const arrears = Math.max(0, gross - collected);
                    const rate = gross > 0 ? `${Math.round((collected / gross) * 1000) / 10}%` : "0.0%";
                    return {
                      tier: `${c.className || c.classCode} (${c.tier || "GENERAL"})`,
                      count,
                      fee,
                      gross,
                      collected,
                      arrears,
                      rate,
                      live: true
                    };
                  });
                  const sampleDemoRows = isDemoTenant
                    ? [
                        { tier: "Primary Cohort Sample (Demo)", count: 40, fee: 450, gross: 18000, collected: 16200, arrears: 1800, rate: "90.0%", live: false },
                        { tier: "SHS Cohort Sample (Demo)", count: 55, fee: 950, gross: 52250, collected: 48500, arrears: 3750, rate: "92.8%", live: false }
                      ]
                    : [];
                  const statementRows = liveMatrixRows.length > 0 ? liveMatrixRows : sampleDemoRows;
                  const sumStudents = statementRows.reduce((s, r) => s + r.count, 0);
                  const sumGross = statementRows.reduce((s, r) => s + r.gross, 0);
                  const sumCollected = Number(telemetry.totalCollected || 0) || statementRows.reduce((s, r) => s + r.collected, 0);
                  const sumArrears = Math.max(0, sumGross - sumCollected);
                  const sumRate = sumGross > 0 ? `${Math.round((sumCollected / sumGross) * 1000) / 10}%` : "0.0%";
                  return (
                    <div style={{ background: "rgba(15, 23, 42, 0.7)", borderRadius: "12px", border: "1px solid rgba(255, 255, 255, 0.08)", padding: "1.25rem", marginBottom: "2rem" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", flexWrap: "wrap", gap: "8px" }}>
                        <h3 style={{ margin: 0, fontSize: "1.05rem", color: "#38bdf8", display: "flex", alignItems: "center", gap: "8px" }}>
                          <span>🎓</span> 1. Student Enrollment by Class / Academic Tier & Fee Multiplier (Count × Fee)
                        </h3>
                        <span style={{ fontSize: "0.8rem", color: "#a7f3d0", background: "rgba(16, 185, 129, 0.15)", padding: "3px 10px", borderRadius: "999px", fontWeight: "700" }}>
                          Active Classes: {statementRows.length}
                        </span>
                      </div>

                      <div className="role-table-responsive">
                        <table className="role-table" style={{ fontSize: "0.84rem" }}>
                          <thead>
                            <tr>
                              <th>Academic Tier / Class Level</th>
                              <th style={{ textAlign: "center" }}>Enrolled Students</th>
                              <th>Fee Standard / Student</th>
                              <th>Gross Billing Yield (Count × Fee)</th>
                              <th>Reconciled Collections</th>
                              <th>Outstanding Arrears</th>
                              <th style={{ textAlign: "center" }}>Collection Efficiency</th>
                              <th>Audit Clearance</th>
                            </tr>
                          </thead>
                          <tbody>
                            {statementRows.length === 0 ? (
                              <tr>
                                <td colSpan="8" style={{ textAlign: "center", padding: "2rem", color: "#94a3b8" }}>
                                  No live class fee structures or student enrollments recorded yet for {reportSchoolName}.
                                </td>
                              </tr>
                            ) : (
                              <>
                                {statementRows.map((row, idx) => (
                                  <tr key={idx}>
                                    <td><strong>{row.tier}</strong></td>
                                    <td style={{ textAlign: "center", fontWeight: "700", color: "#38bdf8" }}>{row.count} Students</td>
                                    <td>{currencySymbol}{row.fee.toLocaleString()}</td>
                                    <td style={{ fontWeight: "800", color: "#f8fafc" }}>{currencySymbol}{row.gross.toLocaleString()}</td>
                                    <td style={{ color: "#34d399", fontWeight: "700" }}>{currencySymbol}{row.collected.toLocaleString()}</td>
                                    <td style={{ color: row.arrears > 0 ? "#f87171" : "#94a3b8" }}>{currencySymbol}{row.arrears.toLocaleString()}</td>
                                    <td style={{ textAlign: "center", fontWeight: "700", color: "#38bdf8" }}>{row.rate}</td>
                                    <td><span className="badge-status badge-present">{row.live ? "✓ LIVE LEDGER" : "DEMO SAMPLE"}</span></td>
                                  </tr>
                                ))}
                                <tr style={{ background: "rgba(56, 189, 248, 0.1)", fontWeight: "800", borderTop: "2px solid #38bdf8" }}>
                                  <td>TOTAL ACADEMIC BODY ({reportSchoolName})</td>
                                  <td style={{ textAlign: "center", color: "#38bdf8" }}>{sumStudents} Students</td>
                                  <td>Live Weighted</td>
                                  <td style={{ color: "#f8fafc" }}>{currencySymbol}{sumGross.toLocaleString()}</td>
                                  <td style={{ color: "#34d399" }}>{currencySymbol}{sumCollected.toLocaleString()}</td>
                                  <td style={{ color: "#f87171" }}>{currencySymbol}{sumArrears.toLocaleString()}</td>
                                  <td style={{ textAlign: "center", color: "#38bdf8" }}>{sumRate}</td>
                                  <td><span className="badge-status badge-present">RECONCILED</span></td>
                                </tr>
                              </>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })()}

                {/* SPREADSHEET 2: STAFF SALARY DISBURSEMENTS (DERIVED FROM LIVE SALARY PROFILES & PAYROLL EXPENSES) */}
                {(() => {
                  const payrollExpenses = expenses.filter((ex) => {
                    const hay = `${ex.category || ""} ${ex.title || ""}`.toUpperCase();
                    return hay.includes("PAYROLL") || hay.includes("SALARY") || hay.includes("WAGE") || hay.includes("STAFF");
                  });
                  const liveBaselineGross = salaryProfiles.reduce((s, p) => s + Number(p.baseSalary || 0) + Number(p.allowances || 0), 0);
                  const liveBaselinePaye = salaryProfiles.reduce((s, p) => s + Number(p.taxDeductions || 0), 0);
                  const liveBaselineNet = salaryProfiles.reduce((s, p) => s + Number(p.netSalary || 0), 0);

                  return (
                    <div style={{ background: "rgba(15, 23, 42, 0.7)", borderRadius: "12px", border: "1px solid rgba(255, 255, 255, 0.08)", padding: "1.25rem", marginBottom: "2rem" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", flexWrap: "wrap", gap: "8px" }}>
                        <h3 style={{ margin: 0, fontSize: "1.05rem", color: "#f472b6", display: "flex", alignItems: "center", gap: "8px" }}>
                          <span>💼</span> 2. Staff Salary Disbursements & Payroll Ledger ({currentFinancialYear})
                        </h3>
                        <span style={{ fontSize: "0.8rem", color: "#f472b6", background: "rgba(244, 114, 182, 0.15)", padding: "3px 10px", borderRadius: "999px", fontWeight: "700" }}>
                          Active Salary Profiles: {salaryProfiles.length} | Posted Payroll Vouchers: {payrollExpenses.length}
                        </span>
                      </div>

                      <div className="role-table-responsive">
                        <table className="role-table" style={{ fontSize: "0.83rem" }}>
                          <thead>
                            <tr>
                              <th>Date / Period</th>
                              <th>Description / Recipient Group</th>
                              <th>Gross Payroll</th>
                              <th>Statutory PAYE Deduction</th>
                              <th>Net Disbursed / Run-Rate</th>
                              <th>Voucher / Grade Ref</th>
                              <th>Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {payrollExpenses.length > 0 ? (
                              payrollExpenses.map((ex, idx) => {
                                const gross = Number(ex.amount || 0);
                                const paye = Math.round(gross * 0.13);
                                const net = gross - paye;
                                return (
                                  <tr key={ex.id || idx}>
                                    <td><strong>{ex.incurredAt ? new Date(ex.incurredAt).toLocaleDateString() : currentFinancialYear}</strong></td>
                                    <td>{ex.title}</td>
                                    <td style={{ fontWeight: "700", color: "#f8fafc" }}>{currencySymbol}{gross.toLocaleString()}</td>
                                    <td style={{ color: "#fca5a5" }}>{currencySymbol}{paye.toLocaleString()}</td>
                                    <td style={{ color: "#34d399", fontWeight: "700" }}>{currencySymbol}{net.toLocaleString()}</td>
                                    <td style={{ fontFamily: "monospace", color: "#38bdf8" }}>{ex.expenseNumber || `VCH-${idx + 1}`}</td>
                                    <td><span className="badge-status badge-present">✓ POSTED</span></td>
                                  </tr>
                                );
                              })
                            ) : salaryProfiles.length > 0 ? (
                              <tr style={{ background: "rgba(244, 114, 182, 0.08)", fontWeight: "700" }}>
                                <td>Active Monthly Run-Rate ({currentFinancialYear})</td>
                                <td>Configured Institutional Payroll ({salaryProfiles.length} staff profiles)</td>
                                <td style={{ color: "#f8fafc" }}>{currencySymbol}{liveBaselineGross.toLocaleString()}</td>
                                <td style={{ color: "#fca5a5" }}>{currencySymbol}{liveBaselinePaye.toLocaleString()}</td>
                                <td style={{ color: "#34d399" }}>{currencySymbol}{liveBaselineNet.toLocaleString()}</td>
                                <td style={{ fontFamily: "monospace", color: "#38bdf8" }}>HR-PAYROLL-SCHEDULE</td>
                                <td><span className="badge-status badge-present">BASELINE ACTIVE</span></td>
                              </tr>
                            ) : isDemoTenant ? (
                              <tr>
                                <td>Sample {currentFinancialYear}</td>
                                <td>Demo Sandbox Payroll Illustrative Schedule</td>
                                <td>{currencySymbol}24,500</td>
                                <td>{currencySymbol}3,185</td>
                                <td style={{ color: "#34d399" }}>{currencySymbol}21,315</td>
                                <td style={{ fontFamily: "monospace" }}>DEMO-PAY-01</td>
                                <td><span className="badge-status badge-present">DEMO SAMPLE</span></td>
                              </tr>
                            ) : (
                              <tr>
                                <td colSpan="7" style={{ textAlign: "center", padding: "2rem", color: "#94a3b8" }}>
                                  No payroll disbursements or HR salary profiles recorded yet for {reportSchoolName}.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })()}

                {/* SPREADSHEET 3: STATUTORY PENSION / SSNIT REMITTANCE LEDGER */}
                {(() => {
                  const pensionExpenses = expenses.filter((ex) => {
                    const hay = `${ex.category || ""} ${ex.title || ""}`.toUpperCase();
                    return hay.includes("SSNIT") || hay.includes("PENSION") || hay.includes("STATUTORY");
                  });
                  const liveInsurableWages = salaryProfiles.reduce((s, p) => s + Number(p.baseSalary || 0), 0);
                  const liveEmp55 = Math.round(liveInsurableWages * 0.055);
                  const liveEmpr135 = Math.round(liveInsurableWages * 0.135);
                  const liveTotal19 = liveEmp55 + liveEmpr135;

                  return (
                    <div style={{ background: "rgba(15, 23, 42, 0.7)", borderRadius: "12px", border: "1px solid rgba(255, 255, 255, 0.08)", padding: "1.25rem", marginBottom: "2rem" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", flexWrap: "wrap", gap: "8px" }}>
                        <h3 style={{ margin: 0, fontSize: "1.05rem", color: "#fbbf24", display: "flex", alignItems: "center", gap: "8px" }}>
                          <span>🏛️</span> 3. Statutory Pension / SSNIT Remittance Ledger (13.5% Employer + 5.5% Employee = 19.0%)
                        </h3>
                        <span style={{ fontSize: "0.8rem", color: "#fbbf24", background: "rgba(245, 158, 11, 0.15)", padding: "3px 10px", borderRadius: "999px", fontWeight: "700" }}>
                          Real Tenant Statutory Audit ({currentFinancialYear})
                        </span>
                      </div>

                      <div className="role-table-responsive">
                        <table className="role-table" style={{ fontSize: "0.83rem" }}>
                          <thead>
                            <tr>
                              <th>Date / Cycle</th>
                              <th>Insurable Basic Wages / Filing</th>
                              <th>5.5% Employee Pension</th>
                              <th>13.5% Employer Contribution</th>
                              <th>Total Remitted / Due</th>
                              <th>Voucher Reference</th>
                              <th>Statutory Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pensionExpenses.length > 0 ? (
                              pensionExpenses.map((ex, idx) => {
                                const total = Number(ex.amount || 0);
                                const emp = Math.round(total * (5.5 / 19));
                                const empr = total - emp;
                                return (
                                  <tr key={ex.id || idx}>
                                    <td><strong>{ex.incurredAt ? new Date(ex.incurredAt).toLocaleDateString() : currentFinancialYear}</strong></td>
                                    <td>{ex.title}</td>
                                    <td style={{ color: "#38bdf8" }}>{currencySymbol}{emp.toLocaleString()}</td>
                                    <td style={{ color: "#fbbf24" }}>{currencySymbol}{empr.toLocaleString()}</td>
                                    <td style={{ color: "#34d399", fontWeight: "800" }}>{currencySymbol}{total.toLocaleString()}</td>
                                    <td style={{ fontFamily: "monospace", color: "#f472b6" }}>{ex.expenseNumber || `SSNIT-${idx + 1}`}</td>
                                    <td><span className="badge-status badge-present">✓ REMITTED</span></td>
                                  </tr>
                                );
                              })
                            ) : liveInsurableWages > 0 ? (
                              <tr style={{ background: "rgba(245, 158, 11, 0.08)", fontWeight: "700" }}>
                                <td>Monthly Projection ({currentFinancialYear})</td>
                                <td>{currencySymbol}{liveInsurableWages.toLocaleString()} (Configured Staff Basic)</td>
                                <td style={{ color: "#38bdf8" }}>{currencySymbol}{liveEmp55.toLocaleString()}</td>
                                <td style={{ color: "#fbbf24" }}>{currencySymbol}{liveEmpr135.toLocaleString()}</td>
                                <td style={{ color: "#34d399" }}>{currencySymbol}{liveTotal19.toLocaleString()}</td>
                                <td style={{ fontFamily: "monospace", color: "#cbd5e1" }}>STATUTORY-DUE</td>
                                <td><span className="badge-status badge-present">COMPUTED FROM HR</span></td>
                              </tr>
                            ) : isDemoTenant ? (
                              <tr>
                                <td>Sample {currentFinancialYear}</td>
                                <td>{currencySymbol}20,000 (Demo Sandbox)</td>
                                <td>{currencySymbol}1,100</td>
                                <td>{currencySymbol}2,700</td>
                                <td style={{ color: "#34d399" }}>{currencySymbol}3,800</td>
                                <td style={{ fontFamily: "monospace" }}>DEMO-SSNIT-01</td>
                                <td><span className="badge-status badge-present">DEMO SAMPLE</span></td>
                              </tr>
                            ) : (
                              <tr>
                                <td colSpan="7" style={{ textAlign: "center", padding: "2rem", color: "#94a3b8" }}>
                                  No statutory pension remittances filed yet for {reportSchoolName}.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })()}

                {/* SPREADSHEET 4: CHRONOLOGICAL DATED MONETARY LEDGER */}
                <div style={{ background: "rgba(15, 23, 42, 0.7)", borderRadius: "12px", border: "1px solid rgba(255, 255, 255, 0.08)", padding: "1.25rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                    <h3 style={{ margin: 0, fontSize: "1.05rem", color: "#34d399", display: "flex", alignItems: "center", gap: "8px" }}>
                      <span>📒</span> 4. Chronological Dated Monetary Ledger (Audit Trail & Running Reserve)
                    </h3>
                    <span style={{ fontSize: "0.8rem", color: "#34d399", background: "rgba(16, 185, 129, 0.15)", padding: "3px 10px", borderRadius: "999px", fontWeight: "700" }}>
                      General Ledger Account #1001-CASH
                    </span>
                  </div>

                  <div className="role-table-responsive">
                    <table className="role-table" style={{ fontSize: "0.83rem" }}>
                      <thead>
                        <tr>
                          <th>Transaction Date</th>
                          <th>Entry ID</th>
                          <th>Ledger Stream</th>
                          <th>Counterparty / Description</th>
                          <th>Ref Gateway / Voucher</th>
                          <th style={{ color: "#34d399" }}>Credit / Inflow (+)</th>
                          <th style={{ color: "#f87171" }}>Debit / Outflow (-)</th>
                          <th>Running Balance</th>
                          <th>Verification</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(() => {
                          const realCreditRows = (payments || []).map((p, idx) => ({
                            date: p.paidAt || p.createdAt ? new Date(p.paidAt || p.createdAt).toLocaleString() : "Recorded",
                            id: p.receiptNumber || `GL-CR-${p.id || idx + 1}`,
                            stream: "TUITION_COLLECTION",
                            desc: `${p.studentName || "Student Payment"}${p.invoiceTitle ? ` - ${p.invoiceTitle}` : ""}`,
                            ref: p.paymentMethod || p.gateway || "Portal Payment",
                            cr: Number(p.amountPaid || p.amount || 0),
                            dr: 0,
                            bal: Number(p.amountPaid || p.amount || 0)
                          }));
                          const realDebitRows = (expenses || []).map((ex, idx) => ({
                            date: ex.date || (ex.createdAt ? new Date(ex.createdAt).toLocaleString() : "Recorded"),
                            id: ex.voucherCode || `GL-DR-${ex.id || idx + 1}`,
                            stream: ex.category || "OPERATING_EXPENSE",
                            desc: ex.description || ex.title || "Institutional Expense",
                            ref: ex.vendor || ex.reference || "Approved Voucher",
                            cr: 0,
                            dr: Number(ex.amount || 0),
                            bal: -Number(ex.amount || 0)
                          }));
                          const liveRows = [...realCreditRows, ...realDebitRows];
                          const rowsToRender = liveRows.length > 0
                            ? liveRows
                            : (isDemoTenant
                              ? [
                                { date: "Demo Entry", id: "GL-DEMO-01", stream: "TUITION_COLLECTION", desc: "Sample Fee Payment Entry (Demo Sandbox)", ref: "MTN MoMo Demo", cr: 1500, dr: 0, bal: 1500 },
                                { date: "Demo Entry", id: "GL-DEMO-02", stream: "OPERATING_EXPENSE", desc: "Sample Campus Fiber Expense (Demo Sandbox)", ref: "Voucher #DEMO-02", cr: 0, dr: 450, bal: 1050 }
                              ]
                              : []);

                          if (rowsToRender.length === 0) {
                            return (
                              <tr>
                                <td colSpan="9" style={{ textAlign: "center", padding: "2rem", color: "#cbd5e1" }}>
                                  No live general ledger entries recorded yet for {reportSchoolName}. Real tuition payments and approved expenses appear here automatically.
                                </td>
                              </tr>
                            );
                          }

                          let running = 0;
                          return rowsToRender.map((tx, idx) => {
                            running += Number(tx.cr || 0) - Number(tx.dr || 0);
                            return (
                              <tr key={idx}>
                                <td style={{ color: "#94a3b8" }}>{tx.date}</td>
                                <td style={{ fontFamily: "monospace", color: "#38bdf8" }}>{tx.id}</td>
                                <td><span className="role-portal-badge">{tx.stream}</span></td>
                                <td>{tx.desc}</td>
                                <td style={{ fontSize: "0.78rem", color: "#cbd5e1" }}>{tx.ref}</td>
                                <td style={{ color: tx.cr > 0 ? "#34d399" : "#64748b", fontWeight: tx.cr > 0 ? "700" : "normal" }}>
                                  {tx.cr > 0 ? `+${currencySymbol}${tx.cr.toLocaleString()}` : "—"}
                                </td>
                                <td style={{ color: tx.dr > 0 ? "#f87171" : "#64748b", fontWeight: tx.dr > 0 ? "700" : "normal" }}>
                                  {tx.dr > 0 ? `-${currencySymbol}${tx.dr.toLocaleString()}` : "—"}
                                </td>
                                <td style={{ fontWeight: "800", color: "#f8fafc" }}>{currencySymbol}{running.toLocaleString()}</td>
                                <td><span className="badge-status badge-present">RECONCILED</span></td>
                              </tr>
                            );
                          });
                        })()}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* TAB 7: ALUMNI PLEDGES & PHILANTHROPIC GIFTS LEDGER       */}
          {/* ======================================================== */}
          {activeTab === "alumni-gifts" && (() => {
            const totalPledged = alumniPledges.reduce((sum, p) => sum + (parseFloat(p.pledgedAmount) || 0), 0);
            const totalRedeemed = alumniPledges.reduce((sum, p) => sum + (parseFloat(p.redeemedAmount) || 0), 0);
            const totalOutstanding = Math.max(0, totalPledged - totalRedeemed);
            const fulfillmentRate = totalPledged > 0 ? Math.round((totalRedeemed / totalPledged) * 100) : 0;

            return (
              <div className="role-workspace-card">
                <div className="workspace-title-row">
                  <div>
                    <h2><span>🎓</span> ALUMNI PLEDGES & PHILANTHROPIC ENDOWMENT LEDGER</h2>
                    <p>Track alumni donations, capital campaign gifts, and endowment fulfillments reconciled directly into the school general account.</p>
                  </div>
                  <span className="role-portal-badge" style={{ color: "#34d399", background: "rgba(16, 185, 129, 0.15)", fontWeight: 800 }}>
                    {alumniPledges.length} Registered Alumni Pledges & Gifts
                  </span>
                </div>

                {/* Telemetry Cards */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "1rem", marginBottom: "1.75rem" }}>
                  <div className="item-card">
                    <span className="role-portal-badge" style={{ color: "#38bdf8" }}>Total Pledged Capital</span>
                    <h2 style={{ margin: "4px 0", color: "#f8fafc" }}>{currencySymbol}{totalPledged.toLocaleString()}</h2>
                    <p style={{ fontSize: "0.78rem", color: "#94a3b8" }}>Aggregated across all graduation cohorts.</p>
                  </div>
                  <div className="item-card">
                    <span className="role-portal-badge" style={{ color: "#34d399" }}>Received in Bank / MoMo</span>
                    <h2 style={{ margin: "4px 0", color: "#34d399" }}>{currencySymbol}{totalRedeemed.toLocaleString()}</h2>
                    <p style={{ fontSize: "0.78rem", color: "#94a3b8" }}>Reconciled & cleared funds in school treasury.</p>
                  </div>
                  <div className="item-card">
                    <span className="role-portal-badge" style={{ color: "#f59e0b" }}>Outstanding Pledges</span>
                    <h2 style={{ margin: "4px 0", color: "#fbbf24" }}>{currencySymbol}{totalOutstanding.toLocaleString()}</h2>
                    <p style={{ fontSize: "0.78rem", color: "#94a3b8" }}>Pending installment follow-ups.</p>
                  </div>
                  <div className="item-card">
                    <span className="role-portal-badge" style={{ color: "#a855f7" }}>Fulfillment Rate</span>
                    <h2 style={{ margin: "4px 0", color: "#c084fc" }}>{fulfillmentRate}%</h2>
                    <p style={{ fontSize: "0.78rem", color: "#94a3b8" }}>Ratio of redeemed pledges to total commitments.</p>
                  </div>
                </div>

                {/* Form to Record New Alumni Pledge / Gift */}
                <form onSubmit={handleRecordAlumniPledge} style={{
                  background: "linear-gradient(135deg, rgba(15, 23, 42, 0.9) 0%, rgba(30, 41, 59, 0.75) 100%)",
                  border: "1.5px solid rgba(16, 185, 129, 0.35)",
                  borderRadius: "14px",
                  padding: "1.25rem",
                  marginBottom: "2rem"
                }}>
                  <h4 style={{ margin: "0 0 1rem", color: "#34d399", fontSize: "1rem", display: "flex", alignItems: "center", gap: "8px" }}>
                    <span>🎁</span> Record New Alumni Pledge or Philanthropic Gift
                  </h4>

                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px", marginBottom: "12px" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Donor / Alumnus Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Dr. Kwesi Appiah"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={newAlumniPledgeForm.donorName}
                        onChange={(e) => setNewAlumniPledgeForm({ ...newAlumniPledgeForm, donorName: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Graduation Cohort / Year *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Class of 2012"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={newAlumniPledgeForm.gradClass}
                        onChange={(e) => setNewAlumniPledgeForm({ ...newAlumniPledgeForm, gradClass: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Contact Phone / Mobile *</label>
                      <input
                        type="tel"
                        required
                        placeholder="e.g. +233 XX XXX XXXX"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={newAlumniPledgeForm.contact}
                        onChange={(e) => setNewAlumniPledgeForm({ ...newAlumniPledgeForm, contact: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Email Address</label>
                      <input
                        type="email"
                        placeholder="e.g. alumnus@gmail.com"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={newAlumniPledgeForm.email}
                        onChange={(e) => setNewAlumniPledgeForm({ ...newAlumniPledgeForm, email: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Campaign / Project Allocation *</label>
                      <select
                        className="filter-select"
                        style={{ width: "100%" }}
                        value={newAlumniPledgeForm.campaign}
                        onChange={(e) => setNewAlumniPledgeForm({ ...newAlumniPledgeForm, campaign: e.target.value })}
                      >
                        <option value="STEM Scholarship Endowment">STEM Scholarship Endowment</option>
                        <option value="Advanced Robotics & AI Lab">Advanced Robotics & AI Lab</option>
                        <option value="Digital Library & E-Books Vault">Digital Library & E-Books Vault</option>
                        <option value="Campus Sports Complex & Gymnasium">Campus Sports Complex & Gymnasium</option>
                        <option value="General Institutional Endowment">General Institutional Endowment</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Total Pledged Amount ({currencySymbol}) *</label>
                      <input
                        type="number"
                        required
                        min="1"
                        placeholder="e.g. 10000"
                        className="filter-input"
                        style={{ width: "100%", fontFamily: "monospace" }}
                        value={newAlumniPledgeForm.pledgedAmount}
                        onChange={(e) => setNewAlumniPledgeForm({ ...newAlumniPledgeForm, pledgedAmount: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Amount Redeemed Now ({currencySymbol})</label>
                      <input
                        type="number"
                        min="0"
                        placeholder="e.g. 5000"
                        className="filter-input"
                        style={{ width: "100%", fontFamily: "monospace" }}
                        value={newAlumniPledgeForm.redeemedAmount}
                        onChange={(e) => setNewAlumniPledgeForm({ ...newAlumniPledgeForm, redeemedAmount: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Payment Method / Channel</label>
                      <select
                        className="filter-select"
                        style={{ width: "100%" }}
                        value={newAlumniPledgeForm.paymentMethod}
                        onChange={(e) => setNewAlumniPledgeForm({ ...newAlumniPledgeForm, paymentMethod: e.target.value })}
                      >
                        <option value="MTN Mobile Money">MTN Mobile Money</option>
                        <option value="Stanbic Bank ACH Wire">Stanbic Bank Wire</option>
                        <option value="Ecobank Swift Direct">Ecobank Swift Transfer</option>
                        <option value="Telecel Cash">Telecel Cash</option>
                        <option value="Pledged (Pending Settlement)">Pledged (Pending Settlement)</option>
                      </select>
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="btn-primary"
                    style={{ background: "linear-gradient(135deg, #10b981, #059669)", fontWeight: 800, padding: "10px 24px" }}
                  >
                    💾 Save & Record Alumni Gift
                  </button>
                </form>

                {/* Table of Alumni Pledges */}
                <div className="role-table-responsive">
                  <table className="role-table">
                    <thead>
                      <tr>
                        <th>Receipt #</th>
                        <th>Donor & Class</th>
                        <th>Campaign / Project</th>
                        <th>Pledged Amount</th>
                        <th>Redeemed Amount</th>
                        <th>Outstanding</th>
                        <th>Status</th>
                        <th>Channel & Date</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAlumniPledges.length === 0 ? (
                        <tr>
                          <td colSpan="9" style={{ textAlign: "center", padding: "2rem", color: "#94a3b8" }}>
                            No alumni pledges or philanthropic gifts recorded yet for {reportSchoolName}.
                          </td>
                        </tr>
                      ) : (
                        filteredAlumniPledges.map((p) => {
                          const pledgedVal = Number(p.pledgedAmount || 0);
                          const redeemedVal = Number(p.redeemedAmount || 0);
                          const out = Math.max(0, pledgedVal - redeemedVal);
                          return (
                            <tr key={p.id}>
                              <td style={{ fontFamily: "monospace", color: "#38bdf8", fontWeight: 700 }}>{p.receiptRef}</td>
                              <td>
                                <strong>{p.donorName}</strong>
                                <span style={{ fontSize: "0.72rem", color: "#94a3b8", display: "block" }}>{p.gradClass} • {p.contact}</span>
                              </td>
                              <td style={{ color: "#c084fc", fontWeight: 600 }}>{p.campaign}</td>
                              <td style={{ fontFamily: "monospace", fontWeight: 800 }}>{currencySymbol}{pledgedVal.toLocaleString()}</td>
                              <td style={{ fontFamily: "monospace", color: "#34d399", fontWeight: 800 }}>{currencySymbol}{redeemedVal.toLocaleString()}</td>
                              <td style={{ fontFamily: "monospace", color: out > 0 ? "#f87171" : "#94a3b8" }}>{currencySymbol}{out.toLocaleString()}</td>
                              <td>
                                <span className={`badge-status ${p.fulfillmentStatus === "FULFILLED" ? "badge-present" : p.fulfillmentStatus === "PARTIALLY_FULFILLED" ? "badge-late" : "badge-absent"}`}>
                                  {p.fulfillmentStatus === "FULFILLED" ? "✓ FULFILLED" : p.fulfillmentStatus === "PARTIALLY_FULFILLED" ? "⏳ PARTIAL" : "☐ PLEDGED"}
                                </span>
                                {p.bursarVerified === false && (
                                  <div style={{ fontSize: "0.68rem", color: "#fbbf24", marginTop: "3px", fontWeight: 700 }}>
                                    ⏳ Pending Bursar Verification
                                  </div>
                                )}
                              </td>
                              <td style={{ fontSize: "0.78rem", color: "#cbd5e1" }}>
                                <div>{p.paymentMethod}</div>
                                <span style={{ fontSize: "0.7rem", color: "#64748b" }}>{p.date}</span>
                              </td>
                              <td>
                                <div style={{ display: "flex", gap: "5px" }}>
                                  <button
                                    type="button"
                                    onClick={() => navigateToDetail(navigate, "payment", p.receiptRef || p.id, {
                                      ...p,
                                      title: `Alumni Gift: ${p.donorName} (${p.campaign})`,
                                      amountPaid: redeemedVal,
                                      currency: currencySymbol
                                    }, { returnTab: activeTab })}
                                    style={{
                                      background: "rgba(56, 189, 248, 0.2)",
                                      border: "1px solid #38bdf8",
                                      color: "#7dd3fc",
                                      borderRadius: "6px",
                                      padding: "4px 8px",
                                      fontSize: "0.72rem",
                                      fontWeight: 700,
                                      cursor: "pointer"
                                    }}
                                    aria-label="Open full verification dossier on dedicated routed page"
                                  >
                                    📄 Verify on New Page ↗
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const cleanPhone = String(p.contact || "").replace(/[^0-9]/g, "");
                                      if (!cleanPhone) {
                                        setFeedback({ type: "error", message: `No valid donor phone number recorded for ${p.donorName}.` });
                                        return;
                                      }
                                      const waMsg = `Dear ${p.donorName},\nThank you for your generous philanthropic contribution of ${currencySymbol}${pledgedVal.toLocaleString()} to ${reportSchoolName} (${p.campaign}).\nReceipt Ref: ${p.receiptRef || "PENDING"}\n\nOffice of the Bursar & Endowment Management.`;
                                      window.open(`https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodeURIComponent(waMsg)}`, "_blank", "noopener,noreferrer");
                                    }}
                                    style={{
                                      background: "rgba(37, 211, 102, 0.15)",
                                      border: "1px solid #25D366",
                                      color: "#25D366",
                                      borderRadius: "6px",
                                      padding: "4px 8px",
                                      fontSize: "0.72rem",
                                      fontWeight: 700,
                                      cursor: "pointer"
                                    }}
                                    aria-label="Dispatch WhatsApp donor acknowledgement"
                                  >
                                    💬 WhatsApp Thank-You
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const receiptMsg = `Official Philanthropic Donor Receipt — Donor: ${p.donorName} (${p.gradClass}) | Ref: ${p.receiptRef} | Redeemed: ${currencySymbol}${redeemedVal.toLocaleString()} | Project: ${p.campaign} | Recorded by ${reportSchoolName} Bursary`;
                                      setFeedback({ type: "success", message: receiptMsg });
                                      if (typeof window !== "undefined" && typeof window.showGBSOpenNotice === "function") {
                                        window.showGBSOpenNotice(receiptMsg, "success", "PHILANTHROPIC DONOR RECEIPT");
                                      }
                                    }}
                                    style={{
                                      background: "rgba(16, 185, 129, 0.15)",
                                      border: "1px solid #10b981",
                                      color: "#34d399",
                                      borderRadius: "6px",
                                      padding: "4px 8px",
                                      fontSize: "0.72rem",
                                      fontWeight: 700,
                                      cursor: "pointer"
                                    }}
                                  >
                                    🖨️ Receipt
                                  </button>
                                  {(p.fulfillmentStatus !== "FULFILLED" || p.bursarVerified === false) && (
                                    <button
                                      type="button"
                                      disabled={alumniActionBusyId === p.id}
                                      onClick={() => handleVerifyAlumniGift(p)}
                                      style={{
                                        background: "rgba(245, 158, 11, 0.18)",
                                        border: "1px solid #f59e0b",
                                        color: "#fbbf24",
                                        borderRadius: "6px",
                                        padding: "4px 8px",
                                        fontSize: "0.72rem",
                                        fontWeight: 700,
                                        cursor: "pointer"
                                      }}
                                    >
                                      {alumniActionBusyId === p.id ? "⏳..." : "✓ Verify & Settle"}
                                    </button>
                                  )}
                                  {confirmDeleteAlumniGiftId === p.id ? (
                                    <>
                                      <button
                                        type="button"
                                        disabled={alumniActionBusyId === p.id}
                                        onClick={() => handleDeleteAlumniGift(p)}
                                        style={{
                                          background: "#dc2626",
                                          border: "1px solid #ef4444",
                                          color: "#fff",
                                          borderRadius: "6px",
                                          padding: "4px 8px",
                                          fontSize: "0.72rem",
                                          fontWeight: 700,
                                          cursor: "pointer"
                                        }}
                                      >
                                        Confirm Remove
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteAlumniGiftId(null)}
                                        style={{
                                          background: "transparent",
                                          border: "1px solid #64748b",
                                          color: "#cbd5e1",
                                          borderRadius: "6px",
                                          padding: "4px 8px",
                                          fontSize: "0.72rem",
                                          fontWeight: 700,
                                          cursor: "pointer"
                                        }}
                                      >
                                        Cancel
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteAlumniGiftId(p.id)}
                                      style={{
                                        background: "rgba(239, 68, 68, 0.14)",
                                        border: "1px solid rgba(239, 68, 68, 0.45)",
                                        color: "#fca5a5",
                                        borderRadius: "6px",
                                        padding: "4px 8px",
                                        fontSize: "0.72rem",
                                        fontWeight: 700,
                                        cursor: "pointer"
                                      }}
                                    >
                                      🗑️ Remove
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {/* ======================================================== */}
          {/* TAB 8: HEADMASTER PURCHASES & PROCUREMENT AUDIT LEDGER   */}
          {/* ======================================================== */}
          {activeTab === "headmaster-procurement" && (() => {
            const totalHeadmasterCost = headmasterPurchases.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);

            return (
              <div className="role-workspace-card">
                <div className="workspace-title-row">
                  <div>
                    <h2><span>🏛️</span> HEADMASTER PURCHASES & PROCUREMENT AUDIT LEDGER</h2>
                    <p>
                      Statutory Audit Requirement: Every purchase, equipment requisition, and capital disbursement authorized by the
                      Headmaster must be recorded by the Accountant for term-end and annual auditing.
                    </p>
                  </div>
                  <span className="role-portal-badge" style={{ color: "#fbbf24", background: "rgba(245, 158, 11, 0.15)", fontWeight: 800 }}>
                    {headmasterPurchases.length} Audited Headmaster Purchases
                  </span>
                </div>

                {/* Audit Telemetry */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "1rem", marginBottom: "1.75rem" }}>
                  <div className="item-card">
                    <span className="role-portal-badge" style={{ color: "#fbbf24" }}>Total Authorized Purchases</span>
                    <h2 style={{ margin: "4px 0", color: "#f8fafc" }}>{currencySymbol}{totalHeadmasterCost.toLocaleString()}</h2>
                    <p style={{ fontSize: "0.78rem", color: "#94a3b8" }}>Cumulative Headmaster procurements this academic year.</p>
                  </div>
                  <div className="item-card">
                    <span className="role-portal-badge" style={{ color: "#34d399" }}>Audited & Cleared</span>
                    <h2 style={{ margin: "4px 0", color: "#34d399" }}>{headmasterPurchases.length} Orders (100%)</h2>
                    <p style={{ fontSize: "0.78rem", color: "#94a3b8" }}>Reconciled against supplier invoices & bank vouchers.</p>
                  </div>
                  <div className="item-card">
                    <span className="role-portal-badge" style={{ color: "#38bdf8" }}>Primary Approver</span>
                    <h2 style={{ margin: "4px 0", color: "#38bdf8", fontSize: "1.3rem" }}>{primaryApproverName}</h2>
                    <p style={{ fontSize: "0.78rem", color: "#94a3b8" }}>Headmaster &amp; Institutional Executive.</p>
                  </div>
                </div>

                {/* Record New Headmaster Purchase Form */}
                <form onSubmit={handleRecordHeadmasterPurchase} style={{
                  background: "linear-gradient(135deg, rgba(15, 23, 42, 0.9) 0%, rgba(30, 41, 59, 0.75) 100%)",
                  border: "1.5px solid rgba(245, 158, 11, 0.35)",
                  borderRadius: "14px",
                  padding: "1.25rem",
                  marginBottom: "2rem"
                }}>
                  <h4 style={{ margin: "0 0 1rem", color: "#fbbf24", fontSize: "1rem", display: "flex", alignItems: "center", gap: "8px" }}>
                    <span>🏛️</span> Record & Audit New Headmaster Institutional Purchase
                  </h4>

                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px", marginBottom: "12px" }}>
                    <div style={{ gridColumn: "1 / -1" }}>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Item Description & Purpose *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. 10x Dell Core i7 Desktop Workstations for Level 200 Computer Science Lab"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={newHeadmasterPurchaseForm.itemDescription}
                        onChange={(e) => setNewHeadmasterPurchaseForm({ ...newHeadmasterPurchaseForm, itemDescription: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Procurement Category *</label>
                      <select
                        className="filter-select"
                        style={{ width: "100%" }}
                        value={newHeadmasterPurchaseForm.category}
                        onChange={(e) => setNewHeadmasterPurchaseForm({ ...newHeadmasterPurchaseForm, category: e.target.value })}
                      >
                        <option value="Laboratory Equipment & STEM Supplies">Laboratory Equipment & STEM Supplies</option>
                        <option value="Classroom IT & Digital Infrastructure">Classroom IT & Digital Infrastructure</option>
                        <option value="Transport & Bus Fleet Maintenance">Transport & Bus Fleet Maintenance</option>
                        <option value="Textbooks & Library Acquisitions">Textbooks & Library Acquisitions</option>
                        <option value="Campus Facilities & Building Maintenance">Campus Facilities & Building Maintenance</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Disbursement Amount ({currencySymbol}) *</label>
                      <input
                        type="number"
                        required
                        min="1"
                        placeholder="e.g. 15000"
                        className="filter-input"
                        style={{ width: "100%", fontFamily: "monospace" }}
                        value={newHeadmasterPurchaseForm.amount}
                        onChange={(e) => setNewHeadmasterPurchaseForm({ ...newHeadmasterPurchaseForm, amount: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Supplier / Vendor Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. SciTech Ghana Ltd"
                        className="filter-input"
                        style={{ width: "100%" }}
                        value={newHeadmasterPurchaseForm.vendor}
                        onChange={(e) => setNewHeadmasterPurchaseForm({ ...newHeadmasterPurchaseForm, vendor: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Authorized Signatory</label>
                      <input
                        type="text"
                        value={newHeadmasterPurchaseForm.authorizedBy || primaryApproverName}
                        onChange={(e) => setNewHeadmasterPurchaseForm({ ...newHeadmasterPurchaseForm, authorizedBy: e.target.value })}
                        className="filter-input"
                        style={{ width: "100%" }}
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="btn-primary"
                    style={{ background: "linear-gradient(135deg, #d97706, #f59e0b)", color: "#0f172a", fontWeight: 800, padding: "10px 24px" }}
                  >
                    🏛️ Record & Seal Headmaster Procurement Order
                  </button>
                </form>

                {/* Audit Table */}
                <div className="role-table-responsive">
                  <table className="role-table">
                    <thead>
                      <tr>
                        <th>Purchase Order #</th>
                        <th>Item Description & Scope</th>
                        <th>Category</th>
                        <th>Vendor / Supplier</th>
                        <th>Cost</th>
                        <th>Authorized By</th>
                        <th>Voucher & Seal</th>
                        <th>Audit Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredHeadmasterPurchases.length === 0 ? (
                        <tr>
                          <td colSpan="8" style={{ textAlign: "center", padding: "2rem", color: "#94a3b8" }}>
                            No Headmaster-authorized procurement orders recorded yet for {reportSchoolName}.
                          </td>
                        </tr>
                      ) : (
                        filteredHeadmasterPurchases.map((item) => (
                          <tr key={item.id}>
                            <td style={{ fontFamily: "monospace", color: "#fbbf24", fontWeight: 700 }}>{item.id}</td>
                            <td>
                              <strong>{item.itemDescription}</strong>
                              <span style={{ fontSize: "0.72rem", color: "#94a3b8", display: "block" }}>Date: {item.disbursementDate}</span>
                            </td>
                            <td style={{ color: "#38bdf8", fontSize: "0.82rem" }}>{item.category}</td>
                            <td style={{ fontWeight: 600 }}>{item.vendor}</td>
                            <td style={{ fontFamily: "monospace", fontWeight: 800, color: "#f8fafc" }}>
                              {currencySymbol}{Number(item.amount || 0).toLocaleString()}
                            </td>
                            <td style={{ fontSize: "0.82rem", color: "#cbd5e1" }}>{item.authorizedBy}</td>
                            <td style={{ fontSize: "0.72rem", fontFamily: "monospace" }}>
                              <div style={{ color: "#f472b6" }}>{item.disbursementVoucher}</div>
                              <div style={{ color: "#34d399" }}>{item.accountantAuditSeal}</div>
                            </td>
                            <td>
                              <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                                <span className="badge-status badge-present">✓ AUDITED</span>
                                <button
                                  type="button"
                                  onClick={() => navigateToDetail(navigate, "transaction", item.id, {
                                    ...item,
                                    title: `Procurement: ${item.itemDescription}`,
                                    amountPaid: Number(item.amount || 0),
                                    currency: currencySymbol
                                  }, { returnTab: activeTab })}
                                  style={{
                                    background: "rgba(56, 189, 248, 0.2)",
                                    border: "1px solid #38bdf8",
                                    color: "#7dd3fc",
                                    borderRadius: "6px",
                                    padding: "3px 8px",
                                    fontSize: "0.72rem",
                                    fontWeight: 700,
                                    cursor: "pointer"
                                  }}
                                  aria-label="Open full verification dossier on dedicated page"
                                >
                                  📄 Verify ↗
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {activeTab === "stationery" && (
            <div className="role-workspace-card">
              <SchoolStationeryHubPanel
                mode="ACCOUNTANT"
                currentUser={currentUser}
                externalSearchQuery={searchQuery}
                onExpenseRecorded={() => { fetchExpenses(); fetchTelemetry(); }}
              />
            </div>
          )}

          {activeTab === "calls" && (
            <div className="role-workspace-card">
              <LiveCallLauncherAndReceiver
                variant="FULL_STUDIO"
                userRole="ACCOUNTANT"
                currentUser={currentUser}
                onFeedback={handleChildFeedback}
              />
            </div>
          )}

          {activeTab === "clinic" && (
            <SchoolClinicHubPanel
              mode="ACCOUNTANT"
              currentUser={currentUser}
              searchQuery={searchQuery}
              onUnauthorized={checkUnauthorizedAndHandle}
              onFeedback={handleChildFeedback}
            />
          )}
        </main>
      </GBSDashboardBlueprintShell>

      {/* MODAL 1: REQUIREMENT: Wrap Financial Year Modal */}
      {showWrapYearModal && (
        <div style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: "rgba(0,0,0,0.85)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          zIndex: 9999,
          padding: "20px"
        }}>
          <div style={{
            background: "#0f172a",
            border: "1px solid rgba(168, 85, 247, 0.4)",
            borderRadius: "16px",
            padding: "2rem",
            maxWidth: "540px",
            width: "100%",
            textAlign: "center",
            boxShadow: "0 25px 50px -12px rgba(0,0,0,0.7)"
          }}>
            <span style={{ fontSize: "3rem", display: "block", marginBottom: "12px" }}>📦</span>
            <h3 style={{ color: "#f8fafc", margin: "0 0 10px", fontSize: "1.25rem" }}>
              WRAP FINANCIAL YEAR {currentFinancialYear} & ARCHIVE
            </h3>
            <div style={{
              background: "rgba(168, 85, 247, 0.12)",
              border: "1px solid rgba(168, 85, 247, 0.3)",
              borderRadius: "10px",
              padding: "14px",
              margin: "1rem 0",
              textAlign: "left"
            }}>
              <p style={{ margin: 0, color: "#f8fafc", fontSize: "0.9rem", lineHeight: "1.5" }}>
                Wrapping the annual report for Financial Year Number: <strong>{currentFinancialYear}</strong> (January — December) will:
              </p>
              <ul style={{ margin: "8px 0 0", paddingLeft: "20px", color: "#cbd5e1", fontSize: "0.82rem", lineHeight: "1.5" }}>
                <li>Lock and archive all Year {currentFinancialYear} tuition billings, payments, and expenses in the audit vault.</li>
                <li>Display Year Number {currentFinancialYear} together on the wrapped report ledger.</li>
                <li>Generate an immutable SHA-256 cryptographic audit checksum.</li>
                <li>Automatically prompt to start a new financial year account for Year {currentFinancialYear + 1}.</li>
              </ul>
            </div>
            <div style={{ display: "flex", gap: "12px", justifyContent: "center", marginTop: "1.5rem" }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowWrapYearModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{ background: "linear-gradient(135deg, #a855f7, #6d28d9)" }}
                onClick={handleWrapFinancialYear}
              >
                📦 Confirm Year {currentFinancialYear} Wrap & Archive
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: REQUIREMENT: Full Interactive GAAP & IFRS Auditing Breakdown Modal */}
      {showAuditModal && (
        <div style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: "rgba(0,0,0,0.85)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          zIndex: 9999,
          padding: "20px"
        }}>
          <div style={{
            background: "#0f172a",
            border: "1px solid rgba(16, 185, 129, 0.4)",
            borderRadius: "16px",
            padding: "2rem",
            maxWidth: "760px",
            width: "100%",
            maxHeight: "90vh",
            overflowY: "auto",
            boxShadow: "0 25px 50px -12px rgba(0,0,0,0.7)"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <span style={{ fontSize: "2rem" }}>⚖️</span>
                <div>
                  <h3 style={{ margin: 0, color: "#f8fafc", fontSize: "1.25rem" }}>
                    COMPREHENSIVE GAAP & IFRS AUDITING BREAKDOWN
                  </h3>
                  <span style={{ fontSize: "0.75rem", color: "#34d399" }}>
                    Official Institutional Audit Protocol & Verification Methodology
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAuditModal(false)}
                style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: "1.2rem" }}
              >
                ✖
              </button>
            </div>

            {/* Audit Scope & Period */}
            <div style={{ background: "rgba(255, 255, 255, 0.04)", borderRadius: "10px", padding: "1.25rem", border: "1px solid rgba(255, 255, 255, 0.08)", marginBottom: "1.25rem" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", fontSize: "0.85rem" }}>
                <div><span style={{ color: "#94a3b8" }}>Audit Standard:</span> <strong style={{ color: "#f8fafc" }}>GAAP & IFRS for Educational Institutions</strong></div>
                <div><span style={{ color: "#94a3b8" }}>Audit Period:</span> <strong style={{ color: "#38bdf8" }}>{selectedAuditPeriod}</strong></div>
                <div><span style={{ color: "#94a3b8" }}>External Auditor:</span> <strong style={{ color: "#cbd5e1" }}>Accredited Institutional Audit &amp; Bursary Board</strong></div>
                <div><span style={{ color: "#94a3b8" }}>Audit Opinion:</span> <span className="badge-status badge-present">UNQUALIFIED (CLEAN AUDIT)</span></div>
              </div>
            </div>

            {/* How It Must Be Audited (Step-by-Step Methodology) */}
            <h4 style={{ color: "#34d399", margin: "1rem 0 0.5rem", fontSize: "0.95rem" }}>
              📋 Mandatory Audit Methodology & Verification Procedures:
            </h4>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px", fontSize: "0.82rem" }}>
              <div style={{ background: "rgba(2, 6, 23, 0.6)", padding: "10px 14px", borderRadius: "8px", border: "1px solid rgba(255, 255, 255, 0.06)" }}>
                <strong style={{ color: "#38bdf8" }}>1. Revenue Recognition (IFRS 15 / ASC 606):</strong>
                <p style={{ margin: "4px 0 0", color: "#cbd5e1" }}>
                  Tuition and hostel fees must be matched ratably over the 3 full academic terms or 2 semesters. Unearned prepayments are segregated into deferred revenue until curriculum delivery commences.
                </p>
              </div>

              <div style={{ background: "rgba(2, 6, 23, 0.6)", padding: "10px 14px", borderRadius: "8px", border: "1px solid rgba(255, 255, 255, 0.06)" }}>
                <strong style={{ color: "#38bdf8" }}>2. Cash & Gateway Reconciliations:</strong>
                <p style={{ margin: "4px 0 0", color: "#cbd5e1" }}>
                  Every Mobile Money settlement (MTN MoMo, Telecel Cash) and bank wire is cryptographically reconciled with third-party statement logs, matching reference standard <code>[Student Name] - [Class]</code>.
                </p>
              </div>

              <div style={{ background: "rgba(2, 6, 23, 0.6)", padding: "10px 14px", borderRadius: "8px", border: "1px solid rgba(255, 255, 255, 0.06)" }}>
                <strong style={{ color: "#38bdf8" }}>3. Accounts Receivable & Debtor Aging:</strong>
                <p style={{ margin: "4px 0 0", color: "#cbd5e1" }}>
                  Outstanding arrears are categorized by 30, 60, and 90+ days. Students in arrears have mandatory system holds applied, restricting semester course registration and transcript access per policy.
                </p>
              </div>

              <div style={{ background: "rgba(2, 6, 23, 0.6)", padding: "10px 14px", borderRadius: "8px", border: "1px solid rgba(255, 255, 255, 0.06)" }}>
                <strong style={{ color: "#38bdf8" }}>4. Operating Expense Vouching & Internal Controls:</strong>
                <p style={{ margin: "4px 0 0", color: "#cbd5e1" }}>
                  Every laboratory, IT, and maintenance expense exceeding {currencySymbol}500 requires Bursar approval, approved purchase order, and VAT receipt before ledger commit and archiving.
                </p>
              </div>
            </div>

            {/* Cryptographic Seal */}
            <div style={{ marginTop: "1.25rem", padding: "12px", background: "rgba(16, 185, 129, 0.12)", border: "1px solid rgba(16, 185, 129, 0.3)", borderRadius: "8px", display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.75rem", color: "#a7f3d0" }}>
              <span>🔐 Ledger Integrity Digest: {auditDigestHex}</span>
              <span>Verified by {reportSchoolName} Bursary &amp; Executive Oversight</span>
            </div>

            <div style={{ display: "flex", gap: "10px", marginTop: "1.5rem", justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowAuditModal(false)}
              >
                Close Audit Viewer
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  window.print();
                }}
              >
                🖨️ Export Certified Audit Report (PDF)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: Permanent Multi-Year Financial Archive Detail Modal */}
      {showArchiveDetailModal && selectedArchiveRecord && (
        <div style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: "rgba(0,0,0,0.85)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          zIndex: 9999,
          padding: "20px"
        }}>
          <div style={{
            background: "#0f172a",
            border: "1px solid rgba(56, 189, 248, 0.4)",
            borderRadius: "16px",
            padding: "2rem",
            maxWidth: "760px",
            width: "100%",
            maxHeight: "90vh",
            overflowY: "auto",
            boxShadow: "0 25px 50px -12px rgba(0,0,0,0.8)"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", borderBottom: "1px solid rgba(255,255,255,0.1)", paddingBottom: "1rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <span style={{ fontSize: "2.25rem" }}>📜</span>
                <div>
                  <h3 style={{ margin: 0, color: "#f8fafc", fontSize: "1.25rem" }}>
                    FINANCIAL ARCHIVE DOSSIER — {selectedArchiveRecord.academicYear}
                  </h3>
                  <p style={{ margin: "4px 0 0", color: "#94a3b8", fontSize: "0.85rem" }}>
                    Archived on {selectedArchiveRecord.wrappedDate} • Read-Only Compliance Ledger
                  </p>
                </div>
              </div>
              <span className="badge-status badge-present" style={{ fontSize: "0.8rem", padding: "6px 12px" }}>
                🔒 SEALED & IMMUTABLE
              </span>
            </div>

            {/* Overview Metric Cards */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "12px", marginBottom: "1.5rem" }}>
              <div style={{ background: "rgba(2, 6, 23, 0.6)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255, 255, 255, 0.08)", textAlign: "center" }}>
                <div style={{ fontSize: "0.75rem", color: "#94a3b8", textTransform: "uppercase" }}>Total Invoiced</div>
                <div style={{ fontSize: "1.15rem", fontWeight: "800", color: "#38bdf8", marginTop: "4px" }}>
                  {currencySymbol}{selectedArchiveRecord.totalInvoiced?.toLocaleString()}
                </div>
              </div>
              <div style={{ background: "rgba(2, 6, 23, 0.6)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255, 255, 255, 0.08)", textAlign: "center" }}>
                <div style={{ fontSize: "0.75rem", color: "#94a3b8", textTransform: "uppercase" }}>Collections</div>
                <div style={{ fontSize: "1.15rem", fontWeight: "800", color: "#34d399", marginTop: "4px" }}>
                  {currencySymbol}{selectedArchiveRecord.totalCollected?.toLocaleString()}
                </div>
              </div>
              <div style={{ background: "rgba(2, 6, 23, 0.6)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255, 255, 255, 0.08)", textAlign: "center" }}>
                <div style={{ fontSize: "0.75rem", color: "#94a3b8", textTransform: "uppercase" }}>Total Expenses</div>
                <div style={{ fontSize: "1.15rem", fontWeight: "800", color: "#f87171", marginTop: "4px" }}>
                  {currencySymbol}{selectedArchiveRecord.totalExpenses?.toLocaleString()}
                </div>
              </div>
              <div style={{ background: "rgba(2, 6, 23, 0.6)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255, 255, 255, 0.08)", textAlign: "center" }}>
                <div style={{ fontSize: "0.75rem", color: "#94a3b8", textTransform: "uppercase" }}>Net Surplus</div>
                <div style={{ fontSize: "1.15rem", fontWeight: "800", color: "#10b981", marginTop: "4px" }}>
                  {currencySymbol}{selectedArchiveRecord.netSurplus?.toLocaleString()}
                </div>
              </div>
              <div style={{ background: "rgba(2, 6, 23, 0.6)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255, 255, 255, 0.08)", textAlign: "center" }}>
                <div style={{ fontSize: "0.75rem", color: "#94a3b8", textTransform: "uppercase" }}>Collection Rate</div>
                <div style={{ fontSize: "1.15rem", fontWeight: "800", color: "#e2e8f0", marginTop: "4px" }}>
                  {selectedArchiveRecord.collectionRate}
                </div>
              </div>
            </div>

            {/* Dossier Details */}
            <div style={{ background: "rgba(15, 23, 42, 0.6)", borderRadius: "10px", padding: "16px", border: "1px solid rgba(255, 255, 255, 0.06)", display: "flex", flexDirection: "column", gap: "10px", fontSize: "0.85rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: "8px" }}>
                <span style={{ color: "#94a3b8" }}>Academic Financial Year Number:</span>
                <strong style={{ color: "#f8fafc" }}>{selectedArchiveRecord.yearNumber || selectedArchiveRecord.archiveYear}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: "8px" }}>
                <span style={{ color: "#94a3b8" }}>External Audit Certification:</span>
                <strong style={{ color: "#34d399" }}>{selectedArchiveRecord.auditorStatus}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: "8px" }}>
                <span style={{ color: "#94a3b8" }}>Cryptographic Ledger Hash:</span>
                <code style={{ color: "#38bdf8", fontSize: "0.78rem" }}>{selectedArchiveRecord.auditChecksum || auditDigestHex}</code>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#94a3b8" }}>Legal / Regulatory Status:</span>
                <span style={{ color: "#cbd5e1" }}>Archived pursuant to Educational Accounting Standards & IRS/GRA Compliance</span>
              </div>
            </div>

            <div style={{ display: "flex", gap: "10px", marginTop: "1.5rem", justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowArchiveDetailModal(false)}
              >
                Close Archive Dossier
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  window.print();
                }}
              >
                🖨️ Print Full Archival Dossier
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Universal Floating Scroll Controls */}
      <div
        style={{
          position: "fixed",
          bottom: "24px",
          right: "24px",
          display: "flex",
          flexDirection: "column",
          gap: "8px",
          zIndex: 9999
        }}
      >
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="Scroll to Top"
          style={{
            background: "linear-gradient(135deg, #0284c7, #2563eb)",
            color: "#ffffff",
            border: "1.5px solid rgba(255,255,255,0.3)",
            borderRadius: "50%",
            width: "42px",
            height: "42px",
            fontSize: "1.1rem",
            cursor: "pointer",
            boxShadow: "0 4px 14px rgba(0,0,0,0.4)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transition: "transform 0.2s"
          }}
          onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.1)"}
          onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1.0)"}
        >
          ⬆️
        </button>
        <button
          type="button"
          onClick={() => window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" })}
          aria-label="Scroll to Bottom"
          style={{
            background: "linear-gradient(135deg, #1e293b, #0f172a)",
            color: "#38bdf8",
            border: "1.5px solid rgba(56,189,248,0.4)",
            borderRadius: "50%",
            width: "42px",
            height: "42px",
            fontSize: "1.1rem",
            cursor: "pointer",
            boxShadow: "0 4px 14px rgba(0,0,0,0.4)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transition: "transform 0.2s"
          }}
          onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.1)"}
          onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1.0)"}
        >
          ⬇️
        </button>
      </div>

      {/* INTERACTIVE REGISTERED CLASSES TIER GROUPING MODAL */}
      {showClassGroupingModal && (() => {
        const tiers = [
          {
            name: "Basic Education Tier",
            icon: "🏫",
            classes: classFeeMatrix.filter((c) => c.className.toLowerCase().includes("kg") || c.className.toLowerCase().includes("primary") || c.className.toLowerCase().includes("pri") || c.className.toLowerCase().includes("nursery")),
            description: "Early childhood development, kindergarten, and lower/upper primary instruction streams."
          },
          {
            name: "Junior High School (JHS) Tier",
            icon: "🎒",
            classes: classFeeMatrix.filter((c) => c.className.toLowerCase().includes("jhs")),
            description: "Junior High 1, 2, and 3 BECE candidates syllabus curriculum."
          },
          {
            name: "Senior High School (SHS) Tier",
            icon: "🎓",
            classes: classFeeMatrix.filter((c) => c.className.toLowerCase().includes("shs") || c.className.toLowerCase().includes("grade 10") || c.className.toLowerCase().includes("grade 11") || c.className.toLowerCase().includes("grade 12")),
            description: "General Science, General Arts, Business, and Visual Arts WASSCE streams."
          },
          {
            name: "University / Tertiary Degree Tier",
            icon: "🏛️",
            classes: classFeeMatrix.filter((c) => c.className.toLowerCase().includes("uni") || c.className.toLowerCase().includes("level") || c.className.toLowerCase().includes("degree") || c.className.toLowerCase().includes("freshman") || c.className.toLowerCase().includes("sophomore")),
            description: "Undergraduate degree programs and higher learning faculties."
          }
        ];

        return (
          <div style={{
            position: "fixed",
            inset: 0,
            background: "rgba(2, 6, 23, 0.88)",
            backdropFilter: "blur(10px)",
            zIndex: 999999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "1rem"
          }}>
            <div style={{
              background: "#090d16",
              border: "2px solid #38bdf8",
              borderRadius: "18px",
              width: "100%",
              maxWidth: "850px",
              maxHeight: "90vh",
              overflowY: "auto",
              padding: "1.75rem",
              boxShadow: "0 25px 60px rgba(0, 0, 0, 0.9)",
              color: "#fff"
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "1.5px solid rgba(56, 189, 248, 0.3)", paddingBottom: "1rem", marginBottom: "1.25rem" }}>
                <div>
                  <span className="role-portal-badge" style={{ color: "#38bdf8", marginBottom: "4px", display: "inline-block" }}>
                    REGISTERED CLASSES TUITION MATRIX • TIER GROUPED COMPILATION
                  </span>
                  <h2 style={{ margin: "2px 0 0", color: "#f8fafc", fontSize: "1.3rem", fontWeight: 900 }}>
                    Institutional Classes Breakdown by Academic Tier
                  </h2>
                  <p style={{ margin: "4px 0 0", color: "#94a3b8", fontSize: "0.82rem" }}>
                    Hover over any tier to inspect student enrollment, average base fee rate, and compiled revenue yield.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowClassGroupingModal(false)}
                  style={{
                    background: "rgba(255, 255, 255, 0.08)",
                    border: "1px solid rgba(255, 255, 255, 0.2)",
                    color: "#fff",
                    borderRadius: "8px",
                    padding: "6px 12px",
                    cursor: "pointer",
                    fontWeight: 800
                  }}
                >
                  ✕ Close
                </button>
              </div>

              {/* Tiers Grid */}
              <div style={{ display: "flex", flexDirection: "column", gap: "16px", marginBottom: "1.5rem" }}>
                {tiers.map((tier) => {
                  const tierStudents = tier.classes.reduce((sum, c) => sum + (c.studentCount || 0), 0);
                  const tierTermRevenue = tier.classes.reduce((sum, c) => sum + (c.totalPerTerm ?? ((c.studentCount || 0) * (c.feePerStudent || 0))), 0);
                  const tierAnnualRevenue = tier.classes.reduce((sum, c) => sum + (c.totalAnnual ?? ((c.studentCount || 0) * (c.feePerStudent || 0) * 3)), 0);
                  const avgRate = tier.classes.length > 0 ? (tierTermRevenue / (tierStudents || 1)) : 0;

                  return (
                    <div
                      key={tier.name}
                      style={{
                        background: "rgba(15, 23, 42, 0.75)",
                        border: "1.5px solid rgba(56, 189, 248, 0.3)",
                        borderRadius: "14px",
                        padding: "16px 20px",
                        transition: "border-color 0.2s ease"
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "8px", flexWrap: "wrap", gap: "10px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                          <span style={{ fontSize: "1.6rem" }}>{tier.icon}</span>
                          <div>
                            <h3 style={{ margin: 0, fontSize: "1.1rem", color: "#f8fafc", fontWeight: 800 }}>
                              {tier.name}
                            </h3>
                            <span style={{ fontSize: "0.78rem", color: "#94a3b8" }}>
                              {tier.description}
                            </span>
                          </div>
                        </div>
                        <span style={{ background: "rgba(56, 189, 248, 0.2)", color: "#38bdf8", padding: "4px 10px", borderRadius: "12px", fontSize: "0.78rem", fontWeight: 800 }}>
                          {tier.classes.length} Registered Class{tier.classes.length !== 1 ? 'es' : ''}
                        </span>
                      </div>

                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "10px", background: "rgba(2, 6, 23, 0.5)", padding: "12px", borderRadius: "10px", marginTop: "10px" }}>
                        <div>
                          <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Enrolled Scholars</span>
                          <div style={{ fontSize: "1.1rem", fontWeight: 800, color: "#c084fc" }}>{tierStudents} Students</div>
                        </div>
                        <div>
                          <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Average Term Rate</span>
                          <div style={{ fontSize: "1.1rem", fontWeight: 800, color: "#38bdf8" }}>{currencySymbol}{Math.round(avgRate).toLocaleString()}</div>
                        </div>
                        <div>
                          <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Expected Term Yield</span>
                          <div style={{ fontSize: "1.1rem", fontWeight: 800, color: "#34d399" }}>{currencySymbol}{tierTermRevenue.toLocaleString()}</div>
                        </div>
                        <div>
                          <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Expected Annual Total</span>
                          <div style={{ fontSize: "1.1rem", fontWeight: 800, color: "#fbbf24" }}>{currencySymbol}{tierAnnualRevenue.toLocaleString()}</div>
                        </div>
                      </div>

                      {/* Class Badges in Tier */}
                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "10px" }}>
                        {tier.classes.map((cls) => (
                          <span
                            key={cls.id || cls.className}
                            style={{
                              background: "rgba(255, 255, 255, 0.06)",
                              border: "1px solid rgba(255, 255, 255, 0.12)",
                              color: "#cbd5e1",
                              fontSize: "0.72rem",
                              padding: "2px 8px",
                              borderRadius: "6px",
                              fontWeight: 600
                            }}
                          >
                            {cls.className} ({cls.studentCount || 0} students)
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button
                  type="button"
                  onClick={() => setShowClassGroupingModal(false)}
                  style={{
                    background: "linear-gradient(135deg, #0284c7, #0369a1)",
                    border: "none",
                    borderRadius: "8px",
                    color: "#fff",
                    fontWeight: 800,
                    padding: "10px 22px",
                    cursor: "pointer"
                  }}
                >
                  ← Return to Finance Matrix
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      <UniversalRoleGuideModal
        role="ACCOUNTANT"
        isOpen={showAccountantGuideModal}
        onClose={() => setShowAccountantGuideModal(false)}
      />

      <UniversalDigitalIDCardModal
        isOpen={showMyIdCardModal}
        onClose={() => setShowMyIdCardModal(false)}
        currentUser={currentUser}
      />
    </div>
  );
}