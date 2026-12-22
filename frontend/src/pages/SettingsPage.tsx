import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Files,
  Loader2,
  Lock,
  RotateCcw,
  Save,
  SlidersHorizontal,
  User,
} from 'lucide-react';
import {
  DOCUMENT_TYPES,
  type AppSettings,
  type DocumentType,
  type SecuritySummaryPayload,
} from '../types';
import { useApp } from '../hooks/useApp';
import { settingsService } from '../services/settingsService';
import { authService } from '../services/authService';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Toggle } from '../components/common/Toggle';
import { DocumentTypeIcon } from '../components/common/DocumentTypeIcon';
import { SelectInput, TextInput } from '../components/common/FormControls';
import { cn } from '../utils/cn';
import { formatBytes, formatDateTime, formatNumber, getInitials } from '../utils/format';

type SectionId = 'general' | 'documents' | 'verification' | 'security';

const SECTIONS: Array<{ id: SectionId; label: string; description: string; icon: typeof User }> = [
  {
    id: 'general',
    label: 'General Settings',
    description: 'Profile information',
    icon: User,
  },
  {
    id: 'documents',
    label: 'Document Settings',
    description: 'Formats, upload & categories',
    icon: Files,
  },
  {
    id: 'verification',
    label: 'Verification Settings',
    description: 'Review policy & notifications',
    icon: ClipboardCheck,
  },
  {
    id: 'security',
    label: 'Account & Security',
    description: 'Account details & password',
    icon: Lock,
  },
];

function isValidSection(value: string | null): value is SectionId {
  return value === 'general' || value === 'documents' || value === 'verification' || value === 'security';
}

