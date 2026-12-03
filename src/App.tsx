/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Lock } from 'lucide-react';
import { MedistockProvider, useMedistock } from './context/MedistockContext';
import { Layout } from './components/Layout';
import { AuthScreen } from './components/screens/AuthScreen';
import { DashboardScreen } from './components/screens/DashboardScreen';
import { OnboardingChecklistScreen } from './components/screens/OnboardingChecklistScreen';
import { InventoryScreen } from './components/screens/InventoryScreen';
import { PurchasesScreen } from './components/screens/PurchasesScreen';
import { SalesScreen } from './components/screens/SalesScreen';
import { InsightsScreen } from './components/screens/InsightsScreen';
import { AlertsScreen } from './components/screens/AlertsScreen';
import { SettingsScreen } from './components/screens/SettingsScreen';
import { PlatformOpsScreen } from './components/screens/PlatformOpsScreen';
import { ScreenId } from './types/medistock';

const SCREEN_META: Record<ScreenId, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Store Overview',
    subtitle: 'Shree Ganesh Medicals (STR-04) · 03 Dec 2026 · Asia/Kolkata (INR ₹) · Ledger reconciled',
  },
  onboarding: {
    title: 'Store Activation & Setup Checklist',
    subtitle: 'Guided F1 onboarding · Verified license, catalog, opening batches, staff RBAC & first sale',
  },
  inventory: {
    title: 'Inventory & Batches',
    subtitle: 'Batch-level stock state, FEFO eligibility, movement ledger, physical counts & quarantine',
  },
  purchases: {
    title: 'Purchases & Receiving',
    subtitle: 'Atomic invoice posting, partial PO tracking, supplier ledger & quarantine handling',
  },
  sales: {
    title: 'Sales Counter & Returns',
    subtitle: 'FEFO batch enforcement, blocked-expiry safety, receipt printing & owner-reviewed returns',
  },
  insights: {
    title: 'Insights & Reorder Plan',
    subtitle: 'Monthly net sales reconciliation, data-coverage context, explainable reorder math & valuation reports',
  },
  alerts: {
    title: 'Alerts Center',
    subtitle: 'Acknowledging an expired alert logs owner review without removing sale blocks',
  },
  settings: {
    title: 'Store Settings & Audit',
    subtitle: 'Store configuration, staff RBAC roles, verified one-time license & immutable audit trail',
  },
  ops: {
    title: 'Platform Operations Console',
    subtitle: 'Restricted control plane · License verification, store suspension, scoped support & restore drills',
  },
};

const MedistockRouter: React.FC = () => {
  const { authenticated, activeScreen, setActiveScreen, activeUser, can, storeConfig } =
    useMedistock();

  if (!authenticated) {
    return <AuthScreen />;
  }

  const meta = SCREEN_META[activeScreen];
  const dynamicSubtitle =
    activeScreen === 'dashboard'
      ? `${storeConfig.storeName} (${storeConfig.storeCode}) · 03 Dec 2026 · ${storeConfig.timezone} (${storeConfig.currency} ₹) · Ledger reconciled`
      : meta.subtitle;

  const isAuthorized = (): boolean => {
    switch (activeScreen) {
      case 'dashboard':
        return can('VIEW_DASHBOARD');
      case 'onboarding':
        return activeUser.role === 'OWNER';
      case 'inventory':
        return can('VIEW_INVENTORY');
      case 'purchases':
        return can('VIEW_PURCHASES');
      case 'sales':
        return can('MAKE_SALE') || activeUser.role === 'OWNER';
      case 'insights':
        return can('VIEW_INSIGHTS');
      case 'alerts':
        return can('VIEW_ALERTS');
      case 'settings':
        return can('MANAGE_SETTINGS');
      case 'ops':
        return can('PLATFORM_OPS');
      default:
        return false;
    }
  };

  const renderScreen = () => {
    if (!isAuthorized()) {
      return (
        <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-8 max-w-lg mx-auto text-center flex flex-col items-center gap-3">
          <Lock className="w-8 h-8 text-light-error" />
          <h2 className="font-headline font-semibold text-lg">Access Restricted</h2>
          <p className="text-sm text-light-on-surface-variant dark:text-[#C4C5D7]">
            Your active role ({activeUser.role}) does not have permission to view this screen. Protected tenant or platform information is hidden.
          </p>
          <button
            type="button"
            onClick={() =>
              setActiveScreen(
                activeUser.role === 'PLATFORM_OPS'
                  ? 'ops'
                  : activeUser.role === 'COUNTER'
                  ? 'sales'
                  : 'dashboard'
              )
            }
            className="mt-2 px-4 py-2 rounded bg-light-primary text-light-on-primary text-xs font-semibold"
          >
            Return to Permitted Workspace
          </button>
        </div>
      );
    }

    switch (activeScreen) {
      case 'dashboard':
        return <DashboardScreen />;
      case 'onboarding':
        return <OnboardingChecklistScreen />;
      case 'inventory':
        return <InventoryScreen />;
      case 'purchases':
        return <PurchasesScreen />;
      case 'sales':
        return <SalesScreen />;
      case 'insights':
        return <InsightsScreen />;
      case 'alerts':
        return <AlertsScreen />;
      case 'settings':
        return <SettingsScreen />;
      case 'ops':
        return <PlatformOpsScreen />;
      default:
        return <DashboardScreen />;
    }
  };

  return (
    <Layout title={meta.title} subtitle={dynamicSubtitle}>
      {renderScreen()}
    </Layout>
  );
};

export default function App() {
  return (
    <MedistockProvider>
      <MedistockRouter />
    </MedistockProvider>
  );
}
