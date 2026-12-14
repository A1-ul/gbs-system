import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Bell,
  Building2,
  CreditCard,
  Globe2,
  HardDrive,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Search,
  Send,
  Server,
  Shield,
  ShieldAlert,
  X
} from 'lucide-react';
import { centralApi, type DeveloperProfile } from './lib/apiClient';
import { DeveloperAuthGate } from './pages/DeveloperAuthGate';
import { ExecutiveOverviewView } from './views/ExecutiveOverviewView';
import { SystemsRegistryView } from './views/SystemsRegistryView';
import { TenantsDirectoryView } from './views/TenantsDirectoryView';
import { CommandCenterView } from './views/CommandCenterView';
import { SocSecurityView } from './views/SocSecurityView';
import { BillingLicensingView } from './views/BillingLicensingView';
import { CurrencyMapsView } from './views/CurrencyMapsView';
import { CommsPoliciesView } from './views/CommsPoliciesView';
import { AuditMonitoringView } from './views/AuditMonitoringView';
import { BackupsDrDeploymentsView } from './views/BackupsDrDeploymentsView';
import { GovernanceVaultView } from './views/GovernanceVaultView';

interface NavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Executive Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'systems', label: 'System Registry & SDK', icon: <Server className="w-4 h-4" /> },
  { id: 'tenants', label: 'Global Tenants & Queue', icon: <Building2 className="w-4 h-4" /> },
  { id: 'commands', label: 'Command Orchestration', icon: <Send className="w-4 h-4" /> },
  { id: 'soc', label: 'SOC & Security Ops', icon: <ShieldAlert className="w-4 h-4" /> },
  { id: 'billing-licensing', label: 'Pricing, Billing & Licenses', icon: <CreditCard className="w-4 h-4" /> },
  { id: 'currency-maps', label: 'Currency, i18n & Maps', icon: <Globe2 className="w-4 h-4" /> },
  { id: 'comms-policies', label: 'Conferencing & Policies', icon: <MessageSquare className="w-4 h-4" /> },
  { id: 'audit-monitoring', label: 'Audit Ledger & Health', icon: <Activity className="w-4 h-4" /> },
  { id: 'backups-dr', label: 'Backups, DR & Releases', icon: <HardDrive className="w-4 h-4" /> },
  { id: 'governance', label: 'Governance, RBAC & Vault', icon: <Lock className="w-4 h-4" /> }
];