export default function SettingsPage() {
  const { user, refreshProfile, toast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const sectionParam = searchParams.get('section');
  const activeSection: SectionId = isValidSection(sectionParam) ? sectionParam : 'general';

  const [saved, setSaved] = useState<AppSettings | null>(null);
  const [draft, setDraft] = useState<AppSettings | null>(null);
  const [securitySummary, setSecuritySummary] = useState<SecuritySummaryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [passwordForm, setPasswordForm] = useState({ current: '', next: '', confirm: '' });
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const [settings, security] = await Promise.all([
        settingsService.get(),
        settingsService.getSecuritySummary(),
      ]);
      setSaved(settings);
      setDraft(settings);
      setSecuritySummary(security);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const setActiveSection = (section: SectionId) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (section === 'general') next.delete('section');
        else next.set('section', section);
        return next;
      },
      { replace: true },
    );
  };

  const hasChanges = Boolean(saved && draft && JSON.stringify(saved) !== JSON.stringify(draft));

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const updated = await settingsService.update({
        profile: draft.profile,
        processing: draft.processing,
        documents: draft.documents,
        notifications: draft.notifications,
      });
      setSaved(updated);
      setDraft(updated);
      const security = await settingsService.getSecuritySummary().catch(() => null);
      if (security) setSecuritySummary(security);
      await refreshProfile();
      toast('Settings saved to your account.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setPasswordMsg(null);
    if (!passwordForm.current) {
      setPasswordMsg({ tone: 'error', text: 'Enter your current password.' });
      return;
    }
    if (passwordForm.next.length < 8) {
      setPasswordMsg({ tone: 'error', text: 'New password must be at least 8 characters long.' });
      return;
    }
    if (passwordForm.next !== passwordForm.confirm) {
      setPasswordMsg({ tone: 'error', text: 'New password and confirmation do not match.' });
      return;
    }
    setPasswordBusy(true);
    try {
      await authService.changePassword({
        currentPassword: passwordForm.current,
        newPassword: passwordForm.next,
      });
      setPasswordForm({ current: '', next: '', confirm: '' });
      setPasswordMsg({ tone: 'success', text: 'Password updated successfully.' });
      const security = await settingsService.getSecuritySummary().catch(() => null);
      if (security) setSecuritySummary(security);
      toast('Password updated successfully.', 'success');
    } catch (err) {
      setPasswordMsg({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to change password.',
      });
    } finally {
      setPasswordBusy(false);
    }
  };

  if (loading || !draft) {
    return (
      <Card bodyClassName="flex flex-col items-center justify-center gap-3 py-14 text-[12px] text-slate-500">
        {error ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-red-600">
              <AlertTriangle size={15} />
              {error}
            </span>
            <Button variant="outline" size="sm" onClick={() => void loadSettings()}>
              Retry
            </Button>
          </>
        ) : (
          <div className="flex items-center">
            <Loader2 size={16} className="mr-2 animate-spin text-blue-600" />
            Loading account settings…
          </div>
        )}
      </Card>
    );
  }

  const serverMaxMb = securitySummary?.serverMaxUploadMb ?? 10;
  const supportedFormats = securitySummary?.supportedFormats ?? ['PDF', 'DOCX', 'PNG', 'JPG', 'JPEG'];

  return (
    <div className="min-w-0">
      <header className="border-b border-zinc-200 px-5 pb-4 pt-6 sm:px-7">
        <h2 className="page-heading">Settings</h2>
        <p className="mt-1 text-[12.5px] text-zinc-500">
          Manage your profile, document processing rules, verification policy, and account password.
        </p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12">
        <aside className="border-b border-zinc-200 bg-surface/60 px-3 py-3 lg:col-span-3 lg:border-b-0 lg:border-r lg:px-4 lg:py-5">
          <nav className="flex gap-1 overflow-x-auto lg:flex-col" aria-label="Settings sections">
            {SECTIONS.map((section) => {
              const Icon = section.icon;
              const active = activeSection === section.id;
              return (
                <button
                  key={section.id}
                  type="button"
                  onClick={() => setActiveSection(section.id)}
                  className={cn(
                    'relative flex shrink-0 items-start gap-2.5 rounded-[4px] px-3 py-2 text-left transition-colors',
                    active
                      ? 'bg-white text-zinc-950 shadow-card'
                      : 'text-zinc-600 hover:bg-white/70 hover:text-zinc-900',
                  )}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="hidden lg:block absolute inset-y-1.5 left-0 w-[2px] rounded-full bg-seal"
                    />
                  )}
                  <Icon
                    size={15}
                    strokeWidth={active ? 2 : 1.7}
                    className={cn('mt-0.5 shrink-0', active ? 'text-zinc-900' : 'text-zinc-400')}
                  />
                  <span className="min-w-0">
                    <span className={cn('block text-[12px] leading-tight', active ? 'font-semibold' : 'font-medium')}>
                      {section.label}
                    </span>
                    <span className="mt-0.5 hidden text-[10.5px] leading-tight text-zinc-400 lg:block">
                      {section.description}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>
        </aside>

        <div className="min-w-0 px-5 py-6 sm:px-7 lg:col-span-9">
          <div className="max-w-3xl space-y-5">
        {activeSection === 'general' && (
          <>
            <Card
              title="Profile Information"
              subtitle="Synced directly with your authenticated PostgreSQL account"
              bodyClassName="space-y-4 p-4"
            >
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-ink text-[14px] font-bold text-white">
                  {getInitials(draft.profile.fullName || user?.fullName || 'U')}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-semibold text-slate-900">
                    {draft.profile.fullName}
                  </p>
                  <p className="truncate text-[12px] text-slate-500">{draft.profile.email}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <TextInput
                  label="Full name"
                  value={draft.profile.fullName}
                  onChange={(e) =>
                    setDraft({ ...draft, profile: { ...draft.profile, fullName: e.target.value } })
                  }
                />
                <TextInput
                  label="Email address"
                  type="email"
                  value={draft.profile.email}
                  onChange={(e) =>
                    setDraft({ ...draft, profile: { ...draft.profile, email: e.target.value } })
                  }
                />
                <TextInput
                  label="Role"
                  value={draft.profile.role}
                  onChange={(e) =>
                    setDraft({ ...draft, profile: { ...draft.profile, role: e.target.value } })
                  }
                />
                <TextInput
                  label="Department"
                  value={draft.profile.department}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      profile: { ...draft.profile, department: e.target.value },
                    })
                  }
                />
              </div>
            </Card>
          </>
        )}

        {activeSection === 'documents' && (
          <>
            <Card
              title="Supported File Formats & Limits"
              subtitle="Verified against server upload validation rules"
              bodyClassName="space-y-3 p-4"
            >
              <div className="flex flex-wrap items-center gap-2">
                {supportedFormats.map((fmt) => (
                  <Badge key={fmt} className="border-slate-200 bg-slate-50 text-slate-700">
                    .{fmt.toLowerCase()}
                  </Badge>
                ))}
              </div>
              <p className="text-[11.5px] text-slate-600">
                Server upload limit:{' '}
                <span className="font-semibold text-slate-900">{serverMaxMb} MB</span> per file.
                File signatures are verified on the backend before processing.
              </p>
              <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
                <TextInput
                  label="Preferred max file size (MB)"
                  type="number"
                  min={1}
                  max={serverMaxMb}
                  hint={`Must be between 1 and ${serverMaxMb} MB (server limit).`}
                  value={String(Math.min(draft.documents.maxFileSizeMb, serverMaxMb))}
                  onChange={(e) => {
                    const num = Math.min(serverMaxMb, Math.max(1, Number(e.target.value) || 1));
                    setDraft({
                      ...draft,
                      documents: { ...draft.documents, maxFileSizeMb: num },
                    });
                  }}
                />
                <SelectInput
                  label="Duplicate detection sensitivity"
                  hint="Near-text similarity threshold used in Pipeline deduplication."
                  value={draft.processing.duplicateSensitivity}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      processing: {
                        ...draft.processing,
                        duplicateSensitivity: e.target.value as 'low' | 'medium' | 'high',
                      },
                    })
                  }
                  options={[
                    { value: 'low', label: 'Low (95% similarity)' },
                    { value: 'medium', label: 'Medium (85% similarity)' },
                    { value: 'high', label: 'High (75% similarity)' },
                  ]}
                />
              </div>
            </Card>

            <Card
              title="Upload & Processing Preferences"
              subtitle="Applied automatically to newly uploaded documents"
              bodyClassName="divide-y divide-slate-100 p-4"
            >
              <div className="flex items-center justify-between gap-4 pb-3">
                <div>
                  <p className="text-[12.5px] font-semibold text-slate-800">
                    Automatic document categorization
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Automatically classify uploads into Invoice, Receipt, Certificate, and other
                    supported categories.
                  </p>
                </div>
                <Toggle
                  checked={draft.processing.autoClassify}
                  onChange={(checked) =>
                    setDraft({
                      ...draft,
                      processing: { ...draft.processing, autoClassify: checked },
                    })
                  }
                  label="Automatic document categorization"
                />
              </div>
              <div className="flex items-center justify-between gap-4 pt-3">
                <div>
                  <p className="text-[12.5px] font-semibold text-slate-800">
                    Automatic re-check for unclear fields
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Perform a second targeted pass on low-confidence values before escalating to
                    Human Verification.
                  </p>
                </div>
                <Toggle
                  checked={draft.processing.targetedRetry}
                  onChange={(checked) =>
                    setDraft({
                      ...draft,
                      processing: { ...draft.processing, targetedRetry: checked },
                    })
                  }
                  label="Automatic re-check for unclear fields"
                />
              </div>
            </Card>

            <Card
              title="Document Categories"
              subtitle="Enable or disable supported classification & extraction schemas"
              bodyClassName="grid grid-cols-1 divide-y divide-slate-100 p-0 sm:grid-cols-2"
            >
              {DOCUMENT_TYPES.map((type: DocumentType, idx: number) => (
                <div
                  key={type}
                  className={cn(
                    'flex items-center justify-between px-4 py-2.5',
                    idx % 2 === 1 && 'sm:border-l sm:border-slate-100',
                    idx < 2 && 'sm:border-t-0',
                  )}
                >
                  <div className="flex items-center gap-2.5">
                    <DocumentTypeIcon type={type} size="sm" />
                    <span className="text-[12px] font-medium text-slate-800">{type}</span>
                  </div>
                  <Toggle
                    checked={draft.documents.enabledTypes[type] ?? true}
                    onChange={(checked) =>
                      setDraft({
                        ...draft,
                        documents: {
                          ...draft.documents,
                          enabledTypes: { ...draft.documents.enabledTypes, [type]: checked },
                        },
                      })
                    }
                    label={`Enable ${type}`}
                  />
                </div>
              ))}
            </Card>
          </>
        )}

        {activeSection === 'verification' && (
          <>
            <Card
              title="Human Verification Preferences"
              subtitle="Actively enforced during pipeline validation and review routing"
              bodyClassName="space-y-4 p-4"
            >
              <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3">
                <div>
                  <p className="text-[12.5px] font-semibold text-slate-800">
                    Require approval for sensitive information
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Escalate high-sensitivity fields (such as account numbers, date of birth, or
                    identity document numbers) for authorized Human Verification.
                  </p>
                </div>
                <Toggle
                  checked={draft.processing.requireSensitiveApproval ?? true}
                  onChange={(checked) =>
                    setDraft({
                      ...draft,
                      processing: {
                        ...draft.processing,
                        requireSensitiveApproval: checked,
                        sensitivityPolicy: {
                          low: draft.processing.sensitivityPolicy?.low ?? 'auto_if_valid',
                          medium: draft.processing.sensitivityPolicy?.medium ?? 'auto_if_valid',
                          high: checked ? 'human_review' : 'auto_if_valid',
                        },
                      },
                    })
                  }
                  label="Require approval for sensitive information"
                />
              </div>

              <div className="border-b border-slate-100 pb-3">
                <p className="text-[12.5px] font-semibold text-slate-800">
                  Verification policy by sensitivity level
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Choose whether clean documents are auto-verified or routed to Human Verification.
                </p>
                <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {(['low', 'medium', 'high'] as const).map((tier) => {
                    const defaultVal = tier === 'high' ? 'human_review' : 'auto_if_valid';
                    const currentVal = draft.processing.sensitivityPolicy?.[tier] ?? defaultVal;
                    return (
                      <SelectInput
                        key={tier}
                        label={`${tier.charAt(0).toUpperCase() + tier.slice(1)} sensitivity`}
                        value={currentVal}
                        onChange={(e) => {
                          const nextVal = e.target.value as 'auto_if_valid' | 'human_review';
                          const prev = draft.processing.sensitivityPolicy ?? {
                            low: 'auto_if_valid',
                            medium: 'auto_if_valid',
                            high: 'human_review',
                          };
                          setDraft({
                            ...draft,
                            processing: {
                              ...draft.processing,
                              ...(tier === 'high'
                                ? { requireSensitiveApproval: nextVal === 'human_review' }
                                : {}),
                              sensitivityPolicy: { ...prev, [tier]: nextVal },
                            },
                          });
                        }}
                        options={[
                          { value: 'auto_if_valid', label: 'Auto-verify if valid' },
                          { value: 'human_review', label: 'Require human review' },
                        ]}
                      />
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <TextInput
                  label="Minimum extraction reliability (%)"
                  type="number"
                  min={50}
                  max={100}
                  hint="Fields below this threshold are flagged for Human Verification (50–100%)."
                  value={String(draft.processing.confidenceThreshold)}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      processing: {
                        ...draft.processing,
                        confidenceThreshold: Math.min(
                          100,
                          Math.max(50, Number(e.target.value) || 92),
                        ),
                      },
                    })
                  }
                />
              </div>
            </Card>

            <Card
              title="Review Notification Preferences"
              subtitle="Control in-app review alerts stored in your workspace settings"
              bodyClassName="divide-y divide-slate-100 p-4"
            >
              {[
                {
                  key: 'reviewAssigned' as const,
                  title: 'Human Verification required',
                  description: 'Alert when a document is queued for manual inspection.',
                },
                {
                  key: 'validationFailed' as const,
                  title: 'Validation errors & mismatches',
                  description: 'Alert when mandatory fields or invoice calculations fail.',
                },
                {
                  key: 'duplicateDetected' as const,
                  title: 'Duplicate detection alerts',
                  description: 'Alert when an exact SHA-256 or near-text duplicate is found.',
                },
                {
                  key: 'processingComplete' as const,
                  title: 'Processing completed',
                  description: 'Alert when documents complete automatic verification.',
                },
              ].map((item) => (
                <div key={item.key} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                  <div>
                    <p className="text-[12.5px] font-semibold text-slate-800">{item.title}</p>
                    <p className="text-[11px] text-slate-500">{item.description}</p>
                  </div>
                  <Toggle
                    checked={draft.notifications.events[item.key] ?? false}
                    onChange={(checked) =>
                      setDraft({
                        ...draft,
                        notifications: {
                          ...draft.notifications,
                          events: { ...draft.notifications.events, [item.key]: checked },
                        },
                      })
                    }
                    label={item.title}
                  />
                </div>
              ))}
            </Card>

            <Card
              title="Verification History"
              subtitle="Audit records are persisted automatically in PostgreSQL and cannot be disabled"
              bodyClassName="flex flex-wrap items-center justify-between gap-3 p-4"
            >
              <div className="flex items-start gap-2.5 text-[12px] text-slate-600">
                <SlidersHorizontal size={15} className="mt-0.5 shrink-0 text-slate-400" />
                <p>
                  Every Human Verification decision, warning acknowledgment, field correction, and
                  final verification seal is permanently recorded for auditability.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  to="/review"
                  className="inline-flex h-8 items-center rounded-[4px] border border-zinc-200 bg-white px-3 text-[12px] font-medium text-zinc-700 hover:bg-surface"
                >
                  Open Human Verification
                </Link>
                <Link
                  to="/analytics"
                  className="inline-flex h-8 items-center rounded-[4px] border border-zinc-200 bg-white px-3 text-[12px] font-medium text-zinc-700 hover:bg-surface"
                >
                  View Analytics
                </Link>
              </div>
            </Card>
          </>
        )}

        {activeSection === 'security' && (
          <>
            <Card
              title="Account Details"
              subtitle="Read-only workspace summary from your authenticated account"
              bodyClassName="grid grid-cols-1 divide-y divide-slate-100 p-0 sm:grid-cols-2 sm:divide-x lg:grid-cols-4 lg:divide-y-0"
            >
              <div className="px-4 py-3">
                <p className="text-[11px] font-medium text-slate-500">Account role</p>
                <p className="mt-1 text-[13px] font-semibold text-slate-900">
                  {securitySummary?.account.role ?? user?.role ?? 'Member'}
                </p>
              </div>
              <div className="px-4 py-3">
                <p className="text-[11px] font-medium text-slate-500">Member since</p>
                <p className="mt-1 text-[12.5px] font-semibold text-slate-900">
                  {securitySummary?.account.createdAt
                    ? formatDateTime(securitySummary.account.createdAt)
                    : '—'}
                </p>
              </div>
              <div className="px-4 py-3">
                <p className="text-[11px] font-medium text-slate-500">Documents stored</p>
                <p className="mt-1 text-[13px] font-semibold tabular-nums text-slate-900">
                  {formatNumber(securitySummary?.storage.documentCount ?? 0)}
                </p>
              </div>
              <div className="px-4 py-3">
                <p className="text-[11px] font-medium text-slate-500">Storage used</p>
                <p className="mt-1 text-[13px] font-semibold tabular-nums text-slate-900">
                  {formatBytes(securitySummary?.storage.totalBytes ?? 0)}
                </p>
              </div>
            </Card>

            <Card
              title="Password Management"
              subtitle="Updates your account password securely using bcrypt hashing"
              bodyClassName="p-4"
            >
              <form onSubmit={handlePasswordSubmit} className="max-w-md space-y-3">
                <TextInput
                  label="Current password"
                  type="password"
                  autoComplete="current-password"
                  value={passwordForm.current}
                  onChange={(e) => setPasswordForm({ ...passwordForm, current: e.target.value })}
                />
                <TextInput
                  label="New password"
                  type="password"
                  autoComplete="new-password"
                  hint="Minimum 8 characters. Must differ from your current password."
                  value={passwordForm.next}
                  onChange={(e) => setPasswordForm({ ...passwordForm, next: e.target.value })}
                />
                <TextInput
                  label="Confirm new password"
                  type="password"
                  autoComplete="new-password"
                  value={passwordForm.confirm}
                  onChange={(e) => setPasswordForm({ ...passwordForm, confirm: e.target.value })}
                />
                {passwordMsg && (
                  <p
                    className={cn(
                      'inline-flex items-center gap-1.5 text-[12px]',
                      passwordMsg.tone === 'error' ? 'text-red-600' : 'text-emerald-700',
                    )}
                  >
                    {passwordMsg.tone === 'success' ? (
                      <CheckCircle2 size={14} />
                    ) : (
                      <AlertTriangle size={14} />
                    )}
                    {passwordMsg.text}
                  </p>
                )}
                <Button type="submit" variant="primary" size="sm" disabled={passwordBusy}>
                  {passwordBusy ? 'Updating…' : 'Update password'}
                </Button>
              </form>
            </Card>
          </>
        )}

        {activeSection !== 'security' && (
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={!hasChanges || saving}
              onClick={() => saved && setDraft(saved)}
              leftIcon={<RotateCcw size={13} />}
            >
              Discard changes
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!hasChanges || saving}
              onClick={() => void handleSave()}
              leftIcon={saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
            >
              {saving ? 'Saving…' : 'Save settings'}
            </Button>
          </div>
        )}
          </div>
        </div>
      </div>
    </div>
  );
}
