import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  CheckCircle2,
  Cpu,
  Files,
  Loader2,
  Lock,
  RotateCcw,
  Save,
  SlidersHorizontal,
  User,
  XCircle,
} from 'lucide-react';
import { DOCUMENT_TYPES, type AiStatusPayload, type AppSettings, type DocumentType } from '../types';
import { useApp } from '../hooks/useApp';
import { settingsService } from '../services/settingsService';
import { authService } from '../services/authService';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Toggle } from '../components/common/Toggle';
import { DocumentTypeIcon } from '../components/common/DocumentTypeIcon';
import { SelectInput, TextInput } from '../components/common/FormControls';
import { cn } from '../utils/cn';
import { getInitials } from '../utils/format';

type SectionId = 'profile' | 'processing' | 'documents' | 'security';

const SECTIONS: Array<{ id: SectionId; label: string; icon: typeof User }> = [
  { id: 'profile', label: 'User Profile', icon: User },
  { id: 'processing', label: 'Processing & AI', icon: SlidersHorizontal },
  { id: 'documents', label: 'Document Categories', icon: Files },
  { id: 'security', label: 'Password & Security', icon: Lock },
];

export default function SettingsPage() {
  const { user, refreshProfile, toast } = useApp();
  const [saved, setSaved] = useState<AppSettings | null>(null);
  const [draft, setDraft] = useState<AppSettings | null>(null);
  const [aiStatus, setAiStatus] = useState<AiStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<SectionId>('profile');

  const [passwordForm, setPasswordForm] = useState({ current: '', next: '', confirm: '' });
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([settingsService.get(), settingsService.getAiStatus()])
      .then(([s, ai]) => {
        if (!active) return;
        setSaved(s);
        setDraft(s);
        setAiStatus(ai);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load settings.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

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
        security: draft.security,
      });
      setSaved(updated);
      setDraft(updated);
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
      toast('Password changed.', 'success');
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
      <Card bodyClassName="flex items-center justify-center py-12 text-[12px] text-slate-500">
        {error ? (
          <span className="text-red-600">{error}</span>
        ) : (
          <>
            <Loader2 size={16} className="mr-2 animate-spin text-blue-600" />
            Loading account settings…
          </>
        )}
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
      <div className="lg:col-span-3">
        <Card bodyClassName="p-2">
          <nav className="flex gap-1 overflow-x-auto lg:flex-col">
            {SECTIONS.map((section) => {
              const Icon = section.icon;
              return (
                <button
                  key={section.id}
                  type="button"
                  onClick={() => setActiveSection(section.id)}
                  className={cn(
                    'flex items-center gap-2 rounded-md px-3 py-2 text-left text-[12px] font-medium transition',
                    activeSection === section.id
                      ? 'bg-ink text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                  )}
                >
                  <Icon size={14} />
                  {section.label}
                </button>
              );
            })}
          </nav>
        </Card>
      </div>

      <div className="space-y-3.5 lg:col-span-9">
        {aiStatus && (
          <Card bodyClassName="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex items-center gap-2.5">
              <span
                className={cn(
                  'flex h-8 w-8 items-center justify-center rounded-md border',
                  aiStatus.configured
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-600'
                    : 'border-amber-200 bg-amber-50 text-amber-600',
                )}
              >
                <Cpu size={15} />
              </span>
              <div>
                <p className="text-[12.5px] font-semibold text-slate-800">
                  {aiStatus.provider} · {aiStatus.model}
                </p>
                <p className="text-[11px] text-slate-500">{aiStatus.message}</p>
              </div>
            </div>
            {aiStatus.configured ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                <CheckCircle2 size={14} /> Configured on server
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                <XCircle size={14} /> Key missing
              </span>
            )}
          </Card>
        )}

        {activeSection === 'profile' && (
          <Card title="User Profile" subtitle="Synced with your authenticated database account" bodyClassName="space-y-4 p-4">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-ink text-[14px] font-bold text-white">
                {getInitials(draft.profile.fullName || user?.fullName || 'U')}
              </span>
              <div>
                <p className="text-[14px] font-semibold text-slate-900">{draft.profile.fullName}</p>
                <p className="text-[12px] text-slate-500">{draft.profile.email}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <TextInput
                label="Full name"
                value={draft.profile.fullName}
                onChange={(e) => setDraft({ ...draft, profile: { ...draft.profile, fullName: e.target.value } })}
              />
              <TextInput
                label="Email address"
                type="email"
                value={draft.profile.email}
                onChange={(e) => setDraft({ ...draft, profile: { ...draft.profile, email: e.target.value } })}
              />
              <TextInput
                label="Role"
                value={draft.profile.role}
                onChange={(e) => setDraft({ ...draft, profile: { ...draft.profile, role: e.target.value } })}
              />
              <TextInput
                label="Department"
                value={draft.profile.department}
                onChange={(e) => setDraft({ ...draft, profile: { ...draft.profile, department: e.target.value } })}
              />
            </div>
          </Card>
        )}

        {activeSection === 'processing' && (
          <Card title="Processing & AI Preferences" subtitle="Applied to every new pipeline run" bodyClassName="space-y-4 p-4">
            <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3">
              <div>
                <p className="text-[12.5px] font-semibold text-slate-800">Automatic AI classification</p>
                <p className="text-[11px] text-slate-500">Combine Gemini structured classification with content indicator rules.</p>
              </div>
              <Toggle
                checked={draft.processing.autoClassify}
                onChange={(checked) => setDraft({ ...draft, processing: { ...draft.processing, autoClassify: checked } })}
                label="Automatic AI classification"
              />
            </div>
            <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3">
              <div>
                <p className="text-[12.5px] font-semibold text-slate-800">Targeted retry for low-confidence fields</p>
                <p className="text-[11px] text-slate-500">Re-read flagged low-confidence fields with a focused second Gemini pass.</p>
              </div>
              <Toggle
                checked={draft.processing.targetedRetry}
                onChange={(checked) => setDraft({ ...draft, processing: { ...draft.processing, targetedRetry: checked } })}
                label="Targeted retry"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <TextInput
                label="Confidence auto-approval threshold (%)"
                type="number"
                value={String(draft.processing.confidenceThreshold)}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    processing: {
                      ...draft.processing,
                      confidenceThreshold: Math.min(100, Math.max(50, Number(e.target.value) || 92)),
                    },
                  })
                }
              />
              <SelectInput
                label="Duplicate sensitivity"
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
        )}

        {activeSection === 'documents' && (
          <Card title="Document Categories" subtitle="Supported classification & extraction schemas" bodyClassName="grid grid-cols-1 gap-2.5 p-4 sm:grid-cols-2">
            {DOCUMENT_TYPES.map((type: DocumentType) => (
              <div key={type} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2.5">
                <div className="flex items-center gap-2.5">
                  <DocumentTypeIcon type={type} size="sm" />
                  <span className="text-[12px] font-semibold text-slate-800">{type}</span>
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
        )}

        {activeSection === 'security' && (
          <Card title="Change password" subtitle="Updates your real account password securely with bcrypt" bodyClassName="p-4">
            <form onSubmit={handlePasswordSubmit} className="max-w-md space-y-3">
              <TextInput
                label="Current password"
                type="password"
                value={passwordForm.current}
                onChange={(e) => setPasswordForm({ ...passwordForm, current: e.target.value })}
              />
              <TextInput
                label="New password"
                type="password"
                value={passwordForm.next}
                onChange={(e) => setPasswordForm({ ...passwordForm, next: e.target.value })}
              />
              <TextInput
                label="Confirm new password"
                type="password"
                value={passwordForm.confirm}
                onChange={(e) => setPasswordForm({ ...passwordForm, confirm: e.target.value })}
              />
              {passwordMsg && (
                <p className={cn('text-[12px]', passwordMsg.tone === 'error' ? 'text-red-600' : 'text-emerald-700')}>
                  {passwordMsg.text}
                </p>
              )}
              <Button type="submit" variant="primary" size="sm" disabled={passwordBusy}>
                {passwordBusy ? 'Updating…' : 'Update password'}
              </Button>
            </form>
          </Card>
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
  );
}
