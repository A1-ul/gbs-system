import React, { useState, useEffect, useMemo, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import apiClient from "../../../../../api/client/apiClient";
import UniversalRoleGuideModal from "../../../../../components/common/UniversalRoleGuideModal";
import { navigateToDetail } from "../../../../../utils/universalNavigation";
import { getActiveSchoolName, getActiveSchoolLogo } from "../../../../../utils/schoolBranding";
import { isDemoSandboxMode, clearAuthStorage } from "../../../../../utils/tokenStorage";
import { checkDemoEntryLimit, trackDemoEntryCreated } from "../../../../../utils/demoLimitGuard";
import { useDashboardTabSync } from "../../../../../hooks/useDashboardTabSync";
import SchoolClinicHubPanel from "../../../../../components/common/SchoolClinicHubPanel";
import SchoolStationeryHubPanel from "../../../../../components/common/SchoolStationeryHubPanel";
import StaffAttendanceClockWidget from "../../../../../components/common/StaffAttendanceClockWidget";
import LiveCallLauncherAndReceiver from "../../../../../components/common/LiveCallLauncherAndReceiver";
import GBSDashboardBlueprintShell from "../../../../../components/common/GBSDashboardBlueprintShell";
import UniversalDigitalIDCardModal from "../../../../../components/common/UniversalDigitalIDCardModal";
import { getActiveCurrency, syncTenantCurrencyFromServer } from "../../../../../utils/currencyEngine";
import "./StaffDashboard.css";

function readStoredUser() {
  try {
    const parsed = JSON.parse(localStorage.getItem("gbs_user") || "null");
    if (parsed && typeof parsed === "object") return parsed;
  } catch { }
  return { firstName: "Staff", lastName: "Member", role: "STAFF" };
}

export default function StaffDashboard() {
  const navigate = useNavigate();
  const currentUser = useMemo(() => readStoredUser(), []);
  const isDemoTenant = useMemo(() => isDemoSandboxMode(currentUser), [currentUser]);

  const [showStaffGuideModal, setShowStaffGuideModal] = useState(false);
  const [showMyIdCardModal, setShowMyIdCardModal] = useState(false);
  const [activeCurrency, setActiveCurrency] = useState(() => getActiveCurrency());

  const { activeTab, setActiveTab } = useDashboardTabSync("duties", "gbs_staff_active_tab");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [hydrating, setHydrating] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [verifyingAppId, setVerifyingAppId] = useState(null);

  // Operational Duties & Maintenance Tickets State
  const [tasks, setTasks] = useState([]);
  // Admissions Applications State
  const [applications, setApplications] = useState([]);
  // Inventory & Requisitions State
  const [inventoryItems, setInventoryItems] = useState(() => {
    if (!isDemoTenant) return [];
    return [
      { id: 1, item_code: "INV-SCI-101", name: "Grade 11 Chemistry Reagents Set", category: "LAB_SUPPLIES", quantity_on_hand: 28, reorder_level: 10, unit: "KITS", location: "Science Block B - Room 2", status: "IN_STOCK", unit_price: 65.0 },
      { id: 2, item_code: "INV-EXM-204", name: "Official WASSCE Continuous Assessment Answer Booklets", category: "STATIONERY", quantity_on_hand: 450, reorder_level: 100, unit: "PACKS", location: "Central Academic Archives Depot", status: "IN_STOCK", unit_price: 18.5 },
      { id: 3, item_code: "INV-ICT-302", name: "Cat6 Shielded High-Speed Ethernet Cables (50m)", category: "IT_EQUIPMENT", quantity_on_hand: 14, reorder_level: 8, unit: "REELS", location: "Server Room Rack Bay 1", status: "IN_STOCK", unit_price: 85.0 },
      { id: 4, item_code: "INV-MED-401", name: "Campus Infirmary First Aid Emergency Refill Packs", category: "MEDICAL_FIRST_AID", quantity_on_hand: 6, reorder_level: 10, unit: "BOXES", location: "Campus Clinic Dispensary", status: "LOW_STOCK", unit_price: 120.0 },
      { id: 5, item_code: "INV-FAC-505", name: "Heavy-Duty LED Classroom Tube Bulbs (40W)", category: "ELECTRICAL", quantity_on_hand: 32, reorder_level: 15, unit: "UNITS", location: "Facility Workshop Locker", status: "IN_STOCK", unit_price: 14.0 }
    ];
  });
  const [requisitions, setRequisitions] = useState([]);
  const [incidentHistory, setIncidentHistory] = useState([]);

  // Forms
  const [newTicket, setNewTicket] = useState({
    title: "",
    location: "Main Academic Building",
    category: "PLUMBING",
    priority: "HIGH",
    estimatedCost: "",
    description: ""
  });
  const [newRequisitionItem, setNewRequisitionItem] = useState({
    itemName: "",
    quantity: 1,
    department: "FACILITY_OPS",
    urgency: "MEDIUM",
    notes: ""
  });
  const [showReqForm, setShowReqForm] = useState(false);

  const [showNewTaskForm, setShowNewTaskForm] = useState(false);
  const [newTaskInput, setNewTaskInput] = useState({
    title: "",
    category: "DAILY_INSPECTION",
    priority: "HIGH",
    assignedUnit: "Morning Patrol Team",
    location: "Main Gate & Assembly Grounds"
  });

  const [incident, setIncident] = useState({
    title: "",
    severity: "HIGH",
    location: "",
    details: ""
  });

  const [schoolName, setSchoolName] = useState(() => getActiveSchoolName(currentUser));
  const [customSchoolLogo, setCustomSchoolLogo] = useState(() => getActiveSchoolLogo());

  useEffect(() => {
    let mounted = true;
    syncTenantCurrencyFromServer()
      .then((c) => {
        if (mounted && c) {
          setActiveCurrency({
            ...c,
            code: c.currencyCode || c.code || "GHS",
            symbol: c.currencySymbol || c.symbol || "GH₵"
          });
        }
      })
      .catch(() => { });
    const onCur = () => setActiveCurrency(getActiveCurrency());
    window.addEventListener("gbs_currency_changed", onCur);
    return () => {
      mounted = false;
      window.removeEventListener("gbs_currency_changed", onCur);
    };
  }, []);

  useEffect(() => {
    const onVoiceTab = (e) => {
      const nextTab = e?.detail?.tab || e?.detail?.tabId;
      if (nextTab) setActiveTab(nextTab);
    };
    window.addEventListener("gbs_open_dashboard_tab", onVoiceTab);
    window.addEventListener("gbs_guide_switch_tab", onVoiceTab);
    return () => {
      window.removeEventListener("gbs_open_dashboard_tab", onVoiceTab);
      window.removeEventListener("gbs_guide_switch_tab", onVoiceTab);
    };
  }, [setActiveTab]);

  useEffect(() => {
    if (feedback && typeof window !== "undefined" && typeof window.showGBSOpenNotice === "function") {
      const msg = typeof feedback === "string" ? feedback : feedback.message || feedback.text || "";
      const type = (typeof feedback === "object" && feedback.type) || "success";
      if (msg) {
        window.showGBSOpenNotice(msg, type, "STAFF OPERATIONS RESPONSE");
      }
    }
  }, [feedback]);

  useEffect(() => {
    const handleUpdate = () => {
      setSchoolName(getActiveSchoolName(currentUser));
      setCustomSchoolLogo(getActiveSchoolLogo());
    };
    handleUpdate();
    window.addEventListener("gbs_school_name_updated", handleUpdate);
    window.addEventListener("gbs_school_logo_updated", handleUpdate);
    window.addEventListener("gbs_custom_logo_updated", handleUpdate);
    window.addEventListener("gbs_school_branding_updated", handleUpdate);
    window.addEventListener("storage", handleUpdate);
    return () => {
      window.removeEventListener("gbs_school_name_updated", handleUpdate);
      window.removeEventListener("gbs_school_logo_updated", handleUpdate);
      window.removeEventListener("gbs_custom_logo_updated", handleUpdate);
      window.removeEventListener("gbs_school_branding_updated", handleUpdate);
      window.removeEventListener("storage", handleUpdate);
    };
  }, [currentUser]);

  const handleAuthEvictionIf401 = useCallback((err) => {
    if (err?.response?.status === 401) {
      clearAuthStorage();
      navigate("/login/staff", { replace: true });
      return true;
    }
    return false;
  }, [navigate]);

  const hydrateStaffWorkspace = useCallback(async () => {
    setHydrating(true);
    setLoadError(null);
    const results = await Promise.allSettled([
      apiClient.get("/facility/tickets"),
      apiClient.get("/inventory/items"),
      apiClient.get("/inventory/requests"),
      apiClient.get("/admissions"),
      apiClient.get("/communication/messages")
    ]);

    const [ticketsRes, itemsRes, reqsRes, admRes, msgRes] = results;

    for (const r of results) {
      if (r.status === "rejected" && handleAuthEvictionIf401(r.reason)) {
        setHydrating(false);
        return;
      }
    }

    let failedCount = 0;

    if (ticketsRes.status === "fulfilled") {
      const list = ticketsRes.value?.data?.data?.tickets || ticketsRes.value?.data?.data || [];
      if (Array.isArray(list)) setTasks(list);
    } else {
      failedCount += 1;
    }

    if (itemsRes.status === "fulfilled") {
      const payload = itemsRes.value?.data?.data;
      const items = Array.isArray(payload?.records)
        ? payload.records
        : Array.isArray(payload?.items)
          ? payload.items
          : Array.isArray(payload)
            ? payload
            : [];
      if (items.length > 0 || !isDemoTenant) {
        setInventoryItems(items);
      }
    } else {
      failedCount += 1;
    }

    if (reqsRes.status === "fulfilled") {
      const payload = reqsRes.value?.data?.data;
      const list = Array.isArray(payload?.records)
        ? payload.records
        : Array.isArray(payload?.requests)
          ? payload.requests
          : Array.isArray(payload)
            ? payload
            : [];
      setRequisitions(list);
    }

    if (admRes.status === "fulfilled") {
      const apps = admRes.value?.data?.data?.applications || admRes.value?.data?.data || [];
      if (Array.isArray(apps)) setApplications(apps);
    }

    if (msgRes.status === "fulfilled") {
      const rawMsgs = msgRes.value?.data?.data?.messages || msgRes.value?.data?.data || [];
      if (Array.isArray(rawMsgs)) {
        const incidents = rawMsgs.filter((m) =>
          String(m?.content || m?.body || "").includes("CAMPUS INCIDENT REPORT")
        );
        setIncidentHistory(incidents);
      }
    }

    if (failedCount >= 2 && !isDemoTenant) {
      setLoadError("Unable to synchronize live facility and inventory records from the server. Please retry.");
    }
    setHydrating(false);
  }, [handleAuthEvictionIf401, isDemoTenant]);

  useEffect(() => {
    hydrateStaffWorkspace();
  }, [hydrateStaffWorkspace]);

  // Dynamic Task / Work Order Status Progression: PENDING -> IN_PROGRESS -> COMPLETED
  const handleToggleTask = async (taskId, currentStatus) => {
    let nextStatus = "IN_PROGRESS";
    if (currentStatus === "PENDING" || currentStatus === "OPEN") {
      nextStatus = "IN_PROGRESS";
    } else if (currentStatus === "IN_PROGRESS") {
      nextStatus = "COMPLETED";
    } else {
      nextStatus = "PENDING";
    }

    const previousTasks = tasks;
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, status: nextStatus } : t)));

    try {
      await apiClient.patch(`/facility/tickets/${taskId}/status`, {
        status: nextStatus,
        resolutionNotes: `Status updated to ${nextStatus} by ${currentUser?.firstName || "Staff"} ${currentUser?.lastName || ""}`.trim()
      });
      setFeedback({ type: "success", message: `Work order #${taskId} status updated to ${nextStatus}.` });
      hydrateStaffWorkspace();
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      setTasks(previousTasks);
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || err?.message || `Failed to update work order #${taskId} status.`
      });
    }
  };

  // Submit Maintenance Ticket
  const handleSubmitTicket = async (e) => {
    e.preventDefault();
    if (!newTicket.title.trim()) return;
    setLoading(true);
    setFeedback(null);
    const parsedCost = newTicket.estimatedCost !== "" ? Number(newTicket.estimatedCost) : 0;
    if (!Number.isFinite(parsedCost) || parsedCost < 0) {
      setFeedback({ type: "error", message: "Estimated repair cost must be a valid non-negative amount." });
      setLoading(false);
      return;
    }
    try {
      const res = await apiClient.post("/facility/tickets", {
        title: newTicket.title.trim(),
        category: newTicket.category,
        location: newTicket.location,
        priority: newTicket.priority,
        estimatedCost: parsedCost,
        resolutionNotes: newTicket.description.trim()
      });
      const ticketNumber = res.data?.data?.ticket_number || "TKT-NEW";
      setFeedback({ type: "success", message: `Work Order ${ticketNumber} logged and saved to the facility ledger.` });
      setNewTicket({
        title: "",
        location: "Main Academic Building",
        category: "PLUMBING",
        priority: "HIGH",
        estimatedCost: "",
        description: ""
      });
      hydrateStaffWorkspace();
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      setFeedback({ type: "error", message: err?.response?.data?.message || "Failed to log work order to facility ledger." });
    } finally {
      setLoading(false);
    }
  };

  // Submit Incident Report
  const handleSubmitIncident = async (e) => {
    e.preventDefault();
    if (!incident.title.trim() || !incident.location.trim() || !incident.details.trim()) return;
    setLoading(true);
    try {
      await apiClient.post("/communication/messages", {
        recipientType: "ADMIN",
        content: `[CAMPUS INCIDENT REPORT] Location: ${incident.location.trim()} | Severity: ${incident.severity} | Title: ${incident.title.trim()} | Details: ${incident.details.trim()}`,
        priority: "HIGH"
      });
      setFeedback({ type: "success", message: "Emergency incident report escalated directly to Headmaster & School Safety Officers." });
      setIncident({ title: "", severity: "HIGH", location: "", details: "" });
      hydrateStaffWorkspace();
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      setFeedback({ type: "error", message: err?.response?.data?.message || "Failed to dispatch incident report." });
    } finally {
      setLoading(false);
    }
  };

  const handleCreateNewTask = async (e) => {
    e.preventDefault();
    if (!newTaskInput.title.trim()) return;
    const demoCheck = checkDemoEntryLimit("facility", "Facility Tasks & Work Orders", tasks.length);
    if (!demoCheck.allowed) {
      setFeedback({ type: "error", message: demoCheck.message });
      return;
    }
    try {
      const res = await apiClient.post("/facility/tickets", {
        title: newTaskInput.title.trim(),
        category: newTaskInput.category,
        priority: newTaskInput.priority,
        location: newTaskInput.location.trim(),
        assignedStaff: newTaskInput.assignedUnit.trim()
      });
      const saved = res.data?.data;
      if (saved) setTasks((prev) => [saved, ...prev]);
      trackDemoEntryCreated("facility");
      setFeedback({ type: "success", message: `Operational Task "${saved?.title || newTaskInput.title}" saved to Campus Operations Ledger.` });
      setNewTaskInput({
        title: "",
        category: "DAILY_INSPECTION",
        priority: "HIGH",
        assignedUnit: "Morning Patrol Team",
        location: "Main Gate & Assembly Grounds"
      });
      setShowNewTaskForm(false);
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      setFeedback({ type: "error", message: err?.response?.data?.message || "Failed to save operational task to server." });
    }
  };

  const handleQuickRestock = async (itemId, addQty) => {
    const previousItems = inventoryItems;
    setInventoryItems((prev) =>
      prev.map((it) => {
        if (it.id === itemId) {
          const newQty = Number(it.quantity_on_hand || 0) + addQty;
          return {
            ...it,
            quantity_on_hand: newQty,
            status: newQty <= Number(it.reorder_level || 10) ? "LOW_STOCK" : "IN_STOCK"
          };
        }
        return it;
      })
    );
    try {
      const res = await apiClient.post(`/inventory/items/${itemId}/adjust`, {
        adjustmentAmount: addQty,
        adjustment: addQty,
        type: "RESTOCK",
        reason: `Quick restock +${addQty} by Staff Operations`
      });
      const updated = res.data?.data;
      if (updated && updated.id) {
        setInventoryItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      }
      setFeedback({ type: "success", message: `Stock replenishment (+${addQty}) saved to institution inventory ledger.` });
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      if (!isDemoTenant) {
        setInventoryItems(previousItems);
        setFeedback({ type: "error", message: err?.response?.data?.message || "Failed to commit stock replenishment." });
        return;
      }
      setFeedback({ type: "success", message: `Stock replenishment (+${addQty}) recorded in Demo Sandbox.` });
    }
  };

  const handleRequisitionSubmit = async (e) => {
    e.preventDefault();
    if (!newRequisitionItem.itemName.trim()) return;
    const qty = parseInt(newRequisitionItem.quantity, 10);
    if (Number.isNaN(qty) || qty <= 0) {
      setFeedback({ type: "error", message: "Please enter a valid positive quantity." });
      return;
    }
    try {
      await apiClient.post("/inventory/requests", {
        itemName: newRequisitionItem.itemName.trim(),
        quantityRequested: qty,
        quantity: qty,
        department: newRequisitionItem.department,
        urgency: newRequisitionItem.urgency,
        notes: newRequisitionItem.notes.trim()
      });
      setFeedback({
        type: "success",
        message: `Requisition for "${newRequisitionItem.itemName.trim()}" (${qty} units) saved and routed to Bursar & Procurement Desk.`
      });
      setNewRequisitionItem({ itemName: "", quantity: 1, department: "FACILITY_OPS", urgency: "MEDIUM", notes: "" });
      setShowReqForm(false);
      hydrateStaffWorkspace();
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      setFeedback({ type: "error", message: err?.response?.data?.message || "Failed to submit requisition request." });
    }
  };

  const handleVerifyApplicationDocuments = async (app) => {
    if (!app?.id) return;
    setVerifyingAppId(app.id);
    try {
      await apiClient.patch(`/admissions/${app.id}`, {
        stage: "VERIFIED",
        reviewerNotes: `Physical applicant documents verified by ${currentUser?.firstName || "Staff"} ${currentUser?.lastName || ""} on ${new Date().toLocaleDateString()}.`.trim()
      });
      setFeedback({
        type: "success",
        message: `Application ${app.applicationNumber || app.id} documents marked VERIFIED and forwarded for Headmaster decision.`
      });
      hydrateStaffWorkspace();
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      setFeedback({
        type: "error",
        message: err?.response?.data?.message || "Failed to verify applicant documents on server."
      });
    } finally {
      setVerifyingAppId(null);
    }
  };

  const handleChildFeedback = useCallback((msgOrObj, isErr = false) => {
    if (!msgOrObj) return;
    if (typeof msgOrObj === "object") {
      setFeedback({
        type: msgOrObj.type === "error" || isErr ? "error" : "success",
        message: msgOrObj.message || msgOrObj.text || "Operations update completed."
      });
      return;
    }
    const text = String(msgOrObj);
    const looksLikeError = Boolean(isErr) || /\b(error|failed|denied|forbidden|unable|invalid|unauthorized)\b/i.test(text);
    setFeedback({ type: looksLikeError ? "error" : "success", message: text });
  }, []);

  const handleLogout = async () => {
    try {
      await apiClient.post("/auth/logout");
    } catch {
      // Proceed with local cleanup even if session already expired
    }
    clearAuthStorage();
    sessionStorage.clear();
    navigate("/login/staff", { replace: true });
  };

  // Search-filtered views
  const q = searchQuery.trim().toLowerCase();
  const filteredTasks = useMemo(() => {
    if (!q) return tasks;
    return tasks.filter((t) =>
      [t.title, t.ticket_number, t.category, t.location, t.assigned_staff, t.status]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [tasks, q]);

  const filteredInventory = useMemo(() => {
    if (!q) return inventoryItems;
    return inventoryItems.filter((it) =>
      [it.item_code, it.name, it.category, it.location, it.status]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [inventoryItems, q]);

  const filteredRequisitions = useMemo(() => {
    if (!q) return requisitions;
    return requisitions.filter((r) =>
      [r.request_number, r.item_name, r.department, r.urgency, r.status, r.requester_name]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [requisitions, q]);

  const filteredApplications = useMemo(() => {
    if (!q) return applications;
    return applications.filter((a) =>
      [a.applicationNumber, a.studentFirstName, a.studentLastName, a.guardianPhone, a.stage]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [applications, q]);

  const filteredIncidents = useMemo(() => {
    if (!q) return incidentHistory;
    return incidentHistory.filter((m) =>
      [m.content, m.body, m.subject, m.priority]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [incidentHistory, q]);

  const openTasksCount = tasks.filter((t) => t.status !== "COMPLETED" && t.status !== "RESOLVED").length;
  const lowStockCount = inventoryItems.filter((it) => it.status === "LOW_STOCK" || it.status === "OUT_OF_STOCK").length;
  const pendingRequisitionsCount = requisitions.filter((r) => String(r.status || "").toUpperCase() === "PENDING").length;

  const staffMenuItems = [
    { id: "duties", label: "Operational Duties & Tasks", icon: "📌", group: "Shift Operations & Security", badge: openTasksCount || null, description: "Workplace clock-in proof, shift checklist & work orders" },
    { id: "maintenance", label: "Facility & Maintenance", icon: "🛠️", group: "Shift Operations & Security", description: "Log campus plumbing, electrical, HVAC & repair requests" },
    { id: "incidents", label: "Incident & Safety Escalation", icon: "🚨", group: "Shift Operations & Security", badge: incidentHistory.length || null, description: "Immediate campus security & safety escalation to Headmaster" },

    { id: "inventory", label: "Inventory Depot & Supplies", icon: "📦", group: "Supplies, Stores & Admissions", badge: lowStockCount || null, description: `Campus stores, stock restock & requisitions (${activeCurrency.code} ${activeCurrency.symbol})` },
    { id: "stationery", label: "Stationery Store & Expenses", icon: "🎒", group: "Supplies, Stores & Admissions", description: "Approved school stationery stock & supply tracking" },
    { id: "admissions", label: "Admissions Verification", icon: "📂", group: "Supplies, Stores & Admissions", badge: applications.length || null, description: "Verify applicant certificates & intake documentation" },

    { id: "calls", label: "Live Video & Voice Calls", icon: "🎥", group: "Communication & Welfare", description: "Two-way campus calls with Headmaster, HR & colleagues" },
    { id: "clinic", label: "Personal Clinic Record", icon: "🏥", group: "Communication & Welfare", description: "Your confidential personal health record & medical notices" }
  ];

  const staffKpis = [
    {
      label: "Open Shift Tasks",
      value: `${openTasksCount}`,
      trend: `${tasks.length} Total`,
      icon: "📌",
      onClick: () => setActiveTab("duties")
    },
    {
      label: "Inventory Depot SKUs",
      value: `${inventoryItems.length}`,
      trend: lowStockCount > 0 ? `${lowStockCount} Low Stock` : "Healthy",
      icon: "📦",
      onClick: () => setActiveTab("inventory")
    },
    {
      label: "Admissions Verification",
      value: `${applications.length}`,
      trend: "Intake Files",
      icon: "📂",
      onClick: () => setActiveTab("admissions")
    },
    {
      label: "Supply Requisitions",
      value: `${requisitions.length}`,
      trend: `${pendingRequisitionsCount} Pending`,
      icon: "📋",
      onClick: () => setActiveTab("inventory")
    }
  ];

  return (
    <div className="role-theme-staff gbs-bp-light-surface">
      <GBSDashboardBlueprintShell
        role="STAFF"
        roleLabel="Campus Operations Staff"
        currentUser={currentUser}
        schoolNameOverride={schoolName}
        schoolLogoOverride={customSchoolLogo}
        heroSubtitle={`Facilities, Gate Security & Campus Logistics • Workplace Clock-In Proof, Inventory (${activeCurrency.code}), Maintenance & Official Staff ID`}
        kpis={staffKpis}
        menuItems={staffMenuItems}
        blueprintOverview={{
          analyticsTitle: "Campus Facilities, Inventory & Operations Overview",
          primarySeriesLabel: "Live Operations Volume",
          secondarySeriesLabel: "Completed / Baseline",
          analyticsSeries: [
            { label: "Tickets", current: tasks.length, baseline: Math.max(0, tasks.length - openTasksCount) },
            { label: "Inventory SKUs", current: inventoryItems.length, baseline: Math.max(0, inventoryItems.length - lowStockCount) },
            { label: "Admissions", current: applications.length, baseline: applications.length },
            { label: "Requisitions", current: requisitions.length, baseline: Math.max(0, requisitions.length - pendingRequisitionsCount) },
            { label: "Low Stock", current: lowStockCount, baseline: 0 }
          ],
          quickActions: [
            { id: "stfq_du", label: "Work Orders", icon: "📌", targetTab: "duties" },
            { id: "stfq_in", label: "Inventory", icon: "📦", targetTab: "inventory" },
            { id: "stfq_ad", label: "Admissions", icon: "📂", targetTab: "admissions" },
            { id: "stfq_st", label: "Stationery", icon: "🎒", targetTab: "stationery" },
            { id: "stfq_ca", label: "Intercom", icon: "📞", targetTab: "calls" },
            { id: "stfq_cl", label: "My Health", icon: "🩺", targetTab: "clinic" }
          ],
          activitiesViewAllTab: "duties",
          recentActivities: [
            ...(tasks.slice(0, 2).map((t, i) => ({
              id: t.id || `stft_${i}`,
              icon: "🔧",
              tone: String(t.status || "").toUpperCase() === "COMPLETED" ? "green" : "gold",
              text: `Ticket: ${t.title || t.description || "Facility Task"} (${t.status || "OPEN"})`,
              time: t.priority || "Active",
              targetTab: "duties"
            }))),
            ...(requisitions.slice(0, 2).map((r, i) => ({
              id: r.id || `stfr_${i}`,
              icon: "📋",
              tone: "blue",
              text: `Requisition: ${r.item_name || r.itemName || "Campus Supply"} × ${r.quantity_requested ?? r.quantityRequested ?? r.quantity ?? 1} (${r.status || "PENDING"})`,
              time: "Store",
              targetTab: "inventory"
            }))),
            ...(tasks.length === 0 && requisitions.length === 0
              ? [{ id: "stf_sync", icon: "✅", tone: "green", text: `${inventoryItems.length} inventory SKU(s) & ${applications.length} admissions file(s) synced`, time: "Live", targetTab: "inventory" }]
              : [])
          ].slice(0, 5),
          calendarViewAllTab: "duties",
          calendarItems: [
            { id: "stfc1", time: "Active Shift", title: `${openTasksCount} Open Maintenance Work Order(s)`, dotColor: "#DC2626", targetTab: "duties" },
            { id: "stfc2", time: "Store & Supplies", title: `${pendingRequisitionsCount} Pending Requisition(s) • ${lowStockCount} Low Stock`, dotColor: "#D97706", targetTab: "inventory" },
            { id: "stfc3", time: "Intake Desk", title: `${applications.length} Admissions File(s) for Document Check`, dotColor: "#2563EB", targetTab: "admissions" }
          ],
          notificationsViewAllTab: "duties",
          notificationBadgeCount: openTasksCount + lowStockCount + pendingRequisitionsCount,
          notifications: [
            { id: "stfn1", tone: openTasksCount > 0 ? "red" : "green", icon: openTasksCount > 0 ? "!" : "✓", title: `${openTasksCount} Open Facility Work Order(s)`, subtitle: `${tasks.length} total maintenance ticket(s) logged`, targetTab: "duties" },
            { id: "stfn2", tone: lowStockCount > 0 ? "gold" : "green", icon: lowStockCount > 0 ? "!" : "✓", title: lowStockCount > 0 ? `${lowStockCount} Low-Stock Inventory SKU(s)` : "All Inventory Stock Healthy", subtitle: `${inventoryItems.length} depot SKU(s) monitored in ${activeCurrency.code}`, targetTab: "inventory" },
            { id: "stfn3", tone: "blue", icon: "i", title: `${pendingRequisitionsCount} Supply Requisition(s) Pending`, subtitle: "Track approval & stock replenishment", targetTab: "inventory" }
          ]
        }}
        activeTab={activeTab}
        onSelectTab={(id) => setActiveTab(id)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Search duties, inventory SKUs, requisitions, admissions files, maintenance..."
        notificationCount={openTasksCount + lowStockCount}
        onNotificationsClick={() => setActiveTab("duties")}
        onMessagesClick={() => setActiveTab("calls")}
        onOpenOperatingGuide={() => setShowStaffGuideModal(true)}
        onOpenIdCard={() => setShowMyIdCardModal(true)}
        onLogout={handleLogout}
        testId="staff-blueprint-dashboard"
        extraTopActions={
          <div style={{ display: "inline-flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="gbs-bp-top-btn maroon"
              onClick={() => navigate("/cctv")}
            >
              📹 CCTV
            </button>
            <button
              type="button"
              className="gbs-bp-top-btn"
              onClick={() => navigate("/transport")}
            >
              🚌 Fleet
            </button>
          </div>
        }
        topNoticeBanner={
          <LiveCallLauncherAndReceiver
            variant="GLOBAL_RECEIVER"
            userRole="STAFF"
            currentUser={currentUser}
            onFeedback={handleChildFeedback}
          />
        }
      >
        <main className="role-main" style={{ padding: 0, maxWidth: "100%" }}>
          {q && (
            <div
              role="region"
              aria-label="Global Staff Operations Search Matches"
              style={{
                padding: "12px 16px",
                borderRadius: "12px",
                marginBottom: "14px",
                background: "#fffbeb",
                border: "1.5px solid #d97706",
                color: "#78350f",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: "10px"
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", fontSize: "0.9rem", fontWeight: 700 }}>
                <span>🔎 Search &ldquo;{searchQuery.trim()}&rdquo;:</span>
                <button type="button" className="gbs-bp-btn-outline" style={{ padding: "4px 10px", minHeight: "32px" }} onClick={() => setActiveTab("duties")}>
                  📌 Duties ({filteredTasks.length})
                </button>
                <button type="button" className="gbs-bp-btn-outline" style={{ padding: "4px 10px", minHeight: "32px" }} onClick={() => setActiveTab("inventory")}>
                  📦 Stock ({filteredInventory.length}) • Reqs ({filteredRequisitions.length})
                </button>
                <button type="button" className="gbs-bp-btn-outline" style={{ padding: "4px 10px", minHeight: "32px" }} onClick={() => setActiveTab("admissions")}>
                  📂 Admissions ({filteredApplications.length})
                </button>
                <button type="button" className="gbs-bp-btn-outline" style={{ padding: "4px 10px", minHeight: "32px" }} onClick={() => setActiveTab("incidents")}>
                  🚨 Incidents ({filteredIncidents.length})
                </button>
              </div>
              <button
                type="button"
                className="gbs-bp-btn-outline"
                style={{ padding: "4px 10px", minHeight: "32px" }}
                onClick={() => setSearchQuery("")}
              >
                ✕ Clear Search
              </button>
            </div>
          )}
          {loadError && (
            <div
              role="alert"
              style={{
                padding: "12px 16px",
                borderRadius: "10px",
                marginBottom: "14px",
                background: "#fef2f2",
                border: "1.5px solid #dc2626",
                color: "#991b1b",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px",
                flexWrap: "wrap",
                fontWeight: 700
              }}
            >
              <span>⚠️ {loadError}</span>
              <button
                type="button"
                className="gbs-bp-btn-primary"
                onClick={hydrateStaffWorkspace}
                disabled={hydrating}
              >
                {hydrating ? "Retrying..." : "Retry Sync"}
              </button>
            </div>
          )}

          {feedback && (
            <div
              role="status"
              style={{
                padding: "12px 18px",
                borderRadius: "10px",
                marginBottom: "1.25rem",
                fontSize: "0.96rem",
                fontWeight: 700,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "10px",
                background: feedback.type === "success" ? "#dcfce7" : "#fee2e2",
                border: `1.5px solid ${feedback.type === "success" ? "#15803d" : "#b91c1c"}`,
                color: feedback.type === "success" ? "#14532d" : "#7f1d1d"
              }}
            >
              <span>{feedback.type === "success" ? "✅" : "⚠️"} {feedback.message}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "inherit",
                  fontWeight: 900,
                  cursor: "pointer",
                  fontSize: "1rem"
                }}
                aria-label="Dismiss notification"
              >
                ✕
              </button>
            </div>
          )}

          {/* Global Staff Welcome Prompt & Duty Clock-In / Clock-Out Desk */}
          <div className="gbs-overview-only">
            <StaffAttendanceClockWidget
              roleOverride="STAFF"
              currentUser={currentUser}
              onFeedback={handleChildFeedback}
            />
          </div>

          {/* TAB 1: OPERATIONAL DUTIES */}
          {activeTab === "duties" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📌</span> CAMPUS OPERATIONAL ROSTER &amp; TASKS</h2>
                  <p>Daily facility duties, inspection routines, and logistical work orders</p>
                </div>
                <button
                  type="button"
                  className="gbs-bp-btn-primary"
                  onClick={() => setShowNewTaskForm(!showNewTaskForm)}
                >
                  {showNewTaskForm ? "✕ Cancel" : "➕ Log Shift Duty / Task"}
                </button>
              </div>

              {showNewTaskForm && (
                <form
                  onSubmit={handleCreateNewTask}
                  style={{
                    background: "#faf6f0",
                    border: "1.5px solid #d5c7a9",
                    borderRadius: "12px",
                    padding: "16px",
                    marginBottom: "16px"
                  }}
                >
                  <h4 style={{ margin: "0 0 10px", color: "#4a0404" }}>Add Operational Shift Task to Campus Roster</h4>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "10px", marginBottom: "12px" }}>
                    <input
                      type="text"
                      required
                      placeholder="Task Title (e.g. Morning Perimeter & Lock Inspection)"
                      value={newTaskInput.title}
                      onChange={(e) => setNewTaskInput({ ...newTaskInput, title: e.target.value })}
                    />
                    <select
                      value={newTaskInput.category}
                      onChange={(e) => setNewTaskInput({ ...newTaskInput, category: e.target.value })}
                    >
                      <option value="DAILY_INSPECTION">Daily Facility Inspection</option>
                      <option value="GATE_DUTY">Campus Gate Security Duty</option>
                      <option value="CLEANING_SANITATION">Hygiene &amp; Sanitation Check</option>
                      <option value="LOGISTICS_TRANSPORT">Fleet &amp; Transport Logistics</option>
                    </select>
                    <select
                      value={newTaskInput.priority}
                      onChange={(e) => setNewTaskInput({ ...newTaskInput, priority: e.target.value })}
                    >
                      <option value="HIGH">High Priority</option>
                      <option value="MEDIUM">Normal Priority</option>
                      <option value="URGENT">Urgent Escalation</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Location / Zone"
                      value={newTaskInput.location}
                      onChange={(e) => setNewTaskInput({ ...newTaskInput, location: e.target.value })}
                    />
                  </div>
                  <button type="submit" className="gbs-bp-btn-primary" disabled={loading}>
                    {loading ? "Saving Duty..." : "💾 Save to Campus Roster"}
                  </button>
                </form>
              )}

              <div className="gbs-bp-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Status</th>
                      <th>Task Title</th>
                      <th>Category</th>
                      <th>Priority</th>
                      <th>Location / Assigned Unit</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTasks.length === 0 ? (
                      <tr>
                        <td colSpan="6" style={{ textAlign: "center", padding: "1.5rem" }}>
                          {q ? `No operational duties match "${searchQuery}".` : "No duties or work orders have been recorded yet."}
                        </td>
                      </tr>
                    ) : (
                      filteredTasks.map((t) => (
                        <tr key={t.id}>
                          <td>
                            <span className={`gbs-bp-badge ${t.status === "RESOLVED" || t.status === "COMPLETED" ? "approved" : "pending"}`}>
                              {t.status}
                            </span>
                          </td>
                          <td>
                            <strong>{t.title}</strong>
                            {t.ticket_number && (
                              <div className="bp-mono" style={{ fontSize: "0.86rem", color: "#4b5563" }}>{t.ticket_number}</div>
                            )}
                          </td>
                          <td>{t.category}</td>
                          <td>
                            <span className={`gbs-bp-badge ${t.priority === "HIGH" || t.priority === "URGENT" ? "rejected" : "maroon"}`}>
                              {t.priority}
                            </span>
                          </td>
                          <td>{t.location || t.assigned_staff || "Campus Operations"}</td>
                          <td>
                            <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                              <button
                                type="button"
                                className="gbs-bp-btn-outline"
                                style={{ padding: "6px 12px", minHeight: "34px" }}
                                onClick={() => navigateToDetail(navigate, "activity", t.ticket_number || t.id, t, { returnTab: activeTab })}
                              >
                                🔍 View
                              </button>
                              <button
                                type="button"
                                className={t.status === "COMPLETED" || t.status === "RESOLVED" ? "gbs-bp-btn-gold" : "gbs-bp-btn-primary"}
                                style={{ padding: "6px 12px", minHeight: "34px" }}
                                onClick={() => handleToggleTask(t.id, t.status)}
                              >
                                {t.status === "COMPLETED" || t.status === "RESOLVED"
                                  ? "✓ Completed"
                                  : t.status === "IN_PROGRESS"
                                    ? "⚡ Mark Completed"
                                    : "▶ Start Task"}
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
          )}

          {/* TAB 2: ADMISSIONS VERIFICATION */}
          {activeTab === "admissions" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📂</span> ADMISSIONS DOCUMENT INTAKE &amp; VERIFICATION</h2>
                  <p>Verify submitted applicant certificates and route verified dossiers to the Headmaster for final decision</p>
                </div>
                <Link to="/admissions" className="gbs-bp-btn-outline" style={{ textDecoration: "none" }}>
                  Open Full Admissions Pipeline →
                </Link>
              </div>

              <div className="gbs-bp-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>App #</th>
                      <th>Applicant Name</th>
                      <th>Target Grade</th>
                      <th>Guardian Contact</th>
                      <th>Stage</th>
                      <th>Document Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredApplications.length === 0 ? (
                      <tr>
                        <td colSpan="6" style={{ textAlign: "center", padding: "1.5rem" }}>
                          {q ? `No admission applications match "${searchQuery}".` : "No pending applicant documents to verify."}
                        </td>
                      </tr>
                    ) : (
                      filteredApplications.map((app) => {
                        const isVerified = ["VERIFIED", "APPROVED", "ENROLLED"].includes(String(app.stage || "").toUpperCase());
                        return (
                          <tr key={app.id}>
                            <td><strong className="bp-mono">{app.applicationNumber}</strong></td>
                            <td><strong>{app.studentFirstName} {app.studentLastName}</strong></td>
                            <td>Grade {app.targetGradeLevel}</td>
                            <td>{app.guardianPhone}</td>
                            <td>
                              <span className={`gbs-bp-badge ${isVerified ? "approved" : "pending"}`}>
                                {app.stage || "INQUIRY"}
                              </span>
                            </td>
                            <td>
                              <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                                <button
                                  type="button"
                                  className="gbs-bp-btn-outline"
                                  style={{ padding: "6px 12px", minHeight: "34px" }}
                                  onClick={() => navigateToDetail(navigate, "admission", app.applicationNumber || app.id, app, { returnTab: activeTab })}
                                >
                                  🔍 View Dossier
                                </button>
                                <button
                                  type="button"
                                  className={isVerified ? "gbs-bp-btn-gold" : "gbs-bp-btn-primary"}
                                  style={{ padding: "6px 12px", minHeight: "34px" }}
                                  disabled={verifyingAppId === app.id || isVerified}
                                  onClick={() => handleVerifyApplicationDocuments(app)}
                                >
                                  {verifyingAppId === app.id
                                    ? "Verifying..."
                                    : isVerified
                                      ? "✓ Verified"
                                      : "✅ Verify Documents"}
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
          )}

          {/* TAB 3: MAINTENANCE TICKETS */}
          {activeTab === "maintenance" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>🛠️</span> LOG FACILITY &amp; MAINTENANCE REQUEST</h2>
                  <p>Submit campus infrastructure repairs and track logged maintenance work orders</p>
                </div>
              </div>

              <form
                onSubmit={handleSubmitTicket}
                style={{
                  background: "#faf6f0",
                  border: "1.5px solid #d5c7a9",
                  padding: "1.25rem",
                  borderRadius: "12px",
                  marginBottom: "1.5rem"
                }}
              >
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "12px", marginBottom: "12px" }}>
                  <input
                    type="text"
                    required
                    placeholder="Issue Title (e.g. Science Lab 2 Water Pressure)"
                    value={newTicket.title}
                    onChange={(e) => setNewTicket({ ...newTicket, title: e.target.value })}
                  />
                  <select
                    value={newTicket.location}
                    onChange={(e) => setNewTicket({ ...newTicket, location: e.target.value })}
                  >
                    <option value="Main Academic Building">Main Academic Building</option>
                    <option value="Science Wing Lab 2">Science Wing Lab 2</option>
                    <option value="Auditorium Complex">Auditorium Complex</option>
                    <option value="Sports Pavilion">Sports Pavilion</option>
                    <option value="Dining Hall & Kitchen">Dining Hall &amp; Kitchen</option>
                  </select>
                  <select
                    value={newTicket.category}
                    onChange={(e) => setNewTicket({ ...newTicket, category: e.target.value })}
                  >
                    <option value="PLUMBING">Plumbing &amp; Water</option>
                    <option value="ELECTRICAL">Electrical &amp; Lighting</option>
                    <option value="HVAC">Air Conditioning &amp; HVAC</option>
                    <option value="FURNITURE">Desk &amp; Seating Repair</option>
                    <option value="STRUCTURAL">Building &amp; Grounds</option>
                  </select>
                  <select
                    value={newTicket.priority}
                    onChange={(e) => setNewTicket({ ...newTicket, priority: e.target.value })}
                  >
                    <option value="HIGH">High Priority</option>
                    <option value="MEDIUM">Standard Priority</option>
                    <option value="URGENT">Urgent Emergency</option>
                  </select>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder={`Estimated Repair Cost (${activeCurrency.symbol}, optional)`}
                    value={newTicket.estimatedCost}
                    onChange={(e) => setNewTicket({ ...newTicket, estimatedCost: e.target.value })}
                  />
                </div>
                <textarea
                  rows={2}
                  placeholder="Repair details, affected room/equipment, or vendor notes..."
                  style={{ width: "100%", marginBottom: "12px" }}
                  value={newTicket.description}
                  onChange={(e) => setNewTicket({ ...newTicket, description: e.target.value })}
                />
                <button type="submit" className="gbs-bp-btn-primary" disabled={loading}>
                  {loading ? "Saving Work Order..." : "🚀 Dispatch Maintenance Request"}
                </button>
              </form>

              <h3 style={{ margin: "0 0 10px" }}>Logged Maintenance Work Orders ({filteredTasks.length})</h3>
              <div className="gbs-bp-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Ticket #</th>
                      <th>Issue Title</th>
                      <th>Category</th>
                      <th>Location</th>
                      <th>Est. Cost ({activeCurrency.code})</th>
                      <th>Status</th>
                      <th>Update</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTasks.length === 0 ? (
                      <tr>
                        <td colSpan="7" style={{ textAlign: "center", padding: "1.25rem" }}>
                          No maintenance tickets logged yet.
                        </td>
                      </tr>
                    ) : (
                      filteredTasks.map((t) => (
                        <tr key={`mnt-${t.id}`}>
                          <td><strong className="bp-mono">{t.ticket_number || `#${t.id}`}</strong></td>
                          <td><strong>{t.title}</strong></td>
                          <td>{t.category}</td>
                          <td>{t.location}</td>
                          <td>{activeCurrency.symbol} {Number(t.estimated_cost || 0).toFixed(2)}</td>
                          <td>
                            <span className={`gbs-bp-badge ${t.status === "COMPLETED" || t.status === "RESOLVED" ? "approved" : "pending"}`}>
                              {t.status}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="gbs-bp-btn-outline"
                              style={{ padding: "5px 11px", minHeight: "34px" }}
                              onClick={() => handleToggleTask(t.id, t.status)}
                            >
                              Advance Status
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

          {/* TAB 4: INCIDENTS & EMERGENCIES */}
          {activeTab === "incidents" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>🚨</span> INCIDENT &amp; CAMPUS SAFETY ESCALATION</h2>
                  <p>Direct immediate emergency reporting to campus safety officers and the Headmaster</p>
                </div>
              </div>

              <form
                onSubmit={handleSubmitIncident}
                style={{
                  background: "#fef2f2",
                  border: "1.5px solid #fca5a5",
                  padding: "1.25rem",
                  borderRadius: "12px",
                  marginBottom: "1.5rem"
                }}
              >
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "12px", marginBottom: "12px" }}>
                  <input
                    type="text"
                    required
                    placeholder="Incident Headline"
                    value={incident.title}
                    onChange={(e) => setIncident({ ...incident, title: e.target.value })}
                  />
                  <input
                    type="text"
                    required
                    placeholder="Specific Location (e.g. West Gate Parking)"
                    value={incident.location}
                    onChange={(e) => setIncident({ ...incident, location: e.target.value })}
                  />
                  <select
                    value={incident.severity}
                    onChange={(e) => setIncident({ ...incident, severity: e.target.value })}
                  >
                    <option value="CRITICAL">Critical Emergency (Immediate Alert)</option>
                    <option value="HIGH">High Severity</option>
                    <option value="MEDIUM">Medium Severity</option>
                  </select>
                </div>
                <textarea
                  rows={3}
                  required
                  placeholder="Describe incident, parties involved, and immediate actions taken..."
                  style={{ width: "100%", marginBottom: "12px" }}
                  value={incident.details}
                  onChange={(e) => setIncident({ ...incident, details: e.target.value })}
                />
                <button
                  type="submit"
                  className="gbs-bp-btn-primary"
                  style={{ background: "#b91c1c", borderColor: "#991b1b" }}
                  disabled={loading}
                >
                  {loading ? "Escalating..." : "🚨 Escalate Emergency Alert"}
                </button>
              </form>

              <h3 style={{ margin: "0 0 10px" }}>Recent Escalated Safety Reports ({filteredIncidents.length})</h3>
              <div className="gbs-bp-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Logged At</th>
                      <th>Escalation Summary</th>
                      <th>Priority</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredIncidents.length === 0 ? (
                      <tr>
                        <td colSpan="3" style={{ textAlign: "center", padding: "1.25rem" }}>
                          {q ? `No safety escalations match "${searchQuery}".` : "No safety escalations recorded for this campus session."}
                        </td>
                      </tr>
                    ) : (
                      filteredIncidents.map((m, idx) => (
                        <tr key={m.id || idx}>
                          <td>{m.createdAt ? new Date(m.createdAt).toLocaleString() : "Recent"}</td>
                          <td>{m.content || m.body}</td>
                          <td><span className="gbs-bp-badge rejected">{m.priority || "HIGH"}</span></td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 5: INVENTORY DEPOT & SUPPLIES */}
          {activeTab === "inventory" && (
            <div className="role-workspace-card">
              <div className="workspace-title-row">
                <div>
                  <h2><span>📦</span> CAMPUS INVENTORY DEPOT &amp; SUPPLY CHAIN</h2>
                  <p>Live campus supplies, stock replenishment, and procurement requisitions</p>
                </div>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="gbs-bp-btn-primary"
                    onClick={() => setShowReqForm(!showReqForm)}
                  >
                    {showReqForm ? "✕ Cancel" : "➕ Request Supplies / Requisition"}
                  </button>
                  <Link to="/inventory" className="gbs-bp-btn-outline" style={{ textDecoration: "none" }}>
                    🔍 Open Full Supply Hub
                  </Link>
                </div>
              </div>

              {/* KPI Mini-HUD */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "12px", marginBottom: "16px" }}>
                <div className="gbs-bp-card" style={{ padding: "14px" }}>
                  <div style={{ fontSize: "0.86rem", fontWeight: 700, color: "#4a0404" }}>TOTAL TRACKED SKUs</div>
                  <strong style={{ fontSize: "1.35rem" }}>{inventoryItems.length} Products</strong>
                </div>
                <div className="gbs-bp-card" style={{ padding: "14px" }}>
                  <div style={{ fontSize: "0.86rem", fontWeight: 700, color: "#047857" }}>TOTAL STOCK UNITS</div>
                  <strong style={{ fontSize: "1.35rem" }}>
                    {inventoryItems.reduce((acc, it) => acc + Number(it.quantity_on_hand || 0), 0)} Units
                  </strong>
                </div>
                <div className="gbs-bp-card" style={{ padding: "14px" }}>
                  <div style={{ fontSize: "0.86rem", fontWeight: 700, color: "#92400e" }}>LOW STOCK ALERTS</div>
                  <strong style={{ fontSize: "1.35rem" }}>{lowStockCount} Items</strong>
                </div>
                <div className="gbs-bp-card" style={{ padding: "14px" }}>
                  <div style={{ fontSize: "0.86rem", fontWeight: 700, color: "#4a0404" }}>VALUATION ({activeCurrency.code})</div>
                  <strong style={{ fontSize: "1.35rem" }}>
                    {activeCurrency.symbol} {inventoryItems.reduce((acc, it) => acc + (Number(it.quantity_on_hand || 0) * Number(it.unit_price || 0)), 0).toFixed(2)}
                  </strong>
                </div>
              </div>

              {showReqForm && (
                <form
                  onSubmit={handleRequisitionSubmit}
                  style={{
                    background: "#faf6f0",
                    border: "1.5px solid #d5c7a9",
                    borderRadius: "12px",
                    padding: "16px",
                    marginBottom: "16px"
                  }}
                >
                  <h4 style={{ margin: "0 0 10px", color: "#4a0404" }}>Submit Supply Requisition to Procurement</h4>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "10px", marginBottom: "10px" }}>
                    <input
                      type="text"
                      required
                      placeholder="Item Name / Requisition Detail"
                      value={newRequisitionItem.itemName}
                      onChange={(e) => setNewRequisitionItem({ ...newRequisitionItem, itemName: e.target.value })}
                    />
                    <input
                      type="number"
                      min="1"
                      required
                      placeholder="Quantity"
                      value={newRequisitionItem.quantity}
                      onChange={(e) => setNewRequisitionItem({ ...newRequisitionItem, quantity: parseInt(e.target.value, 10) || 1 })}
                    />
                    <select
                      value={newRequisitionItem.urgency}
                      onChange={(e) => setNewRequisitionItem({ ...newRequisitionItem, urgency: e.target.value })}
                    >
                      <option value="LOW">Low Urgency (Routine Stock)</option>
                      <option value="MEDIUM">Medium Urgency</option>
                      <option value="HIGH">High Urgency (Exams / Lab)</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Notes (optional)"
                      value={newRequisitionItem.notes}
                      onChange={(e) => setNewRequisitionItem({ ...newRequisitionItem, notes: e.target.value })}
                    />
                  </div>
                  <button type="submit" className="gbs-bp-btn-primary" disabled={loading}>
                    {loading ? "Submitting..." : "📤 Submit Requisition to Bursar"}
                  </button>
                </form>
              )}

              {/* Live Inventory Table */}
              <div className="gbs-bp-table-wrap" style={{ marginBottom: "20px" }}>
                <table>
                  <thead>
                    <tr>
                      <th>SKU Code</th>
                      <th>Product / Supply Name</th>
                      <th>Category</th>
                      <th>On Hand Balance</th>
                      <th>Reorder Level</th>
                      <th>Unit Price</th>
                      <th>Depot Location</th>
                      <th>Status</th>
                      <th>Quick Restock</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredInventory.length === 0 ? (
                      <tr>
                        <td colSpan="9" style={{ textAlign: "center", padding: "1.5rem" }}>
                          {q ? `No inventory SKUs match "${searchQuery}".` : "No inventory items registered in this campus store yet."}
                        </td>
                      </tr>
                    ) : (
                      filteredInventory.map((it) => (
                        <tr key={it.id}>
                          <td><strong className="bp-mono">{it.item_code}</strong></td>
                          <td><strong>{it.name}</strong></td>
                          <td>{it.category}</td>
                          <td>
                            <strong>{it.quantity_on_hand}</strong> {it.unit}
                          </td>
                          <td>{it.reorder_level}</td>
                          <td><strong>{activeCurrency.symbol} {Number(it.unit_price || 0).toFixed(2)}</strong></td>
                          <td>📍 {it.location}</td>
                          <td>
                            <span className={`gbs-bp-badge ${it.status === "IN_STOCK" ? "approved" : "rejected"}`}>
                              {it.status === "IN_STOCK" ? "✓ IN STOCK" : "⚠️ LOW STOCK"}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="gbs-bp-btn-gold"
                              style={{ padding: "5px 11px", minHeight: "34px" }}
                              onClick={() => handleQuickRestock(it.id, 10)}
                            >
                              +10 Restock
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Submitted Supply Requisitions Ledger */}
              <h3 style={{ margin: "0 0 10px" }}>Supply Requisitions Ledger ({filteredRequisitions.length})</h3>
              <div className="gbs-bp-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Requisition #</th>
                      <th>Requested Supply</th>
                      <th>Qty</th>
                      <th>Department</th>
                      <th>Urgency</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRequisitions.length === 0 ? (
                      <tr>
                        <td colSpan="6" style={{ textAlign: "center", padding: "1.25rem" }}>
                          No supply requisitions submitted yet.
                        </td>
                      </tr>
                    ) : (
                      filteredRequisitions.map((r) => (
                        <tr key={r.id || r.request_number}>
                          <td><strong className="bp-mono">{r.request_number}</strong></td>
                          <td><strong>{r.item_name}</strong></td>
                          <td>{r.quantity_requested}</td>
                          <td>{r.department}</td>
                          <td>{r.urgency}</td>
                          <td>
                            <span className={`gbs-bp-badge ${r.status === "FULFILLED" || r.status === "APPROVED" ? "approved" : r.status === "REJECTED" ? "rejected" : "pending"}`}>
                              {r.status}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === "stationery" && (
            <div className="role-workspace-card">
              <SchoolStationeryHubPanel
                mode="STAFF"
                currentUser={currentUser}
                externalSearchQuery={searchQuery}
              />
            </div>
          )}

          {activeTab === "calls" && (
            <div className="role-workspace-card">
              <LiveCallLauncherAndReceiver
                variant="FULL_STUDIO"
                userRole="STAFF"
                currentUser={currentUser}
                onFeedback={handleChildFeedback}
              />
            </div>
          )}

          {activeTab === "clinic" && (
            <SchoolClinicHubPanel
              mode="STAFF"
              currentUser={currentUser}
              searchQuery={searchQuery}
              onFeedback={handleChildFeedback}
              onUnauthorized={handleAuthEvictionIf401}
            />
          )}
        </main>
      </GBSDashboardBlueprintShell>

      <UniversalRoleGuideModal
        role="STAFF"
        isOpen={showStaffGuideModal}
        onClose={() => setShowStaffGuideModal(false)}
      />

      <UniversalDigitalIDCardModal
        isOpen={showMyIdCardModal}
        onClose={() => setShowMyIdCardModal(false)}
        currentUser={currentUser}
      />
    </div>
  );
}
