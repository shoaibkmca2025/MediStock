import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  LifeBuoy,
  RotateCcw,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { useMedistock } from '../../context/MedistockContext';
import { downloadCSV, formatDateTimeIST } from '../../utils/calculations';
import { SupportRequest, UserRole } from '../../types/medistock';

export const SettingsScreen: React.FC = () => {
  const {
    storeConfig,
    staff,
    invitations,
    auditEvents,
    entitlements,
    supportRequests,
    updateStoreConfig,
    inviteStaff,
    toggleStaffActive,
    changeStaffRole,
    createSupportRequest,
    toggleSupportConsent,
    setActiveScreen,
    resetDemoData,
    pushToast,
  } = useMedistock();

  // Store config form state
  const [form, setForm] = useState({ ...storeConfig });
  useEffect(() => {
    setForm({ ...storeConfig });
  }, [storeConfig]);
  const [showReceiptPreview, setShowReceiptPreview] = useState(false);

  // Invite staff modal
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('COUNTER');

  // Support request modal
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [supportType, setSupportType] = useState<SupportRequest['type']>('EXPORT_ARCHIVE');
  const [supportDesc, setSupportDesc] = useState('');

  // Audit filters (FR-AUD-02)
  const [auditActorFilter, setAuditActorFilter] = useState('ALL');
  const [auditActionFilter, setAuditActionFilter] = useState('ALL');

  const storeEntitlement = entitlements.find((e) => e.storeId === storeConfig.storeId);
  const tenantAuditEvents = useMemo(
    () => auditEvents.filter((a) => a.storeId === storeConfig.storeId && a.scope === 'TENANT'),
    [auditEvents, storeConfig.storeId]
  );

  const uniqueActors = useMemo(
    () => Array.from(new Set(tenantAuditEvents.map((a) => a.actorName))).sort(),
    [tenantAuditEvents]
  );
  const uniqueActions = useMemo(
    () => Array.from(new Set(tenantAuditEvents.map((a) => a.action))).sort(),
    [tenantAuditEvents]
  );

  const filteredAudit = useMemo(() => {
    return tenantAuditEvents.filter((a) => {
      if (auditActorFilter !== 'ALL' && a.actorName !== auditActorFilter) return false;
      if (auditActionFilter !== 'ALL' && a.action !== auditActionFilter) return false;
      return true;
    });
  }, [tenantAuditEvents, auditActorFilter, auditActionFilter]);

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    updateStoreConfig(form);
  };

  const handleInviteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = inviteStaff(inviteName, inviteEmail, inviteRole);
    if (res.ok) {
      setInviteName('');
      setInviteEmail('');
      setShowInviteModal(false);
    }
  };

  const handleSupportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!supportDesc.trim()) {
      pushToast('Please describe the correction, export, or closure request.', 'error');
      return;
    }
    const res = createSupportRequest(supportType, supportDesc);
    if (res.ok) {
      setSupportDesc('');
      setShowSupportModal(false);
    }
  };

  const handleExportAudit = () => {
    downloadCSV(
      `medistock_audit_${storeConfig.storeCode}.csv`,
      ['Timestamp (IST)', 'Correlation ID', 'Actor', 'Role', 'Action', 'Entity', 'Outcome', 'Reason'],
      filteredAudit.map((a) => [
        formatDateTimeIST(a.timestamp),
        a.correlationId,
        a.actorName,
        a.actorRole,
        a.action,
        a.entity,
        a.outcome,
        a.reason || '',
      ])
    );
    pushToast(`Audit log exported safely (${filteredAudit.length} events · AUD-EXP).`);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Store Configuration & License (matching Store_Settings___Audit.html) */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <form
          onSubmit={handleSaveConfig}
          className="lg:col-span-2 bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-5 flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-title font-semibold text-base text-light-on-surface dark:text-[#E2E1ED]">
              Store Configuration & Alert Thresholds
            </h2>
            <button
              type="button"
              onClick={() => setShowReceiptPreview(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-light-primary dark:text-[#B7C4FF] hover:underline"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview Receipt Header</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
              Store Name
              <input
                type="text"
                required
                value={form.storeName}
                onChange={(e) => setForm({ ...form, storeName: e.target.value })}
                className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-sm px-3 py-1.5 text-light-on-surface dark:text-[#E2E1ED]"
              />
            </label>
            <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
              Currency & Timezone
              <input
                type="text"
                readOnly
                value={`${form.currency} (₹) · ${form.timezone}`}
                className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-low dark:bg-[#1A1B23] text-sm px-3 py-1.5"
              />
            </label>
            <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
              GSTIN
              <input
                type="text"
                required
                value={form.gstin}
                onChange={(e) => setForm({ ...form, gstin: e.target.value })}
                className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] font-mono text-xs px-3 py-2"
              />
            </label>
            <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
              Drug License Number (DL)
              <input
                type="text"
                required
                value={form.dlNumber}
                onChange={(e) => setForm({ ...form, dlNumber: e.target.value })}
                className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] font-mono text-xs px-3 py-2"
              />
            </label>
            <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
              Near-Expiry Alert Window (Days)
              <input
                type="number"
                min={1}
                required
                value={form.nearExpiryDays}
                onChange={(e) => setForm({ ...form, nearExpiryDays: Number(e.target.value) })}
                className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] font-mono text-sm px-3 py-1.5 tabular-nums"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                Lead Days
                <input
                  type="number"
                  min={1}
                  required
                  value={form.defaultLeadDays}
                  onChange={(e) => setForm({ ...form, defaultLeadDays: Number(e.target.value) })}
                  className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] font-mono text-sm px-3 py-1.5 tabular-nums"
                />
              </label>
              <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                Safety Days
                <input
                  type="number"
                  min={0}
                  required
                  value={form.defaultSafetyDays}
                  onChange={(e) => setForm({ ...form, defaultSafetyDays: Number(e.target.value) })}
                  className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] font-mono text-sm px-3 py-1.5 tabular-nums"
                />
              </label>
            </div>
            <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
              Max Counter Staff Discount (%)
              <input
                type="number"
                min={0}
                max={25}
                required
                value={form.maxCounterDiscountPct}
                onChange={(e) => setForm({ ...form, maxCounterDiscountPct: Number(e.target.value) })}
                className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] font-mono text-sm px-3 py-1.5 tabular-nums"
              />
            </label>
            <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
              Month-Only Expiry Interpretation
              <select
                value={form.expiryInterpretation}
                onChange={(e) =>
                  setForm({
                    ...form,
                    expiryInterpretation: e.target.value as 'END_OF_MONTH' | 'FIRST_OF_MONTH',
                  })
                }
                className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-sm px-3 py-1.5"
              >
                <option value="END_OF_MONTH">Last day of expiry month (Domain Standard)</option>
                <option value="FIRST_OF_MONTH">First day of expiry month (Conservative)</option>
              </select>
            </label>
            <label className="sm:col-span-2 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
              Receipt Footer Note
              <input
                type="text"
                value={form.receiptFooter}
                onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })}
                className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-xs px-3 py-1.5"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-light-outline-variant dark:border-[#434655]">
            <button
              type="button"
              onClick={() => setActiveScreen('onboarding')}
              className="text-xs font-semibold text-light-primary dark:text-[#B7C4FF] hover:underline"
            >
              Open Onboarding Setup Checklist (F1)
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded bg-light-primary text-light-on-primary text-xs font-semibold hover:bg-light-primary-container"
            >
              Save Configuration
            </button>
          </div>
        </form>

        {/* Store Entitlement & Support Consent Card */}
        <div className="flex flex-col gap-4">
          <article className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-title font-semibold text-base text-light-on-surface dark:text-[#E2E1ED]">
                Store Entitlement
              </h2>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                  storeEntitlement?.status === 'ACTIVE'
                    ? 'bg-success-container text-on-success-container'
                    : 'bg-light-error-container text-light-on-error-container'
                }`}
              >
                {storeEntitlement?.status === 'ACTIVE' ? 'Verified' : storeEntitlement?.status}
              </span>
            </div>
            <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
              One-Time License · {storeConfig.storeCode} ({storeConfig.city})
            </p>
            <div className="text-xs font-mono bg-light-surface-container-low dark:bg-[#1A1B23] p-2.5 rounded border border-light-outline-variant dark:border-[#434655] flex flex-col gap-1">
              <span>Ref: {storeEntitlement?.licenseRef}</span>
              <span>Payment: {storeEntitlement?.paymentRef}</span>
            </div>
            {storeEntitlement?.suspensionReason && (
              <p className="text-xs text-light-error font-medium">
                Suspension reason: {storeEntitlement.suspensionReason}
              </p>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowSupportModal(true)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold hover:bg-light-surface-container-low dark:hover:bg-[#282932]"
              >
                <LifeBuoy className="w-3.5 h-3.5" />
                <span>Request Support</span>
              </button>
              <button
                type="button"
                onClick={resetDemoData}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold text-light-on-surface-variant hover:text-light-error"
                title="Reset local workspace to initial seed baseline"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Demo</span>
              </button>
            </div>
          </article>

          {/* Active Support Requests & Owner Scoped Consent (FR-AUD-03) */}
          <article className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4 flex flex-col gap-3">
            <h3 className="font-title font-semibold text-sm text-light-on-surface dark:text-[#E2E1ED]">
              Support & Scoped Access Consent
            </h3>
            {supportRequests.filter((r) => r.storeId === storeConfig.storeId).length === 0 ? (
              <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                No open support requests. Platform Ops has zero default access to store business records.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {supportRequests
                  .filter((r) => r.storeId === storeConfig.storeId)
                  .map((req) => (
                    <div
                      key={req.id}
                      className="p-2.5 rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-low dark:bg-[#1A1B23] text-xs flex flex-col gap-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold">{req.reference}</span>
                        <span className="px-1.5 py-0.5 rounded bg-light-surface-container-high dark:bg-[#282932] text-[10px] font-semibold">
                          {req.status}
                        </span>
                      </div>
                      <p className="text-light-on-surface-variant dark:text-[#C4C5D7]">{req.description}</p>
                      {req.status !== 'RESOLVED' && (
                        <button
                          type="button"
                          onClick={() => toggleSupportConsent(req.id, !req.ownerConsentGranted)}
                          className={`mt-1 px-2.5 py-1 rounded text-[11px] font-semibold ${
                            req.ownerConsentGranted
                              ? 'bg-light-error-container text-light-on-error-container'
                              : 'bg-light-primary text-light-on-primary'
                          }`}
                        >
                          {req.ownerConsentGranted
                            ? 'Revoke 4h Scoped Support Access'
                            : 'Grant 4h Scoped Read Consent'}
                        </button>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </article>
        </div>
      </section>

      {/* Staff RBAC & Store Audit Log */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md flex flex-col">
          <div className="px-4 py-3 border-b border-light-outline-variant dark:border-[#434655] flex items-center justify-between gap-2">
            <div>
              <h2 className="font-title font-semibold text-base text-light-on-surface dark:text-[#E2E1ED]">
                Staff & Roles (RBAC)
              </h2>
              <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                Last active owner protected · Disabled staff lose access immediately
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowInviteModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-light-primary text-light-on-primary text-xs font-semibold hover:bg-light-primary-container"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Invite Staff</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
                {staff
                  .filter((u) => u.role !== 'PLATFORM_OPS')
                  .map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-3">
                        <span className="font-medium block">
                          {u.name}{' '}
                          {u.protectedOwner && (
                            <span className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                              (Protected Owner)
                            </span>
                          )}
                        </span>
                        <span className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                          {u.email}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <select
                          aria-label={`Role for ${u.name}`}
                          value={u.role}
                          onChange={(e) => changeStaffRole(u.id, e.target.value as UserRole)}
                          className="rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-xs px-2 py-1"
                        >
                          <option value="OWNER">Owner</option>
                          <option value="COUNTER">Counter Operator</option>
                          <option value="INVENTORY">Inventory Operator</option>
                        </select>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => toggleStaffActive(u.id)}
                          className={`px-3 py-1 rounded text-xs font-semibold ${
                            u.active
                              ? 'border border-light-outline-variant dark:border-[#434655] hover:bg-light-surface-container-low dark:hover:bg-[#282932]'
                              : 'bg-light-error-container text-light-on-error-container'
                          }`}
                        >
                          {u.active ? 'Disable' : 'Enable'}
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>

          {invitations.length > 0 && (
            <div className="px-4 py-3 border-t border-light-outline-variant dark:border-[#434655] bg-light-surface-container-low dark:bg-[#1A1B23]">
              <h3 className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7] mb-2">
                Single-Use Staff Invitations ({invitations.length})
              </h3>
              <div className="flex flex-col gap-1.5">
                {invitations.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between text-xs gap-2">
                    <span>
                      {inv.name} ({inv.role}) · <span className="font-mono">{inv.token}</span>
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                        inv.status === 'PENDING'
                          ? 'bg-warning-container text-on-warning-container'
                          : 'bg-success-container text-on-success-container'
                      }`}
                    >
                      {inv.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Store Audit History (FR-AUD-02) */}
        <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md flex flex-col">
          <div className="px-4 py-3 border-b border-light-outline-variant dark:border-[#434655] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-title font-semibold text-base text-light-on-surface dark:text-[#E2E1ED]">
                Store Audit History
              </h2>
              <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                Append-only · No secrets or sensitive payment tokens logged
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportAudit}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold hover:bg-light-surface-container-low dark:hover:bg-[#282932]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Audit</span>
            </button>
          </div>

          <div className="px-4 py-2.5 border-b border-light-outline-variant dark:border-[#434655] bg-light-surface-container-low dark:bg-[#1A1B23] flex flex-wrap gap-2">
            <select
              aria-label="Filter audit by actor"
              value={auditActorFilter}
              onChange={(e) => setAuditActorFilter(e.target.value)}
              className="rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-xs px-2 py-1"
            >
              <option value="ALL">All Actors</option>
              {uniqueActors.map((actor) => (
                <option key={actor} value={actor}>
                  {actor}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter audit by action"
              value={auditActionFilter}
              onChange={(e) => setAuditActionFilter(e.target.value)}
              className="rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-xs px-2 py-1"
            >
              <option value="ALL">All Actions</option>
              {uniqueActions.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>
          </div>

          <div className="max-h-[420px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
                {filteredAudit.slice(0, 25).map((ev) => (
                  <tr key={ev.id}>
                    <td className="px-4 py-2.5 font-mono whitespace-nowrap tabular-nums text-light-on-surface-variant dark:text-[#C4C5D7]">
                      {formatDateTimeIST(ev.timestamp)}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="font-semibold">{ev.actorName}</span>{' '}
                      <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-light-surface-container-low dark:bg-[#282932]">
                        {ev.action}
                      </span>{' '}
                      <span>{ev.entity}</span>
                      {ev.reason && (
                        <span className="block text-[11px] text-light-on-surface-variant dark:text-[#C4C5D7] mt-0.5">
                          Reason: {ev.reason}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          ev.outcome === 'SUCCESS'
                            ? 'bg-success-container text-on-success-container'
                            : 'bg-light-error-container text-light-on-error-container'
                        }`}
                      >
                        {ev.outcome}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Invite Staff Modal */}
      {showInviteModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleInviteSubmit}
            className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md max-w-md w-full p-5 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between border-b border-light-outline-variant dark:border-[#434655] pb-2.5">
              <h3 className="font-title font-semibold text-base">Invite Store Staff (FR-AUTH-03)</h3>
              <button type="button" onClick={() => setShowInviteModal(false)} aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="text-xs font-semibold">
              Full Name
              <input
                type="text"
                required
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="e.g. Priya Deshpande"
                className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-sm px-3 py-1.5"
              />
            </label>
            <label className="text-xs font-semibold">
              Email Address
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="priya@shreeganeshmed.in"
                className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-sm px-3 py-1.5"
              />
            </label>
            <label className="text-xs font-semibold">
              Assigned Store Role
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as UserRole)}
                className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-sm px-3 py-1.5"
              >
                <option value="COUNTER">Counter Operator (FEFO Sales & Return Drafts)</option>
                <option value="INVENTORY">Inventory Operator (Receiving, Counts & POs)</option>
                <option value="OWNER">Co-Owner (Full Store Governance)</option>
              </select>
            </label>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant dark:border-[#434655]">
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                className="px-4 py-1.5 rounded border border-light-outline-variant text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded bg-light-primary text-light-on-primary text-xs font-semibold"
              >
                Issue Single-Use Invite
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Support Request Modal (FR-OPS-02) */}
      {showSupportModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleSupportSubmit}
            className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md max-w-md w-full p-5 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between border-b border-light-outline-variant dark:border-[#434655] pb-2.5">
              <h3 className="font-title font-semibold text-base">Submit Support Request (FR-OPS-02)</h3>
              <button type="button" onClick={() => setShowSupportModal(false)} aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="text-xs font-semibold">
              Request Type
              <select
                value={supportType}
                onChange={(e) => setSupportType(e.target.value as SupportRequest['type'])}
                className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-sm px-3 py-1.5"
              >
                <option value="DATA_CORRECTION">Ledger Data Correction Inquiry</option>
                <option value="EXPORT_ARCHIVE">Full Archive / Compliance Export</option>
                <option value="BACKUP_RESTORE">Isolated Store Backup Restore</option>
                <option value="ACCOUNT_CLOSURE">Account Closure & Retention Export</option>
              </select>
            </label>
            <label className="text-xs font-semibold">
              Details & Reference
              <textarea
                rows={3}
                required
                value={supportDesc}
                onChange={(e) => setSupportDesc(e.target.value)}
                placeholder="Describe issue or period requiring verification..."
                className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-sm px-3 py-1.5"
              />
            </label>
            <p className="text-[11px] text-light-on-surface-variant dark:text-[#C4C5D7]">
              Platform Operations cannot view business records unless you explicitly grant time-limited consent after submitting.
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant dark:border-[#434655]">
              <button
                type="button"
                onClick={() => setShowSupportModal(false)}
                className="px-4 py-1.5 rounded border border-light-outline-variant text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded bg-light-primary text-light-on-primary text-xs font-semibold"
              >
                Log Request
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Live Receipt Preview Modal (FR-SET-01) */}
      {showReceiptPreview && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/70 flex items-center justify-center p-4">
          <div className="bg-white text-light-on-surface border border-light-outline-variant rounded-md max-w-sm w-full p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-2">
              <span className="text-xs font-semibold text-light-primary flex items-center gap-1">
                <ShieldCheck className="w-4 h-4" /> Saved Receipt Header Preview
              </span>
              <button type="button" onClick={() => setShowReceiptPreview(false)} aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-center border-b border-dashed border-light-outline-variant pb-3">
              <p className="font-headline font-bold text-base">{form.storeName}</p>
              <p className="text-xs text-light-on-surface-variant">{form.address}</p>
              <p className="text-[11px] font-mono mt-1">
                GSTIN: {form.gstin} · DL: {form.dlNumber}
              </p>
              <p className="text-[11px] text-light-on-surface-variant">Tel: {form.phone}</p>
            </div>
            <div className="text-xs flex justify-between font-mono text-light-on-surface-variant">
              <span>Sample Line</span>
              <span>₹204.50</span>
            </div>
            <div className="text-center border-t border-dashed border-light-outline-variant pt-2 text-[11px] text-light-on-surface-variant">
              {form.receiptFooter}
            </div>
            <p className="text-[11px] text-light-on-surface-variant flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" />
              Historical posted receipts retain their original snapshot details.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
