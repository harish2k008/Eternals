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
  AuthUser,
  DocumentItem,
  DocumentType,
  ReviewDecision,
  ToastMessage,
  ToastTone,
} from '../types';
import { authService } from '../services/authService';
import { documentsService } from '../services/documentsService';
import { reviewService } from '../services/reviewService';
import { getAuthToken, setAuthToken, setUnauthorizedHandler } from '../services/http';
import { cn } from '../utils/cn';

interface AppContextValue {
  user: AuthUser | null;
  authLoading: boolean;
  dataLoading: boolean;
  dataError: string | null;
  documents: DocumentItem[];
  activities: ActivityEvent[];
  decisions: Record<string, ReviewDecision>;
  pendingReviewCount: number;
  login: (email: string, password: string) => Promise<void>;
  register: (fullName: string, email: string, password: string) => Promise<void>;
  logout: () => void;
  refreshProfile: () => Promise<void>;
  refreshAll: () => Promise<void>;
  refreshDocuments: () => Promise<void>;
  refreshActivities: () => Promise<void>;
  dismissNotification: (activityId: string) => Promise<void>;
  dismissAllNotifications: () => Promise<void>;
  markNotificationRead: (activityId: string) => Promise<void>;
  deleteDocument: (docId: string) => Promise<void>;
  updateDocumentCategory: (
    docId: string,
    documentType: DocumentType,
    reason?: string,
    reprocess?: boolean,
  ) => Promise<DocumentItem>;
  submitReview: (
    docId: string,
    decision: 'approved' | 'rejected',
    comments: string,
  ) => Promise<{ finalized?: boolean; workflowState?: string }>;
  toast: (message: string, tone?: ToastTone) => void;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

const toastToneStyles: Record<ToastTone, { tile: string; icon: typeof CheckCircle2 }> = {
  success: { tile: 'bg-emerald-50 text-emerald-600 border-emerald-100', icon: CheckCircle2 },
  info: { tile: 'bg-blue-50 text-blue-600 border-blue-100', icon: Info },
  warning: { tile: 'bg-amber-50 text-amber-600 border-amber-100', icon: AlertTriangle },
  error: { tile: 'bg-red-50 text-red-600 border-red-100', icon: XCircle },
};

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [activities, setActivities] = useState<ActivityEvent[]>([]);
  const [decisions, setDecisions] = useState<Record<string, ReviewDecision>>({});
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, tone: ToastTone = 'success') => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      const timer = window.setTimeout(() => dismissToast(id), 4600);
      timersRef.current.set(id, timer);
    },
    [dismissToast],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const clearSession = useCallback(() => {
    documentsService.clearPreviewCache();
    setAuthToken(null);
    setUser(null);
    setDocuments([]);
    setActivities([]);
    setDecisions({});
    setDataError(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearSession();
    });
    return () => setUnauthorizedHandler(null);
  }, [clearSession]);

  const refreshDocuments = useCallback(async () => {
    const items = await documentsService.listAll();
    setDocuments(items);
  }, []);

  const refreshActivities = useCallback(async () => {
    const items = await documentsService.listActivities(40);
    setActivities(items);
  }, []);

  const markNotificationRead = useCallback(async (activityId: string) => {
    const updated = await documentsService.markActivityRead(activityId);
    setActivities((prev) => prev.map((item) => (item.id === activityId ? updated : item)));
  }, []);

  const dismissNotification = useCallback(async (activityId: string) => {
    const updated = await documentsService.dismissActivity(activityId);
    setActivities((prev) => prev.map((item) => (item.id === activityId ? updated : item)));
  }, []);

  const dismissAllNotifications = useCallback(async () => {
    const res = await documentsService.dismissAllActivities();
    setActivities((prev) =>
      prev.map((item) =>
        item.dismissedAt ? item : { ...item, readAt: item.readAt ?? res.dismissedAt, dismissedAt: res.dismissedAt },
      ),
    );
  }, []);

  const refreshAll = useCallback(async () => {
    setDataLoading(true);
    setDataError(null);
    try {
      const [docs, acts, decs] = await Promise.all([
        documentsService.listAll(),
        documentsService.listActivities(40),
        reviewService.listDecisions(),
      ]);
      setDocuments(docs);
      setActivities(acts);
      setDecisions(decs.decisions);
    } catch (error) {
      setDataError(error instanceof Error ? error.message : 'Unable to load workspace data.');
    } finally {
      setDataLoading(false);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const res = await authService.me();
    setUser(res.user);
  }, []);

  // Bootstrap session from persisted JWT if present.
  useEffect(() => {
    let active = true;
    const token = getAuthToken();
    if (!token) {
      setAuthLoading(false);
      return;
    }
    authService
      .me()
      .then((res) => {
        if (!active) return;
        setUser(res.user);
      })
      .catch(() => {
        if (!active) return;
        setAuthToken(null);
        setUser(null);
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Load real workspace data when authenticated.
  useEffect(() => {
    if (!user) return;
    void refreshAll();
  }, [user?.id, refreshAll]);

  // Poll quietly while any document is still processing so statuses update live.
  const hasProcessing = documents.some((doc) => doc.status === 'processing');
  useEffect(() => {
    if (!user || !hasProcessing) return;
    const interval = window.setInterval(() => {
      void refreshDocuments().catch(() => undefined);
      void refreshActivities().catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(interval);
  }, [user, hasProcessing, refreshDocuments, refreshActivities]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await authService.login({ email, password });
    setAuthToken(res.token);
    setUser(res.user);
  }, []);

  const register = useCallback(async (fullName: string, email: string, password: string) => {
    const res = await authService.register({ fullName, email, password });
    setAuthToken(res.token);
    setUser(res.user);
  }, []);

  const logout = useCallback(() => {
    clearSession();
    toast('Signed out of Eternals.', 'info');
  }, [clearSession, toast]);

  const deleteDocument = useCallback(
    async (docId: string) => {
      await documentsService.delete(docId);
      setDocuments((prev) => prev.filter((doc) => doc.id !== docId));
      setActivities((prev) =>
        prev.filter((item) => item.documentId !== docId),
      );
      await refreshActivities().catch(() => undefined);
      toast('Document deleted successfully.', 'success');
    },
    [refreshActivities, toast],
  );

  const updateDocumentCategory = useCallback(
    async (docId: string, documentType: DocumentType, reason?: string, reprocess = false) => {
      const res = await documentsService.updateCategory(docId, { documentType, reason, reprocess });
      setDocuments((prev) => prev.map((doc) => (doc.id === docId ? res.document : doc)));
      await refreshActivities().catch(() => undefined);
      toast(
        reprocess
          ? `Category updated to ${documentType} and re-extraction queued.`
          : `Category updated to ${documentType}.`,
        'success',
      );
      return res.document;
    },
    [refreshActivities, toast],
  );

  const submitReview = useCallback(
    async (docId: string, decision: 'approved' | 'rejected', comments: string) => {
      const target = documents.find((doc) => doc.id === docId);
      const record = await reviewService.submitDecision(docId, decision, comments);
      setDecisions((prev) => ({
        ...prev,
        [docId]: {
          documentId: record.documentId,
          decision: record.decision,
          comments: record.comments,
          reviewer: record.reviewer,
          decidedAt: record.decidedAt,
        },
      }));
      await Promise.all([refreshDocuments(), refreshActivities()]);
      if (decision === 'approved') {
        if (record.finalized === false || record.workflowState === 'VERIFICATION_FAILED') {
          toast(
            `${target?.name ?? 'Document'} could not be finalized — required fields remain missing or invalid.`,
            'warning',
          );
        } else {
          toast(`${target?.name ?? 'Document'} approved and verified.`, 'success');
        }
      } else {
        toast(`${target?.name ?? 'Document'} rejected and moved to failed validations.`, 'warning');
      }
      return { finalized: record.finalized, workflowState: record.workflowState };
    },
    [documents, refreshDocuments, refreshActivities, toast],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      authLoading,
      dataLoading,
      dataError,
      documents,
      activities,
      decisions,
      pendingReviewCount: documents.filter((doc) => doc.status === 'pending_review').length,
      login,
      register,
      logout,
      refreshProfile,
      refreshAll,
      refreshDocuments,
      refreshActivities,
      dismissNotification,
      dismissAllNotifications,
      markNotificationRead,
      deleteDocument,
      updateDocumentCategory,
      submitReview,
      toast,
    }),
    [
      user,
      authLoading,
      dataLoading,
      dataError,
      documents,
      activities,
      decisions,
      login,
      register,
      logout,
      refreshProfile,
      refreshAll,
      refreshDocuments,
      refreshActivities,
      dismissNotification,
      dismissAllNotifications,
      markNotificationRead,
      deleteDocument,
      updateDocumentCategory,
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
