import React from 'react';
import { ArrowRight, CheckCircle2, Circle } from 'lucide-react';
import { useMedistock } from '../../context/MedistockContext';

export const OnboardingChecklistScreen: React.FC = () => {
  const {
    entitlements,
    storeConfig,
    medicines,
    suppliers,
    batches,
    staff,
    sales,
    setActiveScreen,
    setInventoryInitialTab,
    setPurchasesInitialTab,
  } = useMedistock();

  const entitlement = entitlements.find((e) => e.storeId === storeConfig.storeId);
  const hasLicense = entitlement?.status === 'ACTIVE';
  const hasStoreConfig = Boolean(storeConfig.storeName && storeConfig.gstin && storeConfig.nearExpiryDays > 0);
  const hasCatalog = medicines.filter((m) => !m.archived).length > 0;
  const hasSuppliers = suppliers.filter((s) => s.active).length > 0;
  const hasOpeningBatches = batches.length > 0;
  const hasStaff = staff.filter((s) => s.role !== 'PLATFORM_OPS' && s.active).length >= 2;
  const hasCommittedSale = sales.some((s) => s.status !== 'VOIDED');

  const steps = [
    {
      id: 'lic',
      title: '1. Verify Store Purchase & One-Time License',
      description: `Entitlement ${entitlement?.licenseRef || 'Pending'} (${entitlement?.status || 'UNVERIFIED'})`,
      done: hasLicense,
      actionLabel: 'View License',
      onAction: () => setActiveScreen('settings'),
    },
    {
      id: 'cfg',
      title: '2. Configure Store Identity, GSTIN & Alert Thresholds',
      description: `${storeConfig.storeName} · ${storeConfig.currency} · Near-expiry ${storeConfig.nearExpiryDays}d`,
      done: hasStoreConfig,
      actionLabel: 'Edit Store Settings',
      onAction: () => setActiveScreen('settings'),
    },
    {
      id: 'cat',
      title: '3. Add Medicines & Pack-to-Base-Unit Conversions',
      description: `${medicines.filter((m) => !m.archived).length} active SKUs in store catalog`,
      done: hasCatalog,
      actionLabel: 'Manage Catalog',
      onAction: () => {
        setInventoryInitialTab('catalog');
        setActiveScreen('inventory');
      },
    },
    {
      id: 'sup',
      title: '4. Register Wholesaler & Supplier Directory',
      description: `${suppliers.filter((s) => s.active).length} active wholesalers configured`,
      done: hasSuppliers,
      actionLabel: 'Open Suppliers',
      onAction: () => {
        setPurchasesInitialTab('suppliers');
        setActiveScreen('purchases');
      },
    },
    {
      id: 'bat',
      title: '5. Record Controlled Opening Batches & Expiry Dates',
      description: `${batches.length} tracked batches with verified expiry & acquisition cost`,
      done: hasOpeningBatches,
      actionLabel: 'Record Opening Stock',
      onAction: () => {
        setInventoryInitialTab('batches');
        setActiveScreen('inventory');
      },
    },
    {
      id: 'stf',
      title: '6. Invite Counter & Inventory Staff (RBAC)',
      description: `${staff.filter((s) => s.role !== 'PLATFORM_OPS' && s.active).length} active store members`,
      done: hasStaff,
      actionLabel: 'Manage Staff Roles',
      onAction: () => setActiveScreen('settings'),
    },
    {
      id: 'sal',
      title: '7. Complete First Committed FEFO Counter Sale',
      description: `${sales.length} committed sale receipts recorded`,
      done: hasCommittedSale,
      actionLabel: 'Open Sales Counter',
      onAction: () => setActiveScreen('sales'),
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const pct = Math.round((completedCount / steps.length) * 100);

  return (
    <div className="flex flex-col gap-6">
      <section className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-headline font-semibold text-lg text-light-on-surface dark:text-[#E2E1ED]">
            Store Activation & Onboarding Checklist (Flow F1)
          </h2>
          <p className="text-sm text-light-on-surface-variant dark:text-[#C4C5D7] mt-1">
            Missing or invalid opening data remains a setup task; Medistock never fabricates opening stock or sales.
          </p>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right">
            <p className="font-headline font-bold text-2xl tabular-nums text-light-primary dark:text-[#B7C4FF]">
              {completedCount} / {steps.length}
            </p>
            <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7] tabular-nums">
              {pct}% Activation Complete
            </p>
          </div>
        </div>
      </section>

      <section className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md divide-y divide-light-outline-variant dark:divide-[#434655]">
        {steps.map((step) => (
          <div
            key={step.id}
            className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-light-surface-container-low dark:hover:bg-[#282932] transition-colors"
          >
            <div className="flex items-start gap-3">
              {step.done ? (
                <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" />
              ) : (
                <Circle className="w-5 h-5 text-light-outline shrink-0 mt-0.5" />
              )}
              <div>
                <h3 className="text-sm font-semibold text-light-on-surface dark:text-[#E2E1ED]">
                  {step.title}
                </h3>
                <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7] mt-0.5">
                  {step.description}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={step.onAction}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold text-light-on-surface dark:text-[#E2E1ED] hover:border-light-primary transition-colors"
            >
              <span>{step.actionLabel}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </section>
    </div>
  );
};
