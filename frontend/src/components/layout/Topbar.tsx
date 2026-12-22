import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Check,
  ChevronDown,
  CircleAlert,
  Copy,
  Menu,
  Search,
  Settings,
  ShieldCheck,
  UploadCloud,
  User,
  X,
} from 'lucide-react';
import { useApp } from '../../hooks/useApp';
import { useClickOutside } from '../../hooks/useClickOutside';
import { getRouteMeta } from '../../routes/navigation';
import { cn } from '../../utils/cn';
import { formatRelativeTime, getInitials } from '../../utils/format';
import { DocumentTypeIcon } from '../common/DocumentTypeIcon';

function activityIcon(kind: string) {
  if (kind === 'upload') return UploadCloud;
  if (kind === 'duplicate') return Copy;
  if (kind === 'validation') return ShieldCheck;
  if (kind === 'review') return CircleAlert;
  return Check;
}

export function Topbar({ onOpenSidebar }: { onOpenSidebar: () => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    user,
    documents,
    activities,
    pendingReviewCount,
    dismissNotification,
    dismissAllNotifications,
    logout,
    toast,
  } = useApp();
  const meta = getRouteMeta(location.pathname);
  const initials = getInitials(user?.fullName ?? 'U');

  const [searchValue, setSearchValue] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [dismissingId, setDismissingId] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState(false);
  const searchRef = useClickOutside<HTMLDivElement>(() => setSearchOpen(false));
  const notificationsRef = useClickOutside<HTMLDivElement>(() => setNotificationsOpen(false));
  const profileRef = useClickOutside<HTMLDivElement>(() => setProfileOpen(false));
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (event.key === '/' && !isTyping) {
        event.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    setSearchOpen(false);
    setNotificationsOpen(false);
    setProfileOpen(false);
    setSearchValue('');
  }, [location.pathname, location.search]);

  const searchResults = useMemo(() => {
    const query = searchValue.trim().toLowerCase();
    if (!query) return [];
    return documents
      .filter(
        (doc) =>
          doc.name.toLowerCase().includes(query) ||
          doc.type.toLowerCase().includes(query) ||
          doc.id.toLowerCase().includes(query) ||
          (doc.vendor ?? '').toLowerCase().includes(query),
      )
      .slice(0, 6);
  }, [documents, searchValue]);

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const query = searchValue.trim();
    if (!query) return;
    setSearchOpen(false);
    navigate(`/documents?search=${encodeURIComponent(query)}`);
  };

  const selectResult = (docId: string) => {
    setSearchOpen(false);
    setSearchValue('');
    navigate(`/documents?doc=${docId}`);
  };

  const activeNotifications = useMemo(
    () => activities.filter((item) => !item.dismissedAt),
    [activities],
  );
  const unreadNotificationsCount = useMemo(
    () => activeNotifications.filter((item) => !item.readAt).length,
    [activeNotifications],
  );
  const recentNotifications = activeNotifications.slice(0, 6);

  const handleDismissNotification = async (id: string) => {
    if (dismissingId) return;
    setDismissingId(id);
    try {
      await dismissNotification(id);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to dismiss notification.', 'error');
    } finally {
      setDismissingId(null);
    }
  };

  const handleClearNotifications = async () => {
    if (clearingAll || activeNotifications.length === 0) return;
    setClearingAll(true);
    try {
      await dismissAllNotifications();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to clear notifications.', 'error');
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-canvas/95 backdrop-blur">
      <div className="flex min-h-[64px] items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-7">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onOpenSidebar}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:bg-slate-50 lg:hidden"
            aria-label="Open navigation"
          >
            <Menu size={18} />
          </button>
          <div className="min-w-0">
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[10.5px] font-medium text-slate-400">
              <span>Pages</span>
              <span>/</span>
              <span className="truncate text-slate-600">{meta.breadcrumb}</span>
            </nav>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <h1 className="truncate text-[21px] font-bold leading-tight tracking-[-0.025em] text-slate-900">
                {meta.title}
              </h1>
              <p className="hidden truncate text-[11.5px] text-slate-500 xl:block">{meta.subtitle}</p>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div ref={searchRef} className="relative hidden md:block">
            <form onSubmit={submitSearch} className="relative">
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                ref={searchInputRef}
                value={searchValue}
                onChange={(event) => {
                  setSearchValue(event.target.value);
                  setSearchOpen(true);
                }}
                onFocus={() => setSearchOpen(true)}
                placeholder="Search documents..."
                aria-label="Search documents"
                className="h-9 w-[210px] rounded-md border border-slate-200 bg-white pl-8 pr-11 text-[12px] text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-500/10 lg:w-[250px]"
              />
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[9.5px] font-medium text-slate-400 lg:block">
                /
              </kbd>
            </form>

            {searchOpen && searchValue.trim().length > 0 && (
              <div className="absolute right-0 top-[calc(100%+8px)] z-40 w-[340px] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-pop">
                <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
                  <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                    Documents
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchValue('');
                      setSearchOpen(false);
                    }}
                    className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                    aria-label="Clear search"
                  >
                    <X size={13} />
                  </button>
                </div>
                {searchResults.length > 0 ? (
                  <ul className="max-h-[310px] overflow-y-auto py-1">
                    {searchResults.map((doc) => (
                      <li key={doc.id}>
                        <button
                          type="button"
                          onClick={() => selectResult(doc.id)}
                          className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition hover:bg-slate-50"
                        >
                          <DocumentTypeIcon type={doc.type} size="sm" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12px] font-semibold text-slate-800">
                              {doc.name}
                            </span>
                            <span className="block truncate text-[10.5px] text-slate-500">
                              {doc.type} · {doc.vendor ?? 'Unassigned vendor'}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-3 py-5 text-center text-[12px] text-slate-500">
                    No documents match “{searchValue.trim()}”.
                  </p>
                )}
                <form onSubmit={submitSearch} className="border-t border-slate-100 p-2">
                  <button
                    type="submit"
                    className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-[11.5px] font-semibold text-blue-700 transition hover:bg-blue-50"
                  >
                    Search all documents for “{searchValue.trim()}”
                    <span aria-hidden="true">↵</span>
                  </button>
                </form>
              </div>
            )}
          </div>

          <Link
            to="/documents"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:bg-slate-50 md:hidden"
            aria-label="Search documents"
          >
            <Search size={16} />
          </Link>

          <div ref={notificationsRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setNotificationsOpen((prev) => !prev);
                setProfileOpen(false);
              }}
              className={cn(
                'relative inline-flex h-9 w-9 items-center justify-center rounded-md border bg-white text-slate-600 shadow-sm transition hover:bg-slate-50 hover:text-slate-900',
                notificationsOpen ? 'border-slate-300 bg-slate-50' : 'border-slate-200',
              )}
              aria-label={`Notifications${pendingReviewCount > 0 ? `, ${pendingReviewCount} documents need review` : ''}`}
              aria-expanded={notificationsOpen}
            >
              <Bell size={16} />
              {unreadNotificationsCount > 0 && (
                <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-orange-500 ring-2 ring-white" />
              )}
            </button>

            {notificationsOpen && (
              <div className="absolute right-0 top-[calc(100%+8px)] z-40 w-[320px] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-pop">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2.5">
                  <div>
                    <p className="text-[12px] font-semibold text-slate-800">Notifications</p>
                    <p className="text-[10.5px] text-slate-500">
                      {activeNotifications.length > 0
                        ? `${activeNotifications.length} active notification${activeNotifications.length === 1 ? '' : 's'}`
                        : 'All caught up'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {activeNotifications.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleClearNotifications()}
                        disabled={clearingAll}
                        className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50"
                      >
                        {clearingAll ? 'Clearing…' : 'Clear all'}
                      </button>
                    )}
                    <span className="rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-700">
                      {pendingReviewCount} need review
                    </span>
                  </div>
                </div>
                {recentNotifications.length > 0 ? (
                  <ul className="max-h-[300px] divide-y divide-slate-100 overflow-y-auto">
                    {recentNotifications.map((item) => {
                      const Icon = activityIcon(item.kind);
                      const isDismissing = dismissingId === item.id;
                      return (
                        <li key={item.id} className="flex items-start gap-2.5 px-3.5 py-2.5">
                          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600">
                            <Icon size={13} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-[11.5px] font-semibold text-slate-800">{item.title}</p>
                            <p className="truncate text-[10.5px] text-slate-500">{item.documentName}</p>
                            <p className="mt-0.5 text-[10px] text-slate-400">
                              {formatRelativeTime(item.timestamp)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleDismissNotification(item.id)}
                            disabled={isDismissing || clearingAll}
                            className="mt-0.5 shrink-0 rounded p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 disabled:opacity-40"
                            aria-label={`Dismiss ${item.title}`}
                            title="Dismiss notification"
                          >
                            <X size={12} />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="px-3.5 py-6 text-center text-[11.5px] text-slate-500">
                    You&apos;re all caught up. No active notifications.
                  </p>
                )}
                <div className="border-t border-slate-100 p-2">
                  <Link
                    to="/review"
                    onClick={() => setNotificationsOpen(false)}
                    className="flex w-full items-center justify-center rounded-md px-2.5 py-2 text-[11.5px] font-semibold text-blue-700 transition hover:bg-blue-50"
                  >
                    Open Review Center
                  </Link>
                </div>
              </div>
            )}
          </div>

          <div ref={profileRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setProfileOpen((prev) => !prev);
                setNotificationsOpen(false);
              }}
              className={cn(
                'flex h-9 items-center gap-2 rounded-md border bg-white py-1 pl-1 pr-1.5 shadow-sm transition hover:bg-slate-50',
                profileOpen ? 'border-slate-300' : 'border-slate-200',
              )}
              aria-label="Open profile menu"
              aria-expanded={profileOpen}
            >
              <span className="relative flex h-7 w-7 items-center justify-center rounded-[5px] bg-ink text-[10px] font-bold text-white">
                {initials}
                <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border-[1.5px] border-white bg-emerald-500" />
              </span>
              <span className="hidden text-left leading-tight xl:block">
                <span className="block text-[11.5px] font-semibold text-slate-800">{user?.fullName ?? 'Account'}</span>
                <span className="block text-[9.5px] text-slate-500">{user?.role ?? 'Member'}</span>
              </span>
              <ChevronDown size={13} className="hidden text-slate-400 sm:block" />
            </button>

            {profileOpen && (
              <div className="absolute right-0 top-[calc(100%+8px)] z-40 w-[244px] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-pop">
                <div className="flex items-center gap-2.5 border-b border-slate-100 px-3.5 py-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-ink text-[11px] font-bold text-white">
                    {initials}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-semibold text-slate-800">{user?.fullName ?? 'Account'}</p>
                    <p className="truncate text-[10.5px] text-slate-500">{user?.email ?? ''}</p>
                  </div>
                </div>
                <div className="p-1.5">
                  <Link
                    to="/settings"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[12px] font-medium text-slate-700 transition hover:bg-slate-50"
                  >
                    <User size={14} className="text-slate-400" />
                    My profile
                  </Link>
                  <Link
                    to="/settings"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[12px] font-medium text-slate-700 transition hover:bg-slate-50"
                  >
                    <Settings size={14} className="text-slate-400" />
                    Workspace settings
                  </Link>
                </div>
                <div className="border-t border-slate-100 p-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      logout();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[12px] font-medium text-red-600 transition hover:bg-red-50"
                  >
                    <span className="flex h-3.5 w-3.5 items-center justify-center">
                      <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                    </span>
                    Sign out
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
