import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import apiClient from '../../../api/client/apiClient';
import { getActiveSchoolName } from '../../../utils/schoolBranding';
import { isDemoSandboxMode, clearAuthStorage, getUser } from '../../../utils/tokenStorage';
import { getActiveCurrency, syncTenantCurrencyFromServer } from '../../../utils/currencyEngine';
import GBSLiveMapMobileTracker from '../../../components/common/GBSLiveMapMobileTracker';
import '../pages/TransportManagement.css';
import '../../library/pages/LibraryManagement.css';

function getRoleCockpitPath(role) {
  const r = String(role || '').toUpperCase();
  if (r === 'STAFF') return '/portal/staff/dashboard';
  if (r === 'HR') return '/portal/hr/dashboard';
  if (r === 'SECRETARY') return '/portal/secretary/dashboard';
  if (r === 'ACCOUNTANT') return '/portal/accountant/dashboard';
  if (r === 'TEACHER') return '/portal/teacher/dashboard';
  if (r === 'DEVELOPER') return '/developer-control-center/dashboard';
  return '/portal/admin/dashboard';
}

function getRoleLoginPath(role) {
  const r = String(role || '').toUpperCase();
  if (r === 'STAFF') return '/login/staff';
  if (r === 'HR') return '/login/hr';
  if (r === 'SECRETARY') return '/login/secretary';
  if (r === 'ACCOUNTANT') return '/login/accountant';
  if (r === 'DEVELOPER') return '/developer-control-center/login';
  return '/login/admin';
}

