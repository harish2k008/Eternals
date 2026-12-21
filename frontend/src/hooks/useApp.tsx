import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import type {
  ActivityEvent,
  DocumentItem,
  ReviewDecision,
  ToastMessage,
  ToastTone,
} from '../types';
import { buildInitialActivities, buildInitialDocuments } from '../data/documents';
import { reviewService } from '../services/reviewService';
import { cn } from '../utils/cn';

const STORAGE_KEY = 'eternals-demo-state-v3';

interface DemoState {
  version: 1;
  documents: DocumentItem[];
  activities: ActivityEvent[];
  decisions: Record<string, ReviewDecision>;
}

interface AppContextValue {
  documents: DocumentItem[];
  activities: ActivityEvent[];
  decisions: Record<string, ReviewDecision>;
  pendingReviewCount: number;
  registerUploadedDocuments: (docs: DocumentItem[]) => void;
  markDocumentProcessed: (docId: string) => void;
  submitReview: (docId: string, decision: 'approved' | 'rejected', comments: string) => void;
  toast: (message: string, tone?: ToastTone) => void;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

function buildFreshState(): DemoState {
  return {
    version: 1,
    documents: buildInitialDocuments(),
    activities: buildInitialActivities(),
    decisions: {},
  };
}

function loadState(): DemoState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DemoState>;
      if (
        parsed.version === 1 &&
        Array.isArray(parsed.documents) &&
        parsed.documents.length > 0 &&
        Array.isArray(parsed.activities) &&
        parsed.decisions &&
        typeof parsed.decisions === 'object'
      ) {
        return parsed as DemoState;
      }
    }
  } catch {
    // Fall back to a fresh synthetic dataset.
  }
  return buildFreshState();
}

const toastToneStyles: Record<ToastTone, { tile: string; icon: typeof CheckCircle2 }> = {
  success: { tile: 'bg-emerald-50 text-emerald-600 border-emerald-100', icon: CheckCircle2 },
  info: { tile: 'bg-blue-50 text-blue-600 border-blue-100', icon: Info },
  warning: { tile: 'bg-amber-50 text-amber-600 border-amber-100', icon: AlertTriangle },
  error: { tile: 'bg-red-50 text-red-600 border-red-100', icon: XCircle },
};

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DemoState>(loadState);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Persistence is optional. The demo still runs in memory.
    }
  }, [state]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, tone: ToastTone = 'success') => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      const timer = window.setTimeout(() => dismissToast(id), 4600);
      timersRef.current.push(timer);
    },
    [dismissToast],
  );

  const registerUploadedDocuments = useCallback((docs: DocumentItem[]) => {
    if (docs.length === 0) return;
    setState((prev) => {
      const events: ActivityEvent[] = docs.map((doc, index) => ({
        id: `evt-${Date.now()}-${index}`,
        kind: 'upload',
        title: 'Document uploaded',
        detail: `Received through ${doc.source.toLowerCase()} · ${doc.name.split('.').pop()?.toUpperCase() ?? 'PDF'}.`,
        documentId: doc.id,
        documentName: doc.name,
        timestamp: doc.uploadedAt,
      }));
      return {
        ...prev,
        documents: [...docs, ...prev.documents],
        activities: [...events, ...prev.activities],
      };
    });
  }, []);

  const markDocumentProcessed = useCallback((docId: string) => {
    setState((prev) => {
      const target = prev.documents.find((doc) => doc.id === docId);
      if (!target) return prev;
      const updated: DocumentItem = {
        ...target,
        status: 'verified',
        verification: 'passed',
        confidence: Math.max(target.confidence, 97.6),
      };
      const event: ActivityEvent = {
        id: `evt-${Date.now()}-pipeline`,
        kind: 'validation',
        title: 'Validation completed',
        detail: '11-stage demo pipeline completed · all checks passed.',
        documentId: target.id,
        documentName: target.name,
        timestamp: new Date().toISOString(),
      };
      return {
        ...prev,
        documents: prev.documents.map((doc) => (doc.id === docId ? updated : doc)),
        activities: [event, ...prev.activities],
      };
    });
  }, []);

  const submitReview = useCallback(
    (docId: string, decision: 'approved' | 'rejected', comments: string) => {
      const target = state.documents.find((doc) => doc.id === docId);
      const record = reviewService.createDecision(docId, decision, comments, 'Deadpool');
      const event: ActivityEvent = {
        id: `evt-${Date.now()}-review`,
        kind: decision === 'approved' ? 'validation' : 'review',
        title: decision === 'approved' ? 'Validation completed' : 'Document rejected',
        detail:
          decision === 'approved'
            ? 'Reviewer approved flagged fields against source evidence.'
            : 'Reviewer rejected the document. It moved to failed validations.',
        documentId: docId,
        documentName: target?.name ?? 'Document',
        timestamp: record.decidedAt,
      };

      setState((prev) => ({
        ...prev,
        documents: prev.documents.map((doc) =>
          doc.id === docId
            ? {
                ...doc,
                status: decision === 'approved' ? 'verified' : 'failed',
                verification: decision === 'approved' ? 'passed' : 'failed',
                confidence:
                  decision === 'approved'
                    ? Math.round(Math.max(doc.confidence, 97.4) * 10) / 10
                    : doc.confidence,
              }
            : doc,
        ),
        decisions: { ...prev.decisions, [docId]: record },
        activities: [event, ...prev.activities],
      }));

      if (decision === 'approved') {
        toast(`${target?.name ?? 'Document'} approved and verified.`, 'success');
      } else {
        toast(`${target?.name ?? 'Document'} rejected and moved to failed validations.`, 'warning');
      }
    },
    [state.documents, toast],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      documents: state.documents,
      activities: state.activities,
      decisions: state.decisions,
      pendingReviewCount: state.documents.filter((doc) => doc.status === 'pending_review').length,
      registerUploadedDocuments,
      markDocumentProcessed,
      submitReview,
      toast,
    }),
    [
      state.documents,
      state.activities,
      state.decisions,
      registerUploadedDocuments,
      markDocumentProcessed,
      submitReview,
      toast,
    ],
  );

  return (
    <AppContext.Provider value={value}>
      {children}
      <div
        className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2"
        aria-live="polite"
      >
        {toasts.map((item) => {
          const tone = toastToneStyles[item.tone];
          const Icon = tone.icon;
          return (
            <div
              key={item.id}
              className="pointer-events-auto flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white p-3 shadow-pop"
              role="status"
            >
              <span
                className={cn(
                  'flex h-7 w-7 shrink-0 items-center justify-center rounded-md border',
                  tone.tile,
                )}
              >
                <Icon size={15} />
              </span>
              <p className="flex-1 pt-1 text-[12.5px] font-medium leading-snug text-slate-700">
                {item.message}
              </p>
              <button
                type="button"
                onClick={() => dismissToast(item.id)}
                className="rounded p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                aria-label="Dismiss notification"
              >
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used inside AppProvider');
  return context;
}
