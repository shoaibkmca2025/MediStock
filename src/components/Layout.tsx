import React, { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ClipboardCheck,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  Package,
  Pill,
  RefreshCw,
  Settings,
  ShieldAlert,
  Sun,
  TrendingUp,
  Truck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useMedistock } from '../context/MedistockContext';
import { ScreenId } from '../types/medistock';

interface LayoutProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({ title, subtitle, children }) => {
  const {
    activeScreen,
    setActiveScreen,
    activeUser,
    storeConfig,
    alerts,
    staff,
    entitlements,
    isStoreSuspended,
    isOnline,
    toggleOnline,
    sessionExpired,
    expireSession,
    reauthenticateSession,
    signOut,
    signInAsUser,
    darkMode,
    toggleDarkMode,
    can,
    toasts,
    dismissToast,
    uncertainCommit,
    resolveUncertainCommit,
    setPurchasesInitialTab,
    setSalesInitialTab,
    setSelectedPoIdForReceiving,
    simulateNextCommitFailure,
    setSimulateNextCommitFailure,
  } = useMedistock();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const unresolvedAlertsCount = alerts.filter((a) => !a.resolved).length;
  const activeEntitlement = entitlements.find((e) => e.storeId === storeConfig.storeId);

  const navItems: Array<{
    id: ScreenId;
    label: string;
    icon: React.ReactNode;
    visible: boolean;
    badge?: number;
  }> = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: <LayoutDashboard className="w-4 h-4 shrink-0" />,
      visible: can('VIEW_DASHBOARD'),
    },
    {
      id: 'onboarding',
      label: 'Setup Guide',
      icon: <ClipboardCheck className="w-4 h-4 shrink-0" />,
      visible: activeUser.role === 'OWNER',
    },
    {
      id: 'inventory',
      label: 'Inventory',
      icon: <Package className="w-4 h-4 shrink-0" />,
      visible: can('VIEW_INVENTORY'),
    },
    {
      id: 'purchases',
      label: 'Purchases',
      icon: <Truck className="w-4 h-4 shrink-0" />,
      visible: can('VIEW_PURCHASES'),
    },
    {
      id: 'sales',
      label: 'Sales',
      icon: <PointOfSaleIcon />,
      visible: can('MAKE_SALE') || activeUser.role === 'OWNER',
    },
    {
      id: 'insights',
      label: 'Insights',
      icon: <TrendingUp className="w-4 h-4 shrink-0" />,
      visible: can('VIEW_INSIGHTS'),
    },
    {
      id: 'alerts',
      label: 'Alerts',
      icon: <Bell className="w-4 h-4 shrink-0" />,
      visible: can('VIEW_ALERTS'),
      badge: unresolvedAlertsCount,
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: <Settings className="w-4 h-4 shrink-0" />,
      visible: can('MANAGE_SETTINGS'),
    },
    {
      id: 'ops',
      label: 'Platform Ops',
      icon: <ShieldAlert className="w-4 h-4 shrink-0" />,
      visible: can('PLATFORM_OPS'),
    },
  ];

  const handleNavClick = (id: ScreenId) => {
    setActiveScreen(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-light-surface dark:bg-[#11131B] text-light-on-surface dark:text-[#E2E1ED]">
      {/* Persistent Left Navigation Rail */}
      <aside className="no-print w-full lg:w-64 shrink-0 bg-light-surface-container-lowest dark:bg-[#0C0E16] border-b lg:border-b-0 lg:border-r border-light-outline-variant dark:border-[#434655] flex flex-col justify-between lg:min-h-screen">
        <div>
          <div className="px-4 py-4 border-b border-light-outline-variant dark:border-[#434655] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
                <Pill className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span className="font-headline font-bold text-base tracking-tight text-light-on-surface dark:text-[#E2E1ED] block leading-none">
                  Medistock
                </span>
                <span className="font-label text-[11px] font-medium text-light-on-surface-variant dark:text-[#C4C5D7] block mt-1 truncate">
                  {activeUser.role === 'PLATFORM_OPS' ? 'Platform Control Plane' : storeConfig.storeName}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation"
              className="lg:hidden p-1.5 rounded border border-light-outline-variant dark:border-[#434655] text-light-on-surface-variant dark:text-[#C4C5D7]"
            >
              <Menu className="w-4 h-4" />
            </button>
          </div>

          <nav
            aria-label="Primary"
            className={`${mobileMenuOpen ? 'flex' : 'hidden'} lg:flex flex-col gap-1 p-2`}
          >
            {navItems
              .filter((item) => item.visible)
              .map((item) => {
                const isActive = activeScreen === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded text-left text-[13px] font-semibold transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-light-surface-container-low dark:bg-[#1E1F27] text-light-primary dark:text-[#B7C4FF] border border-light-outline-variant dark:border-[#434655]'
                        : 'text-light-on-surface-variant dark:text-[#C4C5D7] hover:bg-light-surface-container-low dark:hover:bg-[#1A1B23] hover:text-light-on-surface dark:hover:text-[#E2E1ED]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className="inline-flex items-center justify-center min-w-5 px-1.5 py-0.5 rounded bg-light-error-container text-light-on-error-container text-[11px] font-semibold tabular-nums">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
          </nav>

          {/* Role & Resilience Test Controls (PRD F1-F8 / Edge Cases) */}
          <div className={`${mobileMenuOpen ? 'block' : 'hidden'} lg:block px-3 py-3 mt-2 border-t border-light-outline-variant dark:border-[#434655]`}>
            <label className="block text-[11px] font-semibold text-light-on-surface-variant dark:text-[#C4C5D7] mb-1">
              Active Role / Persona
              <select
                value={activeUser.id}
                onChange={(e) => signInAsUser(e.target.value)}
                className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#1A1B23] text-xs px-2 py-1.5 text-light-on-surface dark:text-[#E2E1ED]"
              >
                {staff.map((u) => (
                  <option key={u.id} value={u.id} disabled={!u.active}>
                    {u.name} ({u.role}){!u.active ? ' [Disabled]' : ''}
                  </option>
                ))}
              </select>
            </label>

            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={toggleOnline}
                className={`flex items-center justify-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                  isOnline
                    ? 'border-light-outline-variant dark:border-[#434655] text-light-on-surface-variant dark:text-[#C4C5D7] hover:bg-light-surface-container-low dark:hover:bg-[#1A1B23]'
                    : 'border-light-error bg-light-error-container text-light-on-error-container'
                }`}
                title="Toggle offline simulation (FR-OPS-01)"
              >
                {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                <span>{isOnline ? 'Online' : 'Offline'}</span>
              </button>
              <button
                type="button"
                onClick={expireSession}
                className="flex items-center justify-center gap-1 px-2 py-1 rounded border border-light-outline-variant dark:border-[#434655] text-[11px] font-medium text-light-on-surface-variant dark:text-[#C4C5D7] hover:bg-light-surface-container-low dark:hover:bg-[#1A1B23]"
                title="Simulate session timeout (FR-AUTH-02)"
              >
                <Lock className="w-3 h-3" />
                <span>Lock</span>
              </button>
            </div>

            <label className="mt-2 flex items-center gap-1.5 text-[11px] text-light-on-surface-variant dark:text-[#C4C5D7] cursor-pointer">
              <input
                type="checkbox"
                checked={simulateNextCommitFailure}
                onChange={(e) => setSimulateNextCommitFailure(e.target.checked)}
                className="rounded border-light-outline text-light-primary"
              />
              <span>Simulate next commit drop</span>
            </label>
          </div>
        </div>

        <div className={`${mobileMenuOpen ? 'flex' : 'hidden'} lg:flex flex-col gap-2.5 p-4 border-t border-light-outline-variant dark:border-[#434655] bg-light-surface-container-low dark:bg-[#1A1B23]`}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-light-on-surface dark:text-[#E2E1ED] tabular-nums">
              {isOnline ? 'Connected · Ledger synced' : 'Offline · Writes disabled'}
            </span>
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label="Toggle theme"
              className="p-1 rounded border border-light-outline-variant dark:border-[#434655] text-light-on-surface-variant dark:text-[#C4C5D7] hover:bg-light-surface-container-lowest dark:hover:bg-[#282932]"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-light-outline-variant dark:border-[#434655]">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-light-on-surface dark:text-[#E2E1ED] truncate">
                {activeUser.name}
              </p>
              <p className="text-[11px] text-light-on-surface-variant dark:text-[#C4C5D7] truncate">
                {activeUser.role} · {storeConfig.storeCode}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span
                className={`text-[11px] font-semibold px-1.5 py-0.5 rounded ${
                  activeEntitlement?.status === 'ACTIVE'
                    ? 'bg-success-container text-on-success-container'
                    : 'bg-light-error-container text-light-on-error-container'
                }`}
              >
                {activeEntitlement?.status === 'ACTIVE' ? 'Licensed' : activeEntitlement?.status || 'Pending'}
              </span>
              <button
                type="button"
                onClick={signOut}
                aria-label="Sign out"
                title="Sign out to Login screen"
                className="p-1 rounded text-light-on-surface-variant hover:text-light-error"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Shell */}
        <header className="no-print bg-light-surface-container-lowest dark:bg-[#0C0E16] border-b border-light-outline-variant dark:border-[#434655] px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-headline font-semibold text-2xl tracking-tight text-light-on-surface dark:text-[#E2E1ED]">
              {title}
            </h1>
            <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7] tabular-nums mt-0.5">
              {subtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {can('POST_RECEIPT') && (
              <button
                type="button"
                onClick={() => {
                  setPurchasesInitialTab('receive');
                  setSelectedPoIdForReceiving('PO-219');
                  setActiveScreen('purchases');
                }}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-light-surface-container-lowest dark:bg-[#1E1F27] text-light-on-surface dark:text-[#E2E1ED] border border-light-outline-variant dark:border-[#434655] hover:bg-light-surface-container-low dark:hover:bg-[#282932] text-[13px] font-semibold whitespace-nowrap transition-colors"
              >
                <Truck className="w-4 h-4" />
                <span>Receive Delivery</span>
              </button>
            )}

            {can('MAKE_SALE') && (
              <button
                type="button"
                onClick={() => {
                  setSalesInitialTab('counter');
                  setActiveScreen('sales');
                }}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container text-[13px] font-semibold whitespace-nowrap transition-colors"
              >
                <PointOfSaleIcon />
                <span>New Counter Sale</span>
              </button>
            )}
          </div>
        </header>

        {/* System Guard Banners */}
        {!isOnline && (
          <div
            role="alert"
            className="no-print bg-warning-container text-on-warning-container px-6 py-2.5 border-b border-warning/30 flex flex-wrap items-center justify-between gap-2 text-sm"
          >
            <div className="flex items-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>
                <strong>Offline mode active:</strong> Commits are disabled to prevent negative or duplicate stock. Local drafts are preserved safely.
              </span>
            </div>
            <button
              type="button"
              onClick={toggleOnline}
              className="px-3 py-1 rounded bg-warning text-white text-xs font-semibold"
            >
              Reconnect
            </button>
          </div>
        )}

        {isStoreSuspended && activeUser.role !== 'PLATFORM_OPS' && (
          <div
            role="alert"
            className="no-print bg-light-error-container text-light-on-error-container px-6 py-2.5 border-b border-light-error/30 flex flex-wrap items-center justify-between gap-2 text-sm"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                <strong>Store Suspended:</strong> New stock mutations are blocked. Historical reports and CSV exports remain accessible.
              </span>
            </div>
          </div>
        )}

        {uncertainCommit && (
          <div
            role="alert"
            className="no-print bg-light-surface-container-high dark:bg-[#282932] border-b border-light-primary px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
          >
            <div className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-light-primary shrink-0" />
              <div>
                <p className="font-semibold text-light-on-surface dark:text-[#E2E1ED]">
                  Pending Verification ({uncertainCommit.referenceId})
                </p>
                <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                  {uncertainCommit.summary} · Action Key: <span className="font-mono">{uncertainCommit.actionKey}</span>
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => resolveUncertainCommit('DISMISS')}
                className="px-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold"
              >
                Cancel Draft
              </button>
              <button
                type="button"
                onClick={() => resolveUncertainCommit('CHECK_STATUS')}
                className="px-3 py-1.5 rounded bg-light-primary text-light-on-primary text-xs font-semibold"
              >
                Verify Status & Safe Retry
              </button>
            </div>
          </div>
        )}

        {/* Main Content */}
        <main className="flex-1 p-6 max-w-7xl w-full mx-auto flex flex-col gap-6">
          {children}
        </main>
      </div>

      {/* Session Expired Re-Authentication Modal (FR-AUTH-02) */}
      {sessionExpired && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="session-expired-title"
          className="fixed inset-0 z-50 bg-light-inverse-surface/70 flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md max-w-md w-full p-6 flex flex-col gap-4">
            <div className="flex items-center gap-2.5 text-warning">
              <Lock className="w-5 h-5" />
              <h2 id="session-expired-title" className="font-headline font-semibold text-lg text-light-on-surface dark:text-[#E2E1ED]">
                Session Expired — Draft Preserved
              </h2>
            </div>
            <p className="text-sm text-light-on-surface-variant dark:text-[#C4C5D7]">
              Your session timed out before commit. Unsaved counter sale and receiving drafts are safely preserved for{' '}
              <strong>{activeUser.name}</strong> without automatic submission.
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant dark:border-[#434655]">
              <button
                type="button"
                onClick={signOut}
                className="px-4 py-2 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold"
              >
                Switch User
              </button>
              <button
                type="button"
                onClick={() => reauthenticateSession()}
                className="px-4 py-2 rounded bg-light-primary text-light-on-primary text-xs font-semibold"
              >
                Re-authenticate & Restore Draft
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Stack */}
      <div className="no-print fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-md">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className={`px-4 py-3 rounded-md border flex items-center justify-between gap-3 text-sm shadow-sm ${
              toast.tone === 'error'
                ? 'bg-light-error-container text-light-on-error-container border-light-error'
                : toast.tone === 'warning'
                ? 'bg-warning-container text-on-warning-container border-warning'
                : 'bg-light-inverse-surface text-light-inverse-on-surface border-light-outline'
            }`}
          >
            <div className="flex items-center gap-2">
              {toast.tone === 'error' ? (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span>{toast.text}</span>
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="opacity-70 hover:opacity-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

function PointOfSaleIcon() {
  // Using Receipt/ShoppingBag style from lucide or custom crisp icon if PointOfSale is unavailable
  return <PointOfSaleFallback />;
}

const PointOfSaleFallback: React.FC = () => (
  <svg
    className="w-4 h-4 shrink-0"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="2" y="4" width="20" height="12" rx="2" />
    <path d="M6 16v4" />
    <path d="M18 16v4" />
    <path d="M4 20h16" />
    <path d="M6 8h4" />
    <path d="M14 8h4" />
    <path d="M6 12h12" />
  </svg>
);
