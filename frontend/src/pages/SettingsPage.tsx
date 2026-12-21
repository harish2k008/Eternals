import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Bell,
  Check,
  Files,
  Info,
  Lock,
  Monitor,
  Save,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  User,
} from 'lucide-react';
import type { AppSettings, DocumentType, NotificationSettings } from '../types';
import { defaultSettings } from '../data/settings';
import { DOCUMENT_TYPE_META } from '../data/documents';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { useApp } from '../hooks/useApp';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Toggle } from '../components/common/Toggle';
import { DocumentTypeIcon } from '../components/common/DocumentTypeIcon';
import {
  SelectInput,
  TextInput,
  ToggleRow,
} from '../components/common/FormControls';
import { cn } from '../utils/cn';
import { getInitials } from '../utils/format';

type SectionId = 'profile' | 'processing' | 'documents' | 'notifications' | 'security';

const SECTIONS: Array<{
  id: SectionId;
  label: string;
  description: string;
  icon: typeof User;
}> = [
  {
    id: 'profile',
    label: 'User Profile',
    description: 'Your identity and workspace contact details.',
    icon: User,
  },
  {
    id: 'processing',
    label: 'Processing Preferences',
    description: 'Control classification, confidence thresholds, retries and throughput.',
    icon: SlidersHorizontal,
  },
  {
    id: 'documents',
    label: 'Document Configuration',
    description: 'Choose accepted document types, file limits and extraction output rules.',
    icon: Files,
  },
  {
    id: 'notifications',
    label: 'Notifications',
    description: 'Decide when and where the workspace alerts you.',
    icon: Bell,
  },
  {
    id: 'security',
    label: 'Security',
    description: 'Manage access controls, active sessions and credential settings.',
    icon: Lock,
  },
];

const SETTINGS_STORAGE_KEY = 'eternals-settings-v2';

interface SessionInfo {
  id: string;
  device: string;
  meta: string;
  lastActive: string;
  current: boolean;
}

function normalizeSettings(value: AppSettings): AppSettings {
  return {
    profile: { ...defaultSettings.profile, ...value.profile },
    processing: { ...defaultSettings.processing, ...value.processing },
    documents: {
      ...defaultSettings.documents,
      ...value.documents,
      enabledTypes: {
        ...defaultSettings.documents.enabledTypes,
        ...(value.documents?.enabledTypes ?? {}),
      },
    },
    notifications: {
      channels: {
        ...defaultSettings.notifications.channels,
        ...(value.notifications?.channels ?? {}),
      },
      events: {
        ...defaultSettings.notifications.events,
        ...(value.notifications?.events ?? {}),
      },
    },
    security: { ...defaultSettings.security, ...value.security },
  };
}