export function App() {
  const [developer, setDeveloper] = useState<DeveloperProfile | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [activeView, setActiveView] = useState('overview');
  const [viewHistory, setViewHistory] = useState<Array<{ viewId: string; scrollY: number }>>([]);
  const [globalSearch, setGlobalSearch] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [openAlerts, setOpenAlerts] = useState<Array<{ id: string; incidentRef: string; eventType: string; severity: string }>>([]);
  const mainScrollRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    void (async () => {
      const refreshed = await centralApi.refreshSession();
      if (refreshed) {
        const me = await centralApi.get<{ developer: DeveloperProfile }>('/api/v1/identity/me');
        if (me.ok && me.data?.developer) {
          setDeveloper(me.data.developer);
        }
      }
      setCheckingSession(false);
    })();
  }, []);

  useEffect(() => {
    if (!developer) return;
    void (async () => {
      const res = await centralApi.get<{ incidents?: typeof openAlerts }>('/api/v1/soc/incidents?status=OPEN&limit=10');
      if (res.ok && res.data?.incidents) {
        setOpenAlerts(res.data.incidents);
      }
    })();
  }, [developer, activeView]);

  const navigateTo = (nextView: string) => {
    if (nextView === activeView) {
      setMobileMenuOpen(false);
      return;
    }
    const currentScroll = mainScrollRef.current?.scrollTop ?? window.scrollY ?? 0;
    setViewHistory((prev) => [...prev.slice(-19), { viewId: activeView, scrollY: currentScroll }]);
    setActiveView(nextView);
    setMobileMenuOpen(false);
    requestAnimationFrame(() => {
      if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
    });
  };

  const handleBack = () => {
    if (viewHistory.length === 0) return;
    const last = viewHistory[viewHistory.length - 1];
    setViewHistory((prev) => prev.slice(0, -1));
    setActiveView(last.viewId);
    requestAnimationFrame(() => {
      if (mainScrollRef.current) {
        mainScrollRef.current.scrollTop = last.scrollY;
      }
    });
  };

  const handleSignOut = async () => {
    await centralApi.post('/api/v1/identity/logout', {});
    centralApi.setAccessToken(null);
    setDeveloper(null);
    setViewHistory([]);
    setActiveView('overview');
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-gbs-dark text-white flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <Shield className="w-10 h-10 text-gbs-goldBright mx-auto animate-pulse" />
          <div className="font-display font-bold text-lg">GBS Central Control Plane</div>
          <div className="text-xs text-stone-300">Verifying encrypted developer session…</div>
        </div>
      </div>
    );
  }

  if (!developer) {
    return <DeveloperAuthGate onAuthenticated={(dev) => setDeveloper(dev)} />;
  }

  const renderActiveView = () => {
    switch (activeView) {
      case 'overview':
        return <ExecutiveOverviewView onNavigate={navigateTo} />;
      case 'systems':
        return <SystemsRegistryView globalSearch={globalSearch} />;
      case 'tenants':
        return <TenantsDirectoryView globalSearch={globalSearch} />;
      case 'commands':
        return <CommandCenterView />;
      case 'soc':
        return <SocSecurityView globalSearch={globalSearch} />;
      case 'billing-licensing':
        return <BillingLicensingView />;
      case 'currency-maps':
        return <CurrencyMapsView />;
      case 'comms-policies':
        return <CommsPoliciesView />;
      case 'audit-monitoring':
        return <AuditMonitoringView globalSearch={globalSearch} />;
      case 'backups-dr':
        return <BackupsDrDeploymentsView />;
      case 'governance':
        return <GovernanceVaultView />;
      default:
        return <ExecutiveOverviewView onNavigate={navigateTo} />;
    }
  };

  return (
    <div className="min-h-screen flex bg-gbs-ivory text-gbs-ink">
      {/* Desktop & Mobile Responsive Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-68 bg-gbs-maroon text-white flex flex-col border-r border-gbs-gold/30 transform transition-transform lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-4 border-b border-white/15 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-gbs-gold text-gbs-dark flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs font-display font-bold tracking-wider text-gbs-goldBright uppercase">
                GBS Central
              </div>
              <div className="text-[11px] text-stone-200 leading-tight">Layer A Control Plane</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1 rounded hover:bg-white/10"
            aria-label="Close navigation menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1" aria-label="Control Plane navigation">
          {NAV_ITEMS.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left text-sm font-display font-bold transition-colors ${
                  active
                    ? 'bg-gbs-gold text-gbs-dark shadow-sm'
                    : 'text-stone-100 hover:bg-white/10'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/15 text-xs space-y-1 bg-gbs-dark/50">
          <div className="font-display font-bold text-gbs-goldBright truncate">{developer.fullName}</div>
          <div className="font-mono text-[11px] text-stone-300 truncate">{developer.email}</div>
          <div className="inline-block mt-1 px-2 py-0.5 rounded bg-white/10 border border-gbs-gold/40 font-mono text-[10px] font-bold text-gbs-goldBright">
            {developer.role}
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 h-screen">
        <header className="bg-white border-b border-stone-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden gbs-btn-secondary p-2"
              aria-label="Open navigation menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            {viewHistory.length > 0 && (
              <button type="button" onClick={handleBack} className="gbs-btn-secondary text-xs py-1.5 px-2.5">
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
            )}
            <div className="relative flex-1 max-w-md hidden sm:block">
              <Search className="w-4 h-4 text-gbs-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Global search across tenants, systems, SOC, audit…"
                aria-label="Global Control Plane search"
                className="gbs-input pl-9 py-1.5 text-xs"
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="gbs-btn-secondary py-1.5 px-2.5 text-xs relative"
                aria-label="Open security notifications"
              >
                <Bell className="w-4 h-4 text-gbs-maroon" />
                <span className="font-mono font-bold">{openAlerts.length}</span>
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white border border-stone-300 rounded-xl shadow-xl z-50 p-3 space-y-2">
                  <div className="flex items-center justify-between border-b border-stone-200 pb-2">
                    <span className="font-display font-bold text-xs text-gbs-maroon uppercase">
                      Live SOC Notifications ({openAlerts.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        navigateTo('soc');
                      }}
                      className="text-xs font-display font-bold text-gbs-maroon underline"
                    >
                      Open SOC
                    </button>
                  </div>
                  {openAlerts.length === 0 ? (
                    <div className="text-xs text-gbs-muted py-2">No open SOC alerts.</div>
                  ) : (
                    openAlerts.slice(0, 5).map((al) => (
                      <div key={al.id} className="text-xs p-2 rounded bg-gbs-ivory border border-stone-200">
                        <div className="font-mono font-bold text-red-800">
                          {al.severity} • {al.eventType}
                        </div>
                        <div className="font-mono text-[11px] text-gbs-muted">{al.incidentRef}</div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            <button type="button" onClick={handleSignOut} className="gbs-btn-secondary py-1.5 px-3 text-xs">
              <LogOut className="w-3.5 h-3.5 text-gbs-maroon" />
              Sign Out
            </button>
          </div>
        </header>

        <main ref={mainScrollRef} className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <div className="max-w-7xl mx-auto">{renderActiveView()}</div>
        </main>

        <footer className="bg-white border-t border-stone-200 px-6 py-2 text-[11px] text-gbs-muted flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span>© {new Date().getFullYear()} GBS Company of Management System • Intelligence Talks to Wisdom</span>
          <span className="font-mono">Layer A Independent Control Plane • All Actions Cryptographically Audited</span>
        </footer>
      </div>
    </div>
  );
}

export default App;