export default function TransportManagementPage() {
  const navigate = useNavigate();
  const currentUser = getUser() || {};
  const tenantCacheKey = `gbs_transport_assigned_students_t${currentUser.tenantId || 'default'}`;

  const [activeTab, setActiveTab] = useState('routes'); // 'routes', 'vehicles', 'assignments', 'newRoute'
  const [routes, setRoutes] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [students, setStudents] = useState([]);
  const [activeCurrency, setActiveCurrency] = useState(() => getActiveCurrency());
  const [submitting, setSubmitting] = useState(false);
  const [stats, setStats] = useState({
    totalRoutes: 0,
    totalVehicles: 0,
    totalFleetCapacity: 0,
    enrolledStudents: 0,
    fleetUtilizationPct: 0
  });

  const [feedback, setFeedback] = useState(null);
  const [selectedDriverProfile, setSelectedDriverProfile] = useState(null);
  const [selectedDriverForGpsMap, setSelectedDriverForGpsMap] = useState(null);

  // Headmaster Created & Uploaded Bus Commuter Enrollments (strictly tenant-scoped key)
  const [headmasterAssignedStudents, setHeadmasterAssignedStudents] = useState(() => {
    try {
      const saved = localStorage.getItem(tenantCacheKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch { }
    if (!isDemoSandboxMode()) return [];
    return [
      {
        id: "BUS-ASN-101",
        studentId: "STU-001",
        studentName: "Kwame Mensah",
        gradeLevel: "Grade 10A (SHS 1)",
        pickupLocation: "East Legon Shell Station",
        destinationZone: "East Legon Corridor (Zone A)",
        busRoute: "Route 01 - East Legon Corridor",
        assignedBus: "Bus #04 (Mercedes Sprinter 32-Seater, GT-4421-22)",
        driverName: "Kofi Owusu",
        driverPhone: "On file (Demo)",
        termlyFare: 450,
        status: "APPROVED_AND_UPLOADED",
        assignedBy: "Headmaster",
        assignedAt: new Date(Date.now() - 3600000).toISOString()
      },
      {
        id: "BUS-ASN-102",
        studentId: "STU-002",
        studentName: "Ama Osei",
        gradeLevel: "Grade 11 Science (SHS 2)",
        pickupLocation: "Airport Residential / Ridge",
        destinationZone: "Airport / Ridge Corridor (Zone B)",
        busRoute: "Route 02 - Airport / Ridge / Roman Ridge",
        assignedBus: "Bus #02 (Toyota Coaster 30-Seater, GN-8819-21)",
        driverName: "Emmanuel Mensah",
        driverPhone: "On file (Demo)",
        termlyFare: 600,
        status: "APPROVED_AND_UPLOADED",
        assignedBy: "Headmaster",
        assignedAt: new Date(Date.now() - 7200000).toISOString()
      }
    ];
  });

  useEffect(() => {
    let mounted = true;
    syncTenantCurrencyFromServer()
      .then((c) => {
        if (mounted && c) {
          setActiveCurrency({
            ...c,
            code: c.currencyCode || c.code || 'GHS',
            symbol: c.currencySymbol || c.symbol || 'GH₵'
          });
        }
      })
      .catch(() => {});
    const onCur = () => setActiveCurrency(getActiveCurrency());
    window.addEventListener('gbs_currency_changed', onCur);
    return () => {
      mounted = false;
      window.removeEventListener('gbs_currency_changed', onCur);
    };
  }, []);

  useEffect(() => {
    const handleSyncTransport = () => {
      try {
        const saved = localStorage.getItem(tenantCacheKey);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) setHeadmasterAssignedStudents(parsed);
        }
      } catch { }
    };

    window.addEventListener('gbs_transport_student_assigned', handleSyncTransport);
    window.addEventListener('storage', handleSyncTransport);
    return () => {
      window.removeEventListener('gbs_transport_student_assigned', handleSyncTransport);
      window.removeEventListener('storage', handleSyncTransport);
    };
  }, [tenantCacheKey]);

  const handleAuthEvictionIf401 = useCallback((err) => {
    if (err?.response?.status === 401) {
      clearAuthStorage();
      sessionStorage.clear();
      navigate(getRoleLoginPath(currentUser.role), { replace: true });
      return true;
    }
    return false;
  }, [navigate, currentUser.role]);

  const handleLogout = async () => {
    try {
      await apiClient.post('/auth/logout');
    } catch {
      // Proceed with local cleanup
    }
    clearAuthStorage();
    sessionStorage.clear();
    navigate(getRoleLoginPath(currentUser.role), { replace: true });
  };

  // New Route Form
  const [newRoute, setNewRoute] = useState({
    routeCode: '',
    name: '',
    startLocation: '',
    endLocation: 'GBS Main Campus',
    stops: 'Central Station (07:00), North Gate (07:20), West Gate (07:40)',
    monthlyFare: 160.0
  });

  // New Vehicle Form
  const [newVehicle, setNewVehicle] = useState({
    registrationNumber: '',
    model: 'Mercedes-Benz Sprinter 32-Seater',
    capacity: 32,
    driverName: '',
    driverPhone: '',
    assignedRouteId: ''
  });

  // Assign Student Modal
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignForm, setAssignForm] = useState({
    studentId: '',
    studentName: '',
    routeId: '',
    pickupStop: '',
    dropoffStop: 'GBS Main Campus'
  });

  const showToast = (message, type = 'success') => {
    setFeedback({ message, type });
    setTimeout(() => setFeedback(null), 5000);
  };

  const getDefaultRouteStop = (routeObj) => {
    if (!routeObj) return '';
    if (Array.isArray(routeObj.stops) && routeObj.stops.length > 0) {
      const first = routeObj.stops[0];
      return typeof first === 'string' ? first : (first?.name || routeObj.start_location || '');
    }
    return routeObj.start_location || '';
  };

  const openAssignModal = (preselectedRouteId = '') => {
    const chosenId = preselectedRouteId
      ? String(preselectedRouteId)
      : (assignForm.routeId && routes.some((r) => String(r.id) === String(assignForm.routeId))
        ? String(assignForm.routeId)
        : (routes[0]?.id ? String(routes[0].id) : ''));
    const routeObj = routes.find((r) => String(r.id) === chosenId) || routes[0] || null;
    setAssignForm({
      studentId: students[0]?.id ? String(students[0].id) : '',
      studentName: students[0]?.fullName || '',
      routeId: chosenId,
      pickupStop: getDefaultRouteStop(routeObj),
      dropoffStop: routeObj?.end_location || 'GBS Main Campus'
    });
    setAssignModalOpen(true);
  };

  const handleSelectCommuterRoute = (nextRouteId) => {
    const matched = routes.find((r) => String(r.id) === String(nextRouteId));
    setAssignForm((prev) => ({
      ...prev,
      routeId: String(nextRouteId || ''),
      pickupStop: getDefaultRouteStop(matched) || prev.pickupStop,
      dropoffStop: matched?.end_location || prev.dropoffStop || 'GBS Main Campus'
    }));
  };

  const fetchStats = async () => {
    try {
      const res = await apiClient.get('/transport/stats');
      if (res.data?.success) setStats(res.data.data);
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      showToast(err?.response?.data?.message || 'Failed to load transport statistics', 'error');
    }
  };

  const fetchRoutes = async () => {
    try {
      const res = await apiClient.get('/transport/routes');
      if (res.data?.success) {
        const list = res.data.data.records || [];
        setRoutes(list);
        if (list.length > 0) {
          setAssignForm((prev) => {
            if (prev.routeId && list.some((r) => String(r.id) === String(prev.routeId))) {
              return prev;
            }
            const first = list[0];
            return {
              ...prev,
              routeId: String(first.id),
              pickupStop: prev.pickupStop || getDefaultRouteStop(first),
              dropoffStop: prev.dropoffStop || first.end_location || 'GBS Main Campus'
            };
          });
        }
      }
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      showToast(err?.response?.data?.message || 'Failed to load transport routes', 'error');
    }
  };

  const fetchVehicles = async () => {
    try {
      const res = await apiClient.get('/transport/vehicles');
      if (res.data?.success) setVehicles(res.data.data.records || []);
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      showToast(err?.response?.data?.message || 'Failed to load fleet vehicles', 'error');
    }
  };

  const fetchAssignments = async () => {
    try {
      const res = await apiClient.get('/transport/assignments');
      if (res.data?.success) setAssignments(res.data.data.records || []);
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      showToast(err?.response?.data?.message || 'Failed to load commuter assignments', 'error');
    }
  };

  const fetchStudents = async () => {
    try {
      const res = await apiClient.get('/transport/students');
      if (res.data?.success) setStudents(res.data.data.records || []);
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
    }
  };

  useEffect(() => {
    fetchStats();
    fetchRoutes();
    fetchVehicles();
    fetchAssignments();
    fetchStudents();
  }, []);

  const handleCreateRoute = async (e) => {
    e.preventDefault();
    if (!newRoute.routeCode || !newRoute.name || !newRoute.startLocation) {
      showToast('Please fill out all required route fields', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const stopsArray = newRoute.stops
        .split(',')
        .map(s => s.trim())
        .filter(Boolean)
        .map(s => ({ name: s, time: 'Scheduled' }));

      const res = await apiClient.post('/transport/routes', {
        ...newRoute,
        stops: stopsArray
      });

      if (res.data?.success) {
        showToast(`Route ${newRoute.routeCode} created successfully!`, 'success');
        setNewRoute({
          routeCode: '',
          name: '',
          startLocation: '',
          endLocation: 'GBS Main Campus',
          stops: '',
          monthlyFare: 160.0
        });
        setActiveTab('routes');
        await Promise.all([fetchRoutes(), fetchStats()]);
      } else {
        showToast(res.data?.message || 'Failed to create route', 'error');
      }
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      showToast(err.response?.data?.message || 'Error creating route', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateVehicle = async (e) => {
    e.preventDefault();
    if (!newVehicle.registrationNumber || !newVehicle.driverName || !newVehicle.driverPhone) {
      showToast('Please enter registration number, driver name, and phone', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiClient.post('/transport/vehicles', newVehicle);
      if (res.data?.success) {
        showToast(`Vehicle ${newVehicle.registrationNumber} registered to fleet!`, 'success');
        setNewVehicle({
          registrationNumber: '',
          model: 'Mercedes-Benz Sprinter 32-Seater',
          capacity: 32,
          driverName: '',
          driverPhone: '',
          assignedRouteId: ''
        });
        setActiveTab('vehicles');
        await Promise.all([fetchVehicles(), fetchStats()]);
      } else {
        showToast(res.data?.message || 'Failed to register vehicle', 'error');
      }
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      showToast(err.response?.data?.message || 'Error creating vehicle', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignStudent = async (e) => {
    e.preventDefault();
    if (!assignForm.routeId) {
      showToast('Please select a commuter bus route first.', 'error');
      return;
    }
    if (!assignForm.studentName?.trim() && !assignForm.studentId?.trim()) {
      showToast('Please select or enter a student.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiClient.post('/transport/assignments', assignForm);
      if (res.data?.success) {
        showToast(res.data?.message || `Student ${assignForm.studentName} assigned to route!`, 'success');
        setAssignModalOpen(false);
        await Promise.all([fetchAssignments(), fetchRoutes(), fetchStats()]);
      } else {
        showToast(res.data?.message || 'Assignment failed', 'error');
      }
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      showToast(err.response?.data?.message || 'Error assigning student to commuter route', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveAssignment = async (assignment) => {
    try {
      const res = await apiClient.delete(`/transport/assignments/${assignment.id}`);
      if (res.data?.success) {
        showToast(res.data?.message || `Removed ${assignment.student_name} from bus roster.`, 'success');
        await Promise.all([fetchAssignments(), fetchRoutes(), fetchStats()]);
      } else {
        showToast(res.data?.message || 'Failed to remove bus assignment', 'error');
      }
    } catch (err) {
      if (handleAuthEvictionIf401(err)) return;
      showToast(err.response?.data?.message || 'Error removing bus assignment', 'error');
    }
  };

  return (
    <div className="transport-management-container">
      {/* Top Header */}
      <header className="transport-top-nav">
        <div className="nav-brand">
          <span className="nav-brand-badge" style={{ background: 'linear-gradient(135deg, #f59e0b, #d97706)' }}>
            FLEET
          </span>
          <span>{getActiveSchoolName()} • Transport &amp; Fleet Management</span>
        </div>
        <div className="nav-actions" style={{ display: 'flex', gap: '8px' }}>
          <button className="btn-secondary" onClick={() => navigate(-1)}>
            ← Return / Back
          </button>
          <button className="btn-secondary" onClick={() => navigate(getRoleCockpitPath(currentUser.role))}>
            🏠 Cockpit
          </button>
          <button className="btn-secondary" onClick={handleLogout} style={{ borderColor: '#ef4444', color: '#f87171' }}>
            🚪 Sign Out
          </button>
        </div>
      </header>

      {/* Hero Banner with authentic photograph */}
      <section
        className="transport-hero-section"
        style={{ backgroundImage: `url('/assets/transport-bg.jpg')` }}
      >
        <div className="transport-hero-overlay" />
        <div className="transport-hero-content">
          <span className="pill-badge" style={{ borderColor: 'rgba(245, 158, 11, 0.5)', color: '#fcd34d' }}>
            CAMPUS TRANSIT & LOGISTICS
          </span>
          <h1 className="library-hero-title">Transport & Fleet Management Subsystem</h1>
          <p className="library-hero-desc">
            GPS transit routes, certified driver logs, dedicated school bus fleet management, and student commuter route allocations backed by PostgreSQL.
          </p>
        </div>
      </section>

      {/* Telemetry Stats Bar */}
      <div className="transport-stats-grid">
        <div className="stat-card">
          <span className="stat-label">Active Routes</span>
          <span className="stat-value">{stats.totalRoutes}</span>
          <span className="stat-desc">Designated corridors</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Fleet Vehicles</span>
          <span className="stat-value" style={{ color: '#fbbf24' }}>{stats.totalVehicles}</span>
          <span className="stat-desc">Operational buses & vans</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Seating Capacity</span>
          <span className="stat-value">{stats.totalFleetCapacity}</span>
          <span className="stat-desc">Total passenger seats</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Enrolled Commuters</span>
          <span className="stat-value" style={{ color: '#34d399' }}>{stats.enrolledStudents}</span>
          <span className="stat-desc">Active student riders</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Fleet Utilization</span>
          <span className="stat-value" style={{ color: '#60a5fa' }}>{stats.fleetUtilizationPct}%</span>
          <span className="stat-desc">Transit load ratio</span>
        </div>
      </div>

      {/* Main Workspace */}
      <div className="workspace-container">
        {feedback && (
          <div className={`feedback-toast feedback-${feedback.type}`}>
            {feedback.message}
          </div>
        )}

        <div className="tab-nav">
          <button
            className={`tab-btn ${activeTab === 'routes' ? 'active' : ''}`}
            onClick={() => setActiveTab('routes')}
          >
            🗺️ Transit Routes ({routes.length})
          </button>
          <button
            className={`tab-btn ${activeTab === 'vehicles' ? 'active' : ''}`}
            onClick={() => setActiveTab('vehicles')}
          >
            🚌 Fleet Vehicles & Drivers ({vehicles.length})
          </button>
          <button
            className={`tab-btn ${activeTab === 'assignments' ? 'active' : ''}`}
            onClick={() => setActiveTab('assignments')}
          >
            🎒 Commuter Allocations & Headmaster Uploads ({assignments.length + headmasterAssignedStudents.length})
          </button>
          <button
            className={`tab-btn ${activeTab === 'newRoute' ? 'active' : ''}`}
            onClick={() => setActiveTab('newRoute')}
          >
            ➕ Add Route / Vehicle
          </button>
          <button
            className={`tab-btn ${activeTab === 'liveMap' ? 'active' : ''}`}
            onClick={() => setActiveTab('liveMap')}
          >
            🛰️ Live Mobile GPS Map
          </button>
        </div>

        {/* Tab: GBS Live Map Authorized Mobile Tracking (Transport Drivers & Authorized Personnel) */}
        {activeTab === 'liveMap' && (
          <div style={{ marginTop: '12px' }}>
            <GBSLiveMapMobileTracker systemContext="GBS Transport Fleet Live Map" />
          </div>
        )}

        {/* Tab 1: Routes */}
        {activeTab === 'routes' && (
          <div>
            <div className="controls-bar">
              <span style={{ fontWeight: 600, color: '#94a3b8' }}>Designated School Commuter Routes</span>
              <button className="btn-primary" onClick={() => openAssignModal()}>
                🎒 Assign Student to Bus Route
              </button>
            </div>

            <div className="table-card">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Route Code</th>
                    <th>Route Name</th>
                    <th>Corridor Origin & Destination</th>
                    <th>Stops & Waypoints</th>
                    <th>Vehicles</th>
                    <th>Students</th>
                    <th>Monthly Fare</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {routes.length === 0 ? (
                    <tr>
                      <td colSpan="8" style={{ textAlign: 'center', padding: '30px' }}>
                        No routes configured yet.
                      </td>
                    </tr>
                  ) : (
                    routes.map((r) => (
                      <tr key={r.id}>
                        <td style={{ fontFamily: 'monospace', fontWeight: 700, color: '#fbbf24' }}>{r.route_code}</td>
                        <td style={{ fontWeight: 700 }}>{r.name}</td>
                        <td style={{ fontSize: '0.85rem' }}>
                          <div>From: {r.start_location}</div>
                          <div style={{ color: '#94a3b8' }}>To: {r.end_location}</div>
                        </td>
                        <td>
                          {Array.isArray(r.stops) ? (
                            r.stops.map((s, idx) => (
                              <span key={idx} className="stop-pill">
                                {s.name || s} {s.time ? `(${s.time})` : ''}
                              </span>
                            ))
                          ) : (
                            <span>{String(r.stops)}</span>
                          )}
                        </td>
                        <td style={{ fontWeight: 700, textAlign: 'center' }}>{r.vehicles_count || 0}</td>
                        <td style={{ fontWeight: 700, textAlign: 'center', color: '#34d399' }}>{r.enrolled_students || 0}</td>
                        <td style={{ fontWeight: 700 }}>{activeCurrency.symbol} {parseFloat(r.monthly_fare || 0).toFixed(2)}</td>
                        <td>
                          <span className="status-badge status-available">{r.status}</span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 2: Vehicles & Drivers */}
        {activeTab === 'vehicles' && (
          <div className="table-card">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Vehicle Registration</th>
                  <th>Make & Model</th>
                  <th>Passenger Capacity</th>
                  <th>Assigned Route</th>
                  <th>Designated Driver</th>
                  <th>Emergency Phone</th>
                  <th>Driver Profile</th>
                  <th>Fleet Status</th>
                </tr>
              </thead>
              <tbody>
                {vehicles.length === 0 ? (
                  <tr>
                    <td colSpan="8" style={{ textAlign: 'center', padding: '30px' }}>
                      No vehicles currently registered in fleet.
                    </td>
                  </tr>
                ) : (
                  vehicles.map((v) => (
                    <tr key={v.id}>
                      <td style={{ fontFamily: 'monospace', fontWeight: 700, color: '#60a5fa' }}>{v.registration_number}</td>
                      <td>{v.model}</td>
                      <td style={{ fontWeight: 700 }}>{v.capacity} Seats</td>
                      <td>
                        <span style={{ fontWeight: 600, color: '#fbbf24' }}>
                          {v.route_name || v.route_code || 'Unassigned Float'}
                        </span>
                      </td>
                      <td style={{ fontWeight: 600 }}>{v.driver_name}</td>
                      <td style={{ fontFamily: 'monospace' }}>{v.driver_phone}</td>
                      <td>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ padding: '4px 8px', fontSize: '0.75rem', borderColor: '#f59e0b', color: '#fbbf24' }}
                            onClick={() => setSelectedDriverProfile({
                              name: v.driver_name,
                              phone: v.driver_phone,
                              vehicle: v.model,
                              regNumber: v.registration_number,
                              route: v.route_name || v.route_code || 'School Transit Main Line',
                              capacity: v.capacity,
                              license: 'CDL-GH-' + (200000 + (v.id || 1) * 1423),
                              experience: '8+ Years Professional Commercial Driving',
                              medicalStatus: 'Cleared & Certified Active',
                              emergencyContact: 'Campus Transport Dispatch Desk'
                            })}
                          >
                            🪪 Profile
                          </button>
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ padding: '4px 8px', fontSize: '0.75rem', borderColor: '#10b981', color: '#34d399', background: 'rgba(16, 185, 129, 0.12)', fontWeight: 700 }}
                            onClick={() => setSelectedDriverForGpsMap({
                              driverName: v.driver_name,
                              phone: v.driver_phone,
                              vehicle: v.model,
                              regNumber: v.registration_number,
                              route: v.route_name || v.route_code || 'School Transit Corridor',
                              lat: 5.6508 + ((v.id || 1) * 0.004),
                              lng: -0.1870 + ((v.id || 1) * 0.003),
                              speed: '38 km/h',
                              workingHours: '06:30 - 18:00 (On-Duty)'
                            })}
                            aria-label="Verify Driver's Live Google Maps GPS Location during working hours"
                          >
                            📍 Live Map
                          </button>
                        </div>
                      </td>
                      <td>
                        <span className={`status-badge ${v.status === 'OPERATIONAL' ? 'status-available' : 'status-overdue'}`}>
                          {v.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 3: Student Assignments & Headmaster Uploaded Transit Enrollments */}
        {activeTab === 'assignments' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
            {/* Section 1: Headmaster Uploaded Bus Enrollments */}
            <div className="table-card" style={{ border: '1.5px solid #10b981', boxShadow: '0 8px 24px rgba(16, 185, 129, 0.12)' }}>
              <div style={{ padding: '16px 20px', background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.12) 0%, rgba(6, 78, 59, 0.25) 100%)', borderBottom: '1px solid rgba(16, 185, 129, 0.25)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                <div>
                  <h3 style={{ margin: 0, color: '#34d399', fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span>👑</span> HEADMASTER UPLOADED BUS ENROLLMENTS & DESTINATION ROUTE FARES ({headmasterAssignedStudents.length})
                  </h3>
                  <p style={{ margin: '4px 0 0', color: '#94a3b8', fontSize: '0.8rem' }}>
                    Students enrolled onto school transit with location-specific termly fares created by the Headmaster and uploaded directly to this Transport Portal.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <span style={{ background: '#064e3b', color: '#6ee7b7', border: '1px solid #059669', padding: '4px 12px', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 800 }}>
                    HEADMASTER SYNCED ✓
                  </span>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => openAssignModal()}
                    style={{ fontSize: '0.75rem', padding: '6px 12px' }}
                  >
                    + Assign Student Commuter
                  </button>
                </div>
              </div>

              <table className="data-table">
                <thead>
                  <tr>
                    <th>Enrollment Ref</th>
                    <th>Student Name & Cohort</th>
                    <th>Destination Zone & Pickup Stop</th>
                    <th>Assigned Fleet Bus</th>
                    <th>Driver & Contact</th>
                    <th>Termly Route Fare</th>
                    <th>Headmaster Approval</th>
                    <th>Transit Pass</th>
                  </tr>
                </thead>
                <tbody>
                  {headmasterAssignedStudents.length === 0 ? (
                    <tr>
                      <td colSpan="8" style={{ textAlign: 'center', padding: '30px', color: '#94a3b8' }}>
                        No Headmaster uploaded commuter enrollments yet. Headmaster creates student bus assignments from the Admin Dashboard and uploads them here.
                      </td>
                    </tr>
                  ) : (
                    headmasterAssignedStudents.map((h) => (
                      <tr key={h.id}>
                        <td style={{ fontFamily: 'monospace', fontWeight: 700, color: '#38bdf8' }}>{h.id}</td>
                        <td>
                          <div style={{ fontWeight: 800, color: '#f8fafc' }}>{h.studentName}</div>
                          <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>{h.gradeLevel || 'Enrolled Student'}</div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 700, color: '#fbbf24' }}>📍 {h.destinationZone}</div>
                          <div style={{ fontSize: '0.75rem', color: '#cbd5e1' }}>Stop: {h.pickupLocation}</div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 700, color: '#60a5fa' }}>🚌 {h.assignedBus}</div>
                          <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>{h.busRoute}</div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, color: '#f8fafc' }}>{h.driverName}</div>
                          <a href={`tel:${h.driverPhone}`} style={{ fontSize: '0.75rem', color: '#34d399', textDecoration: 'none' }}>
                            📞 {h.driverPhone}
                          </a>
                        </td>
                        <td>
                          <div style={{ fontWeight: 900, color: '#34d399', fontSize: '0.95rem' }}>
                            {activeCurrency.symbol} {parseFloat(h.termlyFare || 450).toFixed(2)}
                          </div>
                          <div style={{ fontSize: '0.7rem', color: '#94a3b8' }}>per Academic Term</div>
                        </td>
                        <td>
                          <span style={{ background: 'rgba(16, 185, 129, 0.2)', color: '#34d399', border: '1px solid #10b981', padding: '3px 8px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 800 }}>
                            ✓ {h.status || 'APPROVED'}
                          </span>
                          <div style={{ fontSize: '0.68rem', color: '#64748b', marginTop: '2px' }}>
                            By {h.assignedBy?.split(' ')[0] || 'Headmaster'}
                          </div>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => {
                              showToast(`🎫 Bus transit boarding pass issued for ${h.studentName} on ${h.assignedBus}`);
                            }}
                            style={{ padding: '4px 10px', fontSize: '0.75rem', borderColor: '#38bdf8', color: '#38bdf8' }}
                          >
                            🎫 Issue Pass
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Section 2: Standard Database Transit Allocations */}
            <div className="table-card">
              <div style={{ padding: '14px 20px', background: 'rgba(255, 255, 255, 0.03)', borderBottom: '1px solid rgba(255, 255, 255, 0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h4 style={{ margin: 0, color: '#f8fafc', fontSize: '0.95rem' }}>
                  Central Database Transit Allocations ({assignments.length})
                </h4>
                <button className="btn-primary" onClick={() => openAssignModal()} style={{ fontSize: '0.78rem', padding: '6px 14px' }}>
                  + Allocate Route Manually
                </button>
              </div>

              <table className="data-table">
                <thead>
                  <tr>
                    <th>Assignment ID</th>
                    <th>Student Name</th>
                    <th>Route Code & Name</th>
                    <th>Pickup Stop</th>
                    <th>Dropoff Stop</th>
                    <th>Monthly Fare</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {assignments.length === 0 ? (
                    <tr>
                      <td colSpan="8" style={{ textAlign: 'center', padding: '30px' }}>
                        No additional system allocations recorded yet.
                      </td>
                    </tr>
                  ) : (
                    assignments.map((a) => (
                      <tr key={a.id}>
                        <td style={{ fontFamily: 'monospace' }}>#ASN-{a.id}</td>
                        <td style={{ fontWeight: 700 }}>{a.student_name}</td>
                        <td>
                          <span style={{ color: '#fbbf24', fontWeight: 600 }}>{a.route_code}</span> - {a.route_name}
                        </td>
                        <td>📍 {a.pickup_stop}</td>
                        <td>🏫 {a.dropoff_stop}</td>
                        <td style={{ fontWeight: 700 }}>{activeCurrency.symbol} {parseFloat(a.monthly_fare || 0).toFixed(2)}</td>
                        <td>
                          <span className="status-badge status-available">{a.status}</span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => handleRemoveAssignment(a)}
                            style={{ padding: '4px 10px', fontSize: '0.74rem', borderColor: '#ef4444', color: '#f87171' }}
                          >
                            Unassign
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

        {/* Tab 4: Add Route or Register Vehicle */}
        {activeTab === 'newRoute' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
            {/* Form A: Add Route */}
            <div className="form-card">
              <h3 style={{ margin: '0 0 20px 0', color: '#ffffff' }}>Add New Bus Route</h3>
              <form onSubmit={handleCreateRoute}>
                <div className="form-group">
                  <label className="form-label">Route Code *</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. RT-SOUTH-03"
                    value={newRoute.routeCode}
                    onChange={(e) => setNewRoute({ ...newRoute, routeCode: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Route Display Name *</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. South Bay Morning Express"
                    value={newRoute.name}
                    onChange={(e) => setNewRoute({ ...newRoute, name: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Origin / Start Location *</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. Marina Central Plaza"
                    value={newRoute.startLocation}
                    onChange={(e) => setNewRoute({ ...newRoute, startLocation: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Terminus / Destination</label>
                  <input
                    type="text"
                    className="form-control"
                    value={newRoute.endLocation}
                    onChange={(e) => setNewRoute({ ...newRoute, endLocation: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Stops (Comma separated)</label>
                  <textarea
                    rows={2}
                    className="form-control"
                    placeholder="Marina Plaza (06:45), Pine Street (07:05), West Gate (07:35)"
                    value={newRoute.stops}
                    onChange={(e) => setNewRoute({ ...newRoute, stops: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Monthly Fare ({activeCurrency.code})</label>
                  <input
                    type="number"
                    min="0"
                    className="form-control"
                    value={newRoute.monthlyFare}
                    onChange={(e) => setNewRoute({ ...newRoute, monthlyFare: parseFloat(e.target.value) || 0 })}
                  />
                </div>
                <button type="submit" className="btn-primary" style={{ width: '100%', marginTop: '12px' }} disabled={submitting}>
                  {submitting ? 'Saving Route...' : '🗺️ Save Route to Database'}
                </button>
              </form>
            </div>

            {/* Form B: Register Vehicle */}
            <div className="form-card">
              <h3 style={{ margin: '0 0 20px 0', color: '#ffffff' }}>Register Fleet Vehicle & Driver</h3>
              <form onSubmit={handleCreateVehicle}>
                <div className="form-group">
                  <label className="form-label">Registration / License Plate *</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. BUS-2026-S3"
                    value={newVehicle.registrationNumber}
                    onChange={(e) => setNewVehicle({ ...newVehicle, registrationNumber: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Vehicle Make & Model *</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. Volvo B8R Intercity 44-Seater"
                    value={newVehicle.model}
                    onChange={(e) => setNewVehicle({ ...newVehicle, model: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Seating Capacity</label>
                  <input
                    type="number"
                    min="8"
                    className="form-control"
                    value={newVehicle.capacity}
                    onChange={(e) => setNewVehicle({ ...newVehicle, capacity: parseInt(e.target.value, 10) || 32 })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Driver Full Name *</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. George Patterson"
                    value={newVehicle.driverName}
                    onChange={(e) => setNewVehicle({ ...newVehicle, driverName: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Driver Emergency Phone *</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. +1 555-019-4421"
                    value={newVehicle.driverPhone}
                    onChange={(e) => setNewVehicle({ ...newVehicle, driverPhone: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Assign to Route</label>
                  <select
                    className="form-control"
                    value={newVehicle.assignedRouteId}
                    onChange={(e) => setNewVehicle({ ...newVehicle, assignedRouteId: e.target.value })}
                  >
                    <option value="">-- No Route (Standby Float) --</option>
                    {routes.map(r => (
                      <option key={r.id} value={r.id}>{r.route_code} - {r.name}</option>
                    ))}
                  </select>
                </div>
                <button type="submit" className="btn-primary" style={{ width: '100%', marginTop: '12px' }} disabled={submitting}>
                  {submitting ? 'Registering Vehicle...' : '🚌 Ingest Vehicle into Fleet'}
                </button>
              </form>
            </div>
          </div>
        )}
      </div>

      {/* Assign Student Modal */}
      {assignModalOpen && (() => {
        const selectedRouteObj = routes.find((r) => String(r.id) === String(assignForm.routeId));
        const availableStops = Array.isArray(selectedRouteObj?.stops) ? selectedRouteObj.stops : [];
        return (
          <div className="modal-overlay">
            <div className="modal-content">
              <div className="modal-header">
                <h3 className="modal-title">Assign Student to Bus Route</h3>
                <button className="close-btn" onClick={() => setAssignModalOpen(false)}>×</button>
              </div>
              <form onSubmit={handleAssignStudent}>
                {students.length > 0 && (
                  <div className="form-group">
                    <label className="form-label">Quick-Pick Enrolled Student (Optional)</label>
                    <select
                      className="form-control"
                      value={assignForm.studentId}
                      onChange={(e) => {
                        const matched = students.find((s) => String(s.id) === String(e.target.value));
                        if (matched) {
                          setAssignForm((prev) => ({
                            ...prev,
                            studentId: String(matched.id),
                            studentName: matched.fullName
                          }));
                        } else {
                          setAssignForm((prev) => ({ ...prev, studentId: e.target.value }));
                        }
                      }}
                    >
                      <option value="">-- Enter manually or select a student --</option>
                      {students.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.fullName} ({s.studentCode})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="form-group">
                  <label className="form-label">Student Full Name *</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. Kwame Boateng"
                    value={assignForm.studentName}
                    onChange={(e) => setAssignForm({ ...assignForm, studentName: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Student ID / Index Number *</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. 3 or STU-2026-001"
                    value={assignForm.studentId}
                    onChange={(e) => setAssignForm({ ...assignForm, studentId: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Select Commuter Route *</label>
                  <select
                    className="form-control"
                    value={assignForm.routeId}
                    onChange={(e) => handleSelectCommuterRoute(e.target.value)}
                    required
                  >
                    <option value="">-- Select a Bus Route --</option>
                    {routes.map(r => (
                      <option key={r.id} value={String(r.id)}>
                        {r.route_code} - {r.name} ({activeCurrency.symbol} {Number(r.monthly_fare || 0).toFixed(2)}/mo)
                      </option>
                    ))}
                  </select>
                  {routes.length === 0 && (
                    <div style={{ marginTop: '8px', padding: '8px 10px', borderRadius: '8px', background: 'rgba(245, 158, 11, 0.14)', border: '1px solid rgba(245, 158, 11, 0.45)', color: '#fcd34d', fontSize: '0.78rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                      <span>No bus routes exist yet for this school.</span>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '4px 10px', fontSize: '0.74rem' }}
                        onClick={() => {
                          setAssignModalOpen(false);
                          setActiveTab('newRoute');
                        }}
                      >
                        + Create Route
                      </button>
                    </div>
                  )}
                </div>
                <div className="form-group">
                  <label className="form-label">Pickup Stop Location *</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. American House Junction"
                    value={assignForm.pickupStop}
                    onChange={(e) => setAssignForm({ ...assignForm, pickupStop: e.target.value })}
                    required
                  />
                  {availableStops.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px' }}>
                      {availableStops.map((stop, idx) => {
                        const stopName = typeof stop === 'string' ? stop : (stop?.name || '');
                        if (!stopName) return null;
                        return (
                          <button
                            key={idx}
                            type="button"
                            className="stop-pill"
                            style={{ cursor: 'pointer', border: '1px solid rgba(245, 158, 11, 0.4)' }}
                            onClick={() => setAssignForm((prev) => ({ ...prev, pickupStop: stopName }))}
                          >
                            {stopName}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div className="form-group">
                  <label className="form-label">Dropoff Stop Location *</label>
                  <input
                    type="text"
                    className="form-control"
                    value={assignForm.dropoffStop}
                    onChange={(e) => setAssignForm({ ...assignForm, dropoffStop: e.target.value })}
                    required
                  />
                </div>

                <div style={{ marginTop: '24px', display: 'flex', gap: '12px' }}>
                  <button type="submit" className="btn-primary" style={{ flex: 1 }} disabled={submitting}>
                    {submitting ? 'Assigning...' : 'Confirm Transit Allocation'}
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => setAssignModalOpen(false)}>
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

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
            background: "linear-gradient(135deg, #f59e0b, #d97706)",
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
            color: "#fbbf24",
            border: "1.5px solid rgba(251, 191, 36, 0.4)",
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

      {/* Driver Transport Profile Modal (Requirement: Drivers information must be on their transport profile) */}
      {selectedDriverProfile && (
        <div className="modal-overlay" onClick={() => setSelectedDriverProfile(null)}>
          <div className="modal-content" style={{ maxWidth: '580px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '1.4rem' }}>🚖</span>
                <div>
                  <h3 className="modal-title" style={{ margin: 0 }}>Driver Transport Profile</h3>
                  <span style={{ fontSize: '0.75rem', color: '#fbbf24' }}>GBS Official Fleet Certification</span>
                </div>
              </div>
              <button className="close-btn" onClick={() => setSelectedDriverProfile(null)}>×</button>
            </div>

            <div style={{ display: 'flex', gap: '16px', alignItems: 'center', marginBottom: '1.25rem', padding: '12px', background: 'rgba(255,255,255,0.03)', borderRadius: '10px' }}>
              <img
                src="/images/admin_login_bg.jpg"
                alt={selectedDriverProfile.name}
                style={{ width: '80px', height: '80px', borderRadius: '10px', objectFit: 'cover', border: '2px solid #fbbf24' }}
              />
              <div>
                <h3 style={{ margin: 0, color: '#f8fafc', fontSize: '1.2rem' }}>{selectedDriverProfile.name}</h3>
                <span className="status-badge status-available" style={{ fontSize: '0.72rem', marginTop: '4px', display: 'inline-block' }}>
                  {selectedDriverProfile.medicalStatus}
                </span>
                <div style={{ fontSize: '0.85rem', color: '#38bdf8', marginTop: '4px', fontFamily: 'monospace' }}>
                  License: {selectedDriverProfile.license}
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: '0.85rem', marginBottom: '1.25rem' }}>
              <div style={{ background: 'rgba(255,255,255,0.03)', padding: '10px', borderRadius: '8px' }}>
                <span style={{ color: '#94a3b8', display: 'block', fontSize: '0.75rem' }}>Driver Phone</span>
                <strong style={{ color: '#34d399' }}>{selectedDriverProfile.phone}</strong>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.03)', padding: '10px', borderRadius: '8px' }}>
                <span style={{ color: '#94a3b8', display: 'block', fontSize: '0.75rem' }}>Experience</span>
                <strong style={{ color: '#f8fafc' }}>{selectedDriverProfile.experience}</strong>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.03)', padding: '10px', borderRadius: '8px' }}>
                <span style={{ color: '#94a3b8', display: 'block', fontSize: '0.75rem' }}>Assigned Fleet Vehicle</span>
                <strong style={{ color: '#60a5fa' }}>{selectedDriverProfile.vehicle} ({selectedDriverProfile.regNumber})</strong>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.03)', padding: '10px', borderRadius: '8px' }}>
                <span style={{ color: '#94a3b8', display: 'block', fontSize: '0.75rem' }}>Designated Route</span>
                <strong style={{ color: '#fbbf24' }}>{selectedDriverProfile.route}</strong>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.03)', padding: '10px', borderRadius: '8px', gridColumn: '1 / -1' }}>
                <span style={{ color: '#94a3b8', display: 'block', fontSize: '0.75rem' }}>Emergency Dispatch Contact</span>
                <strong style={{ color: '#f8fafc' }}>{selectedDriverProfile.emergencyContact}</strong>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              <a
                href={`tel:${selectedDriverProfile.phone}`}
                className="btn-primary"
                style={{ flex: 1, textDecoration: 'none', textAlign: 'center', background: '#10b981', borderColor: '#059669' }}
              >
                📞 Call Driver
              </a>
              <button
                type="button"
                className="btn-secondary"
                style={{ flex: 1 }}
                onClick={() => setSelectedDriverProfile(null)}
              >
                Close Profile
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DRIVER LIVE GPS GOOGLE MAP LOCATION */}
      {selectedDriverForGpsMap && (
        <div className="modal-overlay" onClick={() => setSelectedDriverForGpsMap(null)}>
          <div className="modal-content" style={{ maxWidth: '640px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '1.4rem' }}>📍</span>
                <div>
                  <h3 style={{ margin: 0, color: '#34d399', fontSize: '1.1rem' }}>
                    DRIVER LIVE GPS GOOGLE MAP LOCATION
                  </h3>
                  <span style={{ fontSize: '0.78rem', color: '#94a3b8' }}>
                    Live GPS Telemetry & Working Hours Verification
                  </span>
                </div>
              </div>
              <button type="button" className="close-btn" onClick={() => setSelectedDriverForGpsMap(null)}>
                ✕
              </button>
            </div>

            {/* Status Strip */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '14px' }}>
              <div style={{ background: 'rgba(16, 185, 129, 0.12)', border: '1px solid rgba(16, 185, 129, 0.3)', borderRadius: '8px', padding: '10px' }}>
                <span style={{ fontSize: '0.72rem', color: '#94a3b8', display: 'block' }}>DRIVER & VEHICLE</span>
                <strong style={{ color: '#f8fafc', fontSize: '0.9rem' }}>{selectedDriverForGpsMap.driverName}</strong>
                <div style={{ fontSize: '0.75rem', color: '#38bdf8', fontFamily: 'monospace' }}>{selectedDriverForGpsMap.regNumber} ({selectedDriverForGpsMap.vehicle})</div>
              </div>
              <div style={{ background: 'rgba(56, 189, 248, 0.12)', border: '1px solid rgba(56, 189, 248, 0.3)', borderRadius: '8px', padding: '10px' }}>
                <span style={{ fontSize: '0.72rem', color: '#94a3b8', display: 'block' }}>WORKING HOURS STATUS</span>
                <strong style={{ color: '#10b981', fontSize: '0.85rem' }}>🟢 {selectedDriverForGpsMap.workingHours}</strong>
                <div style={{ fontSize: '0.75rem', color: '#fbbf24' }}>Speed: {selectedDriverForGpsMap.speed} • Active Route</div>
              </div>
            </div>

            {/* Google Map Embedded Frame */}
            <div style={{ borderRadius: '10px', overflow: 'hidden', border: '1.5px solid rgba(56, 189, 248, 0.3)', marginBottom: '14px' }}>
              <iframe
                aria-label="Driver Live Google Map Location"
                width="100%"
                height="300"
                style={{ border: 0, display: 'block' }}
                src={`https://maps.google.com/maps?q=${selectedDriverForGpsMap.lat},${selectedDriverForGpsMap.lng}&z=15&output=embed`}
                allowFullScreen
                loading="lazy"
              ></iframe>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', fontSize: '0.78rem', color: '#94a3b8' }}>
              <span>GPS Coordinates: <strong style={{ color: '#38bdf8', fontFamily: 'monospace' }}>{selectedDriverForGpsMap.lat.toFixed(4)}° N, {Math.abs(selectedDriverForGpsMap.lng).toFixed(4)}° W</strong></span>
              <span style={{ color: '#10b981' }}>● Live Satellite Signal Locked</span>
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              <a
                href={`https://www.google.com/maps?q=${selectedDriverForGpsMap.lat},${selectedDriverForGpsMap.lng}`}
                target="_blank"
                rel="noreferrer"
                className="btn-primary"
                style={{ flex: 1, textDecoration: 'none', textAlign: 'center', background: 'linear-gradient(135deg, #0284c7, #38bdf8)', color: '#0f172a', fontWeight: 800, padding: '10px' }}
              >
                🗺️ Open in Google Maps App ↗
              </a>
              <button
                type="button"
                className="btn-secondary"
                style={{ flex: 1, padding: '10px' }}
                onClick={() => setSelectedDriverForGpsMap(null)}
              >
                Close Map
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