export default function SettingsPage() {
  const { toast } = useApp();
  const [saved, setSaved] = useLocalStorage<AppSettings>(SETTINGS_STORAGE_KEY, defaultSettings);
  const [draft, setDraft] = useState<AppSettings>(() => normalizeSettings(saved));
  const [activeSection, setActiveSection] = useState<SectionId>('profile');

  const [sessions, setSessions] = useState<SessionInfo[]>([
    {
      id: 'session-current',
      device: 'Chrome on Windows',
      meta: 'Current browser · San Francisco, US',
      lastActive: 'Active now',
      current: true,
    },
    {
      id: 'session-iphone',
      device: 'Safari on iPhone',
      meta: 'Mobile app · San Francisco, US',
      lastActive: '2 hours ago',
      current: false,
    },
    {
      id: 'session-mac',
      device: 'Chrome on macOS',
      meta: 'Desktop · Portland, US',
      lastActive: 'Yesterday, 18:42',
      current: false,
    },
  ]);

  const [passwordForm, setPasswordForm] = useState({
    current: '',
    next: '',
    confirm: '',
  });
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');

  const hasChanges = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(saved),
    [draft, saved],
  );
  const activeMeta = SECTIONS.find((section) => section.id === activeSection) ?? SECTIONS[0];

  const updateProfile = (patch: Partial<AppSettings['profile']>) =>
    setDraft((prev) => ({ ...prev, profile: { ...prev.profile, ...patch } }));

  const updateProcessing = (patch: Partial<AppSettings['processing']>) =>
    setDraft((prev) => ({ ...prev, processing: { ...prev.processing, ...patch } }));

  const updateDocuments = (patch: Partial<AppSettings['documents']>) =>
    setDraft((prev) => ({ ...prev, documents: { ...prev.documents, ...patch } }));

  const updateEnabledType = (type: DocumentType, enabled: boolean) =>
    setDraft((prev) => ({
      ...prev,
      documents: {
        ...prev.documents,
        enabledTypes: { ...prev.documents.enabledTypes, [type]: enabled },
      },
    }));

  const updateChannel = (channel: keyof NotificationSettings['channels'], enabled: boolean) =>
    setDraft((prev) => ({
      ...prev,
      notifications: {
        ...prev.notifications,
        channels: { ...prev.notifications.channels, [channel]: enabled },
      },
    }));

  const updateEvent = (event: keyof NotificationSettings['events'], enabled: boolean) =>
    setDraft((prev) => ({
      ...prev,
      notifications: {
        ...prev.notifications,
        events: { ...prev.notifications.events, [event]: enabled },
      },
    }));

  const updateSecurity = (patch: Partial<AppSettings['security']>) =>
    setDraft((prev) => ({ ...prev, security: { ...prev.security, ...patch } }));

  const handleSave = () => {
    const normalized = normalizeSettings(draft);
    setSaved(normalized);
    setDraft(normalized);
    toast('Settings saved to this browser. No data was sent to a server.', 'success');
  };

  const handleReset = () => {
    setDraft(normalizeSettings(saved));
    toast('Unsaved changes were discarded.', 'info');
  };

  const signOutOtherSessions = () => {
    setSessions((prev) => prev.filter((session) => session.current));
    toast('Other demo sessions were signed out locally.', 'success');
  };

  const handlePasswordSubmit = (event: FormEvent) => {
    event.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');
    const { current, next, confirm } = passwordForm;
    if (!current || !next || !confirm) {
      setPasswordError('Complete all three password fields before continuing.');
      return;
    }
    if (next.length < 8) {
      setPasswordError('The new password must be at least 8 characters long.');
      return;
    }
    if (next !== confirm) {
      setPasswordError('The new password and confirmation do not match.');
      return;
    }
    if (next === current) {
      setPasswordError('The new password must be different from the current password.');
      return;
    }
    setPasswordForm({ current: '', next: '', confirm: '' });
    setPasswordSuccess(
      'Form validated locally. This demo does not send or store password values.',
    );
    toast('Password form validated locally. No credentials were sent.', 'success');
  };

  const otherSessions = sessions.filter((session) => !session.current);
  const profileInitials = getInitials(draft.profile.fullName || 'Deadpool');

  return (
    <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
      <div className="min-w-0 lg:col-span-3">
        <div className="space-y-3.5 lg:sticky lg:top-[80px]">
          <Card bodyClassName="p-2">
            <nav
              className="flex gap-1 overflow-x-auto lg:flex-col"
              aria-label="Settings sections"
            >
              {SECTIONS.map((section) => {
                const Icon = section.icon;
                const active = activeSection === section.id;
                return (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => setActiveSection(section.id)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex shrink-0 items-center gap-2.5 rounded-md px-3 py-2 text-left text-[12px] font-semibold transition lg:w-full',
                      active
                        ? 'bg-ink text-white shadow-sm'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                    )}
                  >
                    <Icon size={15} className={active ? 'text-white' : 'text-slate-400'} />
                    <span className="whitespace-nowrap">{section.label}</span>
                  </button>
                );
              })}
            </nav>
          </Card>

          <div className="hidden items-start gap-2.5 rounded-lg border border-blue-100 bg-blue-50/60 px-3.5 py-3 lg:flex">
            <Info size={15} className="mt-0.5 shrink-0 text-blue-600" />
            <div>
              <p className="text-[11.5px] font-semibold text-blue-900">Local demo preferences</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-blue-800/80">
                Settings are stored in this browser only. They do not change a real backend,
                authentication provider or processing engine.
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="min-w-0 lg:col-span-9">
        <Card
          title={activeMeta.label}
          subtitle={activeMeta.description}
          actions={
            hasChanges ? (
              <Badge
                className="border-amber-200 bg-amber-50 text-amber-700"
                dotClassName="bg-amber-500"
              >
                Unsaved changes
              </Badge>
            ) : (
              <Badge
                className="border-emerald-200 bg-emerald-50 text-emerald-700"
                dotClassName="bg-emerald-500"
              >
                Saved
              </Badge>
            )
          }
          footer={
            <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-[10.5px] text-slate-400">
                Changes apply to this browser only.
              </span>
              <div className="flex items-center justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleReset}
                  disabled={!hasChanges}
                  leftIcon={<RotateCcw size={13} />}
                >
                  Discard
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleSave}
                  disabled={!hasChanges}
                  leftIcon={<Save size={13} />}
                >
                  Save changes
                </Button>
              </div>
            </div>
          }
          bodyClassName="px-4 pb-5 pt-4 sm:px-5"
        >
          {activeSection === 'profile' && (
            <div className="space-y-4">
              <div className="flex flex-col gap-3.5 rounded-lg border border-slate-200 bg-slate-50/70 p-4 sm:flex-row sm:items-center">
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-ink text-[18px] font-bold text-white shadow-sm">
                  {profileInitials || 'DP'}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-[15px] font-semibold text-slate-900">
                      {draft.profile.fullName || 'Unnamed user'}
                    </p>
                    <Badge className="border-blue-200 bg-blue-50 text-blue-700">Demo account</Badge>
                  </div>
                  <p className="mt-0.5 truncate text-[12px] text-slate-600">
                    {draft.profile.role || 'Role not set'} · {draft.profile.department}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500">
                    {draft.profile.email || 'No email set'}
                  </p>
                </div>
                <div className="hidden shrink-0 items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[10.5px] font-semibold text-emerald-700 sm:flex">
                  <ShieldCheck size={13} />
                  Workspace reviewer
                </div>
              </div>

              <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2">
                <TextInput
                  label="Full name"
                  value={draft.profile.fullName}
                  onChange={(event) => updateProfile({ fullName: event.target.value })}
                  placeholder="Your full name"
                  autoComplete="name"
                />
                <TextInput
                  label="Work email"
                  type="email"
                  value={draft.profile.email}
                  onChange={(event) => updateProfile({ email: event.target.value })}
                  placeholder="name@company.com"
                  autoComplete="email"
                />
                <TextInput
                  label="Role"
                  value={draft.profile.role}
                  onChange={(event) => updateProfile({ role: event.target.value })}
                  placeholder="e.g. Operations Administrator"
                />
                <SelectInput
                  label="Department"
                  value={draft.profile.department}
                  onChange={(event) => updateProfile({ department: event.target.value })}
                  options={[
                    { value: 'Operations & Compliance', label: 'Operations & Compliance' },
                    { value: 'Finance & Accounts Payable', label: 'Finance & Accounts Payable' },
                    { value: 'Procurement', label: 'Procurement' },
                    { value: 'Legal', label: 'Legal' },
                    { value: 'IT & Security', label: 'IT & Security' },
                  ]}
                />
                <SelectInput
                  label="Timezone"
                  value={draft.profile.timezone}
                  onChange={(event) => updateProfile({ timezone: event.target.value })}
                  options={[
                    { value: 'America/Los_Angeles', label: '(GMT-08:00) Pacific Time · Los Angeles' },
                    { value: 'America/New_York', label: '(GMT-05:00) Eastern Time · New York' },
                    { value: 'Europe/London', label: '(GMT+00:00) Greenwich Mean Time · London' },
                    { value: 'Europe/Berlin', label: '(GMT+01:00) Central European Time · Berlin' },
                    { value: 'Asia/Singapore', label: '(GMT+08:00) Singapore Time · Singapore' },
                    { value: 'Australia/Sydney', label: '(GMT+11:00) Eastern Time · Sydney' },
                  ]}
                />
                <SelectInput
                  label="Language"
                  value={draft.profile.language}
                  onChange={(event) => updateProfile({ language: event.target.value })}
                  options={[
                    { value: 'English (US)', label: 'English (US)' },
                    { value: 'English (UK)', label: 'English (UK)' },
                    { value: 'Deutsch', label: 'Deutsch' },
                    { value: 'Français', label: 'Français' },
                    { value: 'Español', label: 'Español' },
                  ]}
                />
              </div>
              <p className="text-[10.5px] leading-relaxed text-slate-400">
                Profile details in this demo are stored only in local browser storage. They do not
                update the avatar name shown in the top bar.
              </p>
            </div>
          )}

          {activeSection === 'processing' && (
            <div className="space-y-4">
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 px-3.5">
                <ToggleRow
                  title="Automatic document classification"
                  description="Assign the document type and extraction schema as soon as a file passes pre-flight validation."
                  checked={draft.processing.autoClassify}
                  onChange={(autoClassify) => updateProcessing({ autoClassify })}
                />
                <ToggleRow
                  title="Targeted retry for low-confidence fields"
                  description="Run an alternate OCR pass only on fields that fall below the confidence threshold."
                  checked={draft.processing.targetedRetry}
                  onChange={(targetedRetry) => updateProcessing({ targetedRetry })}
                />
              </div>

              <div className="rounded-lg border border-slate-200 p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <label
                      htmlFor="confidence-threshold"
                      className="text-[12.5px] font-semibold text-slate-800"
                    >
                      Confidence threshold
                    </label>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Fields below this score are flagged for human review.
                    </p>
                  </div>
                  <span className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[13px] font-bold tabular-nums text-blue-700">
                    {draft.processing.confidenceThreshold}%
                  </span>
                </div>
                <input
                  id="confidence-threshold"
                  type="range"
                  min={70}
                  max={99}
                  step={1}
                  value={draft.processing.confidenceThreshold}
                  onChange={(event) =>
                    updateProcessing({ confidenceThreshold: Number(event.target.value) })
                  }
                  className="mt-3 w-full cursor-pointer accent-blue-600"
                />
                <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                  <span>70% · more automation</span>
                  <span>92% default</span>
                  <span>99% · stricter review</span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2">
                <SelectInput
                  label="Targeted retry attempts"
                  value={String(draft.processing.retryAttempts)}
                  onChange={(event) =>
                    updateProcessing({ retryAttempts: Number(event.target.value) })
                  }
                  options={[
                    { value: '0', label: 'No retries' },
                    { value: '1', label: '1 retry' },
                    { value: '2', label: '2 retries (recommended)' },
                    { value: '3', label: '3 retries' },
                  ]}
                />
                <SelectInput
                  label="OCR language"
                  value={draft.processing.ocrLanguage}
                  onChange={(event) => updateProcessing({ ocrLanguage: event.target.value })}
                  options={[
                    { value: 'English (US)', label: 'English (US)' },
                    { value: 'English (UK)', label: 'English (UK)' },
                    { value: 'German', label: 'German' },
                    { value: 'French', label: 'French' },
                    { value: 'Spanish', label: 'Spanish' },
                  ]}
                />
                <SelectInput
                  label="Duplicate sensitivity"
                  value={draft.processing.duplicateSensitivity}
                  onChange={(event) =>
                    updateProcessing({
                      duplicateSensitivity: event.target.value as AppSettings['processing']['duplicateSensitivity'],
                    })
                  }
                  options={[
                    { value: 'low', label: 'Low · flag above 95% similarity' },
                    { value: 'medium', label: 'Medium · flag above 85% similarity' },
                    { value: 'high', label: 'High · flag above 75% similarity' },
                  ]}
                />
                <SelectInput
                  label="Max concurrent documents"
                  value={String(draft.processing.maxConcurrency)}
                  onChange={(event) =>
                    updateProcessing({ maxConcurrency: Number(event.target.value) })
                  }
                  options={[
                    { value: '2', label: '2 documents' },
                    { value: '4', label: '4 documents (recommended)' },
                    { value: '6', label: '6 documents' },
                    { value: '8', label: '8 documents' },
                  ]}
                />
              </div>
            </div>
          )}

          {activeSection === 'documents' && (
            <div className="space-y-4">
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                    Enabled document types
                  </h3>
                  <span className="text-[10.5px] text-slate-400">
                    {DOCUMENT_TYPE_META.filter((item) => draft.documents.enabledTypes[item.type]).length}{' '}
                    of {DOCUMENT_TYPE_META.length} enabled
                  </span>
                </div>
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {DOCUMENT_TYPE_META.map((item) => (
                    <div key={item.type} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <DocumentTypeIcon type={item.type} size="sm" />
                        <div className="min-w-0">
                          <p className="text-[12px] font-semibold text-slate-800">{item.label}</p>
                          <p className="mt-0.5 truncate text-[10.5px] text-slate-500">
                            {item.description}
                          </p>
                        </div>
                      </div>
                      <Toggle
                        checked={draft.documents.enabledTypes[item.type]}
                        onChange={(next) => updateEnabledType(item.type, next)}
                        label={`Enable ${item.label}`}
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2">
                <SelectInput
                  label="Maximum file size"
                  value={String(draft.documents.maxFileSizeMb)}
                  onChange={(event) =>
                    updateDocuments({ maxFileSizeMb: Number(event.target.value) })
                  }
                  options={[
                    { value: '5', label: '5 MB per file' },
                    { value: '10', label: '10 MB per file (default)' },
                    { value: '25', label: '25 MB per file' },
                    { value: '50', label: '50 MB per file' },
                  ]}
                />
                <SelectInput
                  label="Extraction output format"
                  value={draft.documents.outputFormat}
                  onChange={(event) =>
                    updateDocuments({
                      outputFormat: event.target.value as AppSettings['documents']['outputFormat'],
                    })
                  }
                  options={[
                    { value: 'structured-json', label: 'Structured JSON' },
                    { value: 'key-value', label: 'Key-value pairs' },
                    { value: 'custom-schema', label: 'Custom schema profile' },
                  ]}
                />
                <SelectInput
                  label="Date format"
                  value={draft.documents.dateFormat}
                  onChange={(event) =>
                    updateDocuments({
                      dateFormat: event.target.value as AppSettings['documents']['dateFormat'],
                    })
                  }
                  options={[
                    { value: 'MMM DD, YYYY', label: 'MMM DD, YYYY · Dec 21, 2026' },
                    { value: 'DD/MM/YYYY', label: 'DD/MM/YYYY · 21/12/2026' },
                    { value: 'YYYY-MM-DD', label: 'YYYY-MM-DD · 2026-12-21' },
                  ]}
                />
                <div>
                  <span className="label">Accepted formats</span>
                  <div className="flex h-9 flex-wrap items-center gap-1.5">
                    {['PDF', 'JPG', 'JPEG', 'PNG'].map((format) => (
                      <span
                        key={format}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10.5px] font-semibold text-slate-600"
                      >
                        <Check size={11} className="text-emerald-600" />
                        {format}
                      </span>
                    ))}
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    Format support is fixed in this frontend demo.
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 px-3.5">
                <ToggleRow
                  title="Redact personal identifiers before publication"
                  description="Mask names, email addresses, phone numbers and account numbers in published extraction output."
                  checked={draft.documents.redactPii}
                  onChange={(redactPii) => updateDocuments({ redactPii })}
                />
              </div>
            </div>
          )}

          {activeSection === 'notifications' && (
            <div className="space-y-4">
              <div>
                <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  Delivery channels
                </h3>
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 px-3.5">
                  <ToggleRow
                    title="Email notifications"
                    description="Send review assignments and failure alerts to deadpool@eternals.example."
                    checked={draft.notifications.channels.email}
                    onChange={(next) => updateChannel('email', next)}
                  />
                  <ToggleRow
                    title="In-app notifications"
                    description="Show alerts in the bell menu and activity feed inside Eternals."
                    checked={draft.notifications.channels.inApp}
                    onChange={(next) => updateChannel('inApp', next)}
                  />
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                    Events to notify
                  </h3>
                  {!draft.notifications.channels.email && !draft.notifications.channels.inApp && (
                    <span className="text-[10.5px] font-medium text-amber-600">
                      Enable a delivery channel to receive alerts
                    </span>
                  )}
                </div>
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 px-3.5">
                  <ToggleRow
                    title="Review assigned to me"
                    description="Alert when a document is routed to the human review queue."
                    checked={draft.notifications.events.reviewAssigned}
                    onChange={(next) => updateEvent('reviewAssigned', next)}
                  />
                  <ToggleRow
                    title="Validation failed"
                    description="Alert when a document fails validation or processing stops."
                    checked={draft.notifications.events.validationFailed}
                    onChange={(next) => updateEvent('validationFailed', next)}
                  />
                  <ToggleRow
                    title="Duplicate detected"
                    description="Alert when a near or exact duplicate is found in the workspace."
                    checked={draft.notifications.events.duplicateDetected}
                    onChange={(next) => updateEvent('duplicateDetected', next)}
                  />
                  <ToggleRow
                    title="Processing complete"
                    description="Notify when a document passes final verification."
                    checked={draft.notifications.events.processingComplete}
                    onChange={(next) => updateEvent('processingComplete', next)}
                  />
                  <ToggleRow
                    title="Weekly operations digest"
                    description="Send a Monday summary of volume, quality and review backlog."
                    checked={draft.notifications.events.weeklyDigest}
                    onChange={(next) => updateEvent('weeklyDigest', next)}
                  />
                </div>
              </div>
            </div>
          )}

          {activeSection === 'security' && (
            <div className="space-y-4">
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 px-3.5">
                <ToggleRow
                  title="Two-factor authentication"
                  description="Require a second verification step when signing in to the workspace."
                  checked={draft.security.twoFactor}
                  onChange={(twoFactor) => updateSecurity({ twoFactor })}
                />
                <ToggleRow
                  title="Login alerts"
                  description="Send an email when a new browser or device signs in to this account."
                  checked={draft.security.loginAlerts}
                  onChange={(loginAlerts) => updateSecurity({ loginAlerts })}
                />
                <ToggleRow
                  title="API access"
                  description="Allow external services to read verified extraction output using a workspace key."
                  checked={draft.security.apiAccess}
                  onChange={(apiAccess) => updateSecurity({ apiAccess })}
                />
              </div>

              <SelectInput
                label="Automatic session timeout"
                hint="Applies the next time a user signs in."
                value={String(draft.security.sessionTimeout)}
                onChange={(event) =>
                  updateSecurity({ sessionTimeout: Number(event.target.value) })
                }
                options={[
                  { value: '15', label: '15 minutes of inactivity' },
                  { value: '30', label: '30 minutes of inactivity (recommended)' },
                  { value: '60', label: '60 minutes of inactivity' },
                  { value: '120', label: '2 hours of inactivity' },
                ]}
                wrapperClassName="sm:max-w-xs"
              />

              <div className="rounded-lg border border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2.5">
                  <div>
                    <h3 className="text-[12.5px] font-semibold text-slate-800">Active sessions</h3>
                    <p className="mt-0.5 text-[10.5px] text-slate-500">
                      Devices that are currently signed in to this demo account.
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={signOutOtherSessions}
                    disabled={otherSessions.length === 0}
                  >
                    Sign out other sessions
                  </Button>
                </div>
                <ul className="divide-y divide-slate-100">
                  {sessions.map((session) => (
                    <li key={session.id} className="flex items-center gap-2.5 px-3.5 py-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-500">
                        {session.device.includes('iPhone') ? (
                          <Smartphone size={15} />
                        ) : (
                          <Monitor size={15} />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-semibold text-slate-800">
                          {session.device}
                          {session.current && (
                            <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700">
                              This device
                            </Badge>
                          )}
                        </p>
                        <p className="mt-0.5 truncate text-[10.5px] text-slate-500">{session.meta}</p>
                      </div>
                      <span className="shrink-0 text-[10px] text-slate-400">{session.lastActive}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <form
                onSubmit={handlePasswordSubmit}
                noValidate
                className="rounded-lg border border-slate-200 p-3.5"
              >
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-500">
                    <Lock size={14} />
                  </span>
                  <div>
                    <h3 className="text-[12.5px] font-semibold text-slate-800">Change password</h3>
                    <p className="mt-0.5 text-[10.5px] leading-relaxed text-slate-500">
                      Demo validation only. Password values are never stored, logged or sent.
                    </p>
                  </div>
                </div>

                <div className="mt-3.5 grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-3">
                  <TextInput
                    label="Current password"
                    type="password"
                    value={passwordForm.current}
                    onChange={(event) => {
                      setPasswordForm((prev) => ({ ...prev, current: event.target.value }));
                      setPasswordError('');
                      setPasswordSuccess('');
                    }}
                    placeholder="Enter current password"
                    autoComplete="current-password"
                  />
                  <TextInput
                    label="New password"
                    type="password"
                    value={passwordForm.next}
                    onChange={(event) => {
                      setPasswordForm((prev) => ({ ...prev, next: event.target.value }));
                      setPasswordError('');
                      setPasswordSuccess('');
                    }}
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                  />
                  <TextInput
                    label="Confirm new password"
                    type="password"
                    value={passwordForm.confirm}
                    onChange={(event) => {
                      setPasswordForm((prev) => ({ ...prev, confirm: event.target.value }));
                      setPasswordError('');
                      setPasswordSuccess('');
                    }}
                    placeholder="Repeat new password"
                    autoComplete="new-password"
                  />
                </div>

                {passwordError && (
                  <p
                    role="alert"
                    className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] font-medium text-red-700"
                  >
                    {passwordError}
                  </p>
                )}
                {passwordSuccess && (
                  <p
                    role="status"
                    className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11.5px] font-medium text-emerald-700"
                  >
                    {passwordSuccess}
                  </p>
                )}

                <div className="mt-3.5 flex justify-end">
                  <Button
                    type="submit"
                    variant="dark"
                    size="sm"
                    leftIcon={<ShieldCheck size={13} />}
                  >
                    Validate password update
                  </Button>
                </div>
              </form>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
