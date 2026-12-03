import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Mail,
  PackageX,
  ShieldAlert,
  ShoppingCart,
} from 'lucide-react';
import { useMedistock } from '../../context/MedistockContext';
import { formatDateTimeIST } from '../../utils/calculations';
import { AlertItem } from '../../types/medistock';

export const AlertsScreen: React.FC = () => {
  const {
    alerts,
    medicines,
    batches,
    purchaseOrders,
    storeConfig,
    can,
    acknowledgeAlert,
    updateStoreConfig,
    setActiveScreen,
    setInventoryInitialTab,
    setSelectedBatchDetailId,
    setPurchasesInitialTab,
    setSelectedPoIdForReceiving,
    createDraftPO,
    suppliers,
    pushToast,
  } = useMedistock();

  const [filterKind, setFilterKind] = useState<'all' | 'expired' | 'lowstock' | 'recalled'>('all');
  const [digestEmail, setDigestEmail] = useState(storeConfig.digestRecipient);
  const [digestEnabled, setDigestEnabled] = useState(storeConfig.emailDigestEnabled);

  useEffect(() => {
    setDigestEmail(storeConfig.digestRecipient);
    setDigestEnabled(storeConfig.emailDigestEnabled);
  }, [storeConfig.digestRecipient, storeConfig.emailDigestEnabled]);

  const activeAlerts = useMemo(() => alerts.filter((a) => !a.resolved), [alerts]);

  const filteredAlerts = useMemo(() => {
    return alerts.filter((a) => {
      if (filterKind === 'all') return true;
      if (filterKind === 'expired') return a.kind === 'EXPIRED' || a.kind === 'NEAR_EXPIRY';
      if (filterKind === 'lowstock') return a.kind === 'LOW_STOCK' || a.kind === 'STOCKOUT';
      if (filterKind === 'recalled') return a.kind === 'RECALL' || a.kind === 'QUARANTINE';
      return true;
    });
  }, [alerts, filterKind]);

  const handleAction = (alert: AlertItem) => {
    if (alert.kind === 'EXPIRED' || alert.kind === 'RECALL' || alert.kind === 'QUARANTINE') {
      setInventoryInitialTab('quarantine');
      if (alert.batchId) setSelectedBatchDetailId(alert.batchId);
      setActiveScreen('inventory');
      return;
    }
    if (alert.kind === 'NEAR_EXPIRY') {
      setInventoryInitialTab('batches');
      if (alert.batchId) setSelectedBatchDetailId(alert.batchId);
      setActiveScreen('inventory');
      return;
    }
    if (alert.kind === 'LOW_STOCK' || alert.kind === 'STOCKOUT') {
      const openPo = purchaseOrders.find(
        (po) =>
          (po.status === 'SENT' || po.status === 'PARTIAL') &&
          po.lines.some((l) => l.medicineId === alert.medicineId)
      );
      if (openPo && can('POST_RECEIPT')) {
        setPurchasesInitialTab('receive');
        setSelectedPoIdForReceiving(openPo.id);
        setActiveScreen('purchases');
        return;
      }
      if (can('EDIT_PO')) {
        const med = medicines.find((m) => m.id === alert.medicineId);
        const batch = batches.find((b) => b.medicineId === alert.medicineId);
        const sup = suppliers.find((s) => s.active);
        if (med && sup) {
          createDraftPO({
            supplierId: sup.id,
            expectedDate: '2026-12-07',
            lines: [
              {
                medicineId: med.id,
                orderedQty: Math.max(20, med.minThreshold),
                unitCostEstimate: batch?.unitCost || Number((med.salePrice * 0.75).toFixed(2)),
              },
            ],
            notes: `Triggered from alert ${alert.id}`,
          });
          setPurchasesInitialTab('orders');
          setActiveScreen('purchases');
        }
      }
    }
  };

  const handleSaveDigest = (e: React.FormEvent) => {
    e.preventDefault();
    updateStoreConfig({
      emailDigestEnabled: digestEnabled,
      digestRecipient: digestEmail,
    });
  };

  const handleSendTestDigest = () => {
    if (!digestEnabled) {
      pushToast('Enable email/messaging digest first before sending test summary.', 'warning');
      return;
    }
    pushToast(
      `Alert digest summary (${activeAlerts.length} active items) queued for ${digestEmail}. In-app alerts remain primary source of truth.`
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Filter Controls matching Alerts_Center.html */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap gap-1 bg-light-surface-container-lowest dark:bg-[#1E1F27] p-1 rounded border border-light-outline-variant dark:border-[#434655]">
          <button
            type="button"
            onClick={() => setFilterKind('all')}
            className={`px-3 py-1.5 rounded text-xs font-semibold transition-colors ${
              filterKind === 'all'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant dark:text-[#C4C5D7] hover:bg-light-surface-container-low dark:hover:bg-[#282932]'
            }`}
          >
            All ({alerts.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterKind('expired')}
            className={`px-3 py-1.5 rounded text-xs font-semibold transition-colors ${
              filterKind === 'expired'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant dark:text-[#C4C5D7] hover:bg-light-surface-container-low dark:hover:bg-[#282932]'
            }`}
          >
            Expired & Near Expiry ({alerts.filter((a) => a.kind === 'EXPIRED' || a.kind === 'NEAR_EXPIRY').length})
          </button>
          <button
            type="button"
            onClick={() => setFilterKind('lowstock')}
            className={`px-3 py-1.5 rounded text-xs font-semibold transition-colors ${
              filterKind === 'lowstock'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant dark:text-[#C4C5D7] hover:bg-light-surface-container-low dark:hover:bg-[#282932]'
            }`}
          >
            Low Stock & Stockout ({alerts.filter((a) => a.kind === 'LOW_STOCK' || a.kind === 'STOCKOUT').length})
          </button>
          <button
            type="button"
            onClick={() => setFilterKind('recalled')}
            className={`px-3 py-1.5 rounded text-xs font-semibold transition-colors ${
              filterKind === 'recalled'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant dark:text-[#C4C5D7] hover:bg-light-surface-container-low dark:hover:bg-[#282932]'
            }`}
          >
            Recall & Quarantine ({alerts.filter((a) => a.kind === 'RECALL' || a.kind === 'QUARANTINE').length})
          </button>
        </div>

        {can('MANAGE_SETTINGS') && (
          <button
            type="button"
            onClick={() => setActiveScreen('settings')}
            className="text-xs font-semibold text-light-primary dark:text-[#B7C4FF] hover:underline"
          >
            Configure Thresholds
          </button>
        )}
      </div>

      {/* Alert Rows */}
      <section className="flex flex-col gap-3">
        {filteredAlerts.length === 0 ? (
          <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-8 text-center">
            <CheckCircle2 className="w-8 h-8 text-success mx-auto mb-2" />
            <p className="text-sm font-semibold">No alerts in this category.</p>
            <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7] mt-1">
              Alerts resolve automatically when stock is replenished or non-sellable batches are disposed.
            </p>
          </div>
        ) : (
          filteredAlerts.map((alert) => {
            const openPo = purchaseOrders.find(
              (po) =>
                (po.status === 'SENT' || po.status === 'PARTIAL') &&
                po.lines.some((l) => l.medicineId === alert.medicineId)
            );
            let actionBtnLabel = 'Inspect';
            if (alert.kind === 'EXPIRED') actionBtnLabel = 'Dispose Batch';
            else if (alert.kind === 'NEAR_EXPIRY') actionBtnLabel = 'Inspect Batch';
            else if (alert.kind === 'RECALL' || alert.kind === 'QUARANTINE') actionBtnLabel = 'Review Quarantine';
            else if (openPo) actionBtnLabel = `Receive ${openPo.id}`;
            else actionBtnLabel = 'Create Draft PO';

            return (
              <article
                key={alert.id}
                className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3 min-w-0">
                  {alert.severity === 'CRITICAL' ? (
                    alert.kind === 'STOCKOUT' ? (
                      <PackageX className="w-5 h-5 text-light-error shrink-0 mt-0.5" />
                    ) : (
                      <ShieldAlert className="w-5 h-5 text-light-error shrink-0 mt-0.5" />
                    )
                  ) : alert.kind === 'NEAR_EXPIRY' ? (
                    <Clock className="w-5 h-5 text-warning shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-warning shrink-0 mt-0.5" />
                  )}

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-title font-semibold text-sm text-light-on-surface dark:text-[#E2E1ED]">
                        {alert.title}
                      </h2>
                      {alert.resolved && (
                        <span className="px-2 py-0.5 rounded bg-success-container text-on-success-container text-[11px] font-semibold">
                          Resolved
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7] mt-0.5">
                      {alert.detail}
                    </p>
                    <p className="text-[11px] text-light-on-surface-variant dark:text-[#C4C5D7] font-mono mt-1 tabular-nums">
                      Detected {formatDateTimeIST(alert.createdAt)}
                      {alert.acknowledgedBy && alert.acknowledgedAt
                        ? ` · Acknowledged by ${alert.acknowledgedBy} at ${formatDateTimeIST(alert.acknowledgedAt)}`
                        : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {(can('VIEW_INVENTORY') || can('POST_RECEIPT') || can('EDIT_PO')) && !alert.resolved && (
                    <button
                      type="button"
                      onClick={() => handleAction(alert)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold hover:bg-light-surface-container-low dark:hover:bg-[#282932]"
                    >
                      {(alert.kind === 'LOW_STOCK' || alert.kind === 'STOCKOUT') && !openPo && (
                        <ShoppingCart className="w-3.5 h-3.5" />
                      )}
                      <span>{actionBtnLabel}</span>
                    </button>
                  )}

                  {can('ACK_ALERT') && !alert.resolved && (
                    <button
                      type="button"
                      disabled={Boolean(alert.acknowledgedBy)}
                      onClick={() => acknowledgeAlert(alert.id)}
                      className={`px-3 py-1.5 rounded text-xs font-semibold ${
                        alert.acknowledgedBy
                          ? 'bg-light-surface-container dark:bg-[#282932] text-light-on-surface-variant dark:text-[#C4C5D7] cursor-not-allowed'
                          : 'bg-light-primary text-light-on-primary hover:bg-light-primary-container'
                      }`}
                    >
                      {alert.acknowledgedBy
                        ? `Acknowledged · ${alert.acknowledgedBy.split(' ')[0]}`
                        : 'Acknowledge'}
                    </button>
                  )}
                </div>
              </article>
            );
          })
        )}
      </section>

      {/* Optional Email / Messaging Alert Digest (FR-ALT-05 P1) */}
      {can('MANAGE_SETTINGS') && (
        <section className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-light-primary" />
              <h2 className="font-title font-semibold text-sm text-light-on-surface dark:text-[#E2E1ED]">
                Optional Daily Alert Digest (FR-ALT-05)
              </h2>
            </div>
            <span className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
              In-app alerts always remain the authoritative source of truth
            </span>
          </div>

          <form onSubmit={handleSaveDigest} className="flex flex-wrap items-end gap-3">
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer py-2">
              <input
                type="checkbox"
                checked={digestEnabled}
                onChange={(e) => setDigestEnabled(e.target.checked)}
                className="rounded border-light-outline text-light-primary"
              />
              <span>Opt-in to daily 08:00 IST digest</span>
            </label>

            <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7] flex-1 min-w-[220px]">
              Recipient Email / Contact
              <input
                type="email"
                value={digestEmail}
                onChange={(e) => setDigestEmail(e.target.value)}
                required
                className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-xs px-3 py-1.5"
              />
            </label>

            <button
              type="submit"
              className="px-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold hover:bg-light-surface-container-low dark:hover:bg-[#282932]"
            >
              Save Preference
            </button>
            <button
              type="button"
              onClick={handleSendTestDigest}
              className="px-3 py-1.5 rounded bg-light-primary text-light-on-primary text-xs font-semibold hover:bg-light-primary-container"
            >
              Send Test Digest
            </button>
          </form>
        </section>
      )}
    </div>
  );
};
