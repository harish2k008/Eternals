import { NavLink, Link } from 'react-router-dom';
import { PanelLeftClose, PanelLeftOpen, ShieldCheck, X } from 'lucide-react';
import logoMark from '../../assets/logo.svg';
import { useApp } from '../../hooks/useApp';
import { navItems, navSections } from '../../routes/navigation';
import { cn } from '../../utils/cn';

export function Sidebar({
  open,
  collapsed,
  onToggleCollapse,
  onClose,
}: {
  open: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onClose: () => void;
}) {
  const { user, pendingReviewCount } = useApp();

  return (
    <>
      <div
        className={cn(
          'fixed inset-0 z-40 bg-slate-950/35 backdrop-blur-[1px] transition-opacity lg:hidden',
          open ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex flex-col border-r border-slate-200 bg-white transition-[width,transform] duration-200 lg:translate-x-0',
          collapsed ? 'w-[236px] lg:w-[72px]' : 'w-[236px]',
          open ? 'translate-x-0 shadow-pop' : '-translate-x-full',
        )}
        aria-label="Primary navigation"
      >
        {/* Brand header */}
        <div
          className={cn(
            'flex h-[64px] shrink-0 items-center border-b border-slate-100',
            collapsed ? 'justify-between px-4 lg:justify-center lg:px-2' : 'justify-between px-4',
          )}
        >
          <Link
            to="/"
            onClick={onClose}
            title={collapsed ? 'Eternals — Document Management' : undefined}
            className="flex min-w-0 items-center gap-2.5"
          >
            <img src={logoMark} alt="Eternals" className="h-8 w-8 shrink-0" />
            <span className={cn('min-w-0 leading-none', collapsed && 'lg:hidden')}>
              <span className="block truncate text-[16px] font-bold tracking-[-0.03em] text-slate-900">
                Eternals
              </span>
              <span className="mt-1 block truncate text-[8.5px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                Document Management
              </span>
            </span>
          </Link>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>

        {/* Grouped navigation */}
        <nav className="min-h-0 flex-1 overflow-y-auto overflow-x-visible px-2.5 py-3">
          <div className="space-y-4">
            {navSections.map((section, sectionIdx) => {
              const items = navItems.filter((item) => item.section === section.id);
              return (
                <div
                  key={section.id}
                  className={cn(sectionIdx > 0 && 'border-t border-slate-100 pt-3')}
                >
                  <p
                    className={cn(
                      'mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-[0.09em] text-slate-400',
                      collapsed && 'lg:sr-only',
                    )}
                  >
                    {section.label}
                  </p>
                  <ul className="space-y-0.5">
                    {items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <li key={item.to} className="relative">
                          <NavLink
                            to={item.to}
                            end={item.end}
                            onClick={onClose}
                            title={collapsed ? item.label : undefined}
                            aria-label={item.label}
                            className={({ isActive }) =>
                              cn(
                                'group relative flex h-[38px] items-center rounded-md text-[12.5px] font-medium transition-colors',
                                collapsed
                                  ? 'gap-2.5 px-2.5 lg:justify-center lg:gap-0 lg:px-0'
                                  : 'gap-2.5 px-2.5',
                                isActive
                                  ? 'bg-ink text-white shadow-sm'
                                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                              )
                            }
                          >
                            {({ isActive }) => (
                              <>
                                <Icon
                                  size={16}
                                  strokeWidth={1.85}
                                  className={cn(
                                    'shrink-0 transition-colors',
                                    isActive
                                      ? 'text-white'
                                      : 'text-slate-500 group-hover:text-slate-800',
                                  )}
                                />
                                <span
                                  className={cn(
                                    'min-w-0 flex-1 truncate',
                                    collapsed && 'lg:hidden',
                                  )}
                                >
                                  {item.label}
                                </span>
                                {item.badge === 'review' && pendingReviewCount > 0 && (
                                  <span
                                    className={cn(
                                      'rounded-full text-[10px] font-semibold leading-none tabular-nums',
                                      collapsed
                                        ? 'px-1.5 py-0.5 lg:absolute lg:right-1.5 lg:top-1.5 lg:h-4 lg:min-w-[16px] lg:px-1 lg:py-0 lg:flex lg:items-center lg:justify-center lg:text-[9px]'
                                        : 'px-1.5 py-0.5',
                                      isActive
                                        ? 'bg-white/20 text-white'
                                        : 'bg-amber-100 text-amber-800',
                                    )}
                                  >
                                    {pendingReviewCount > 99 ? '99+' : pendingReviewCount}
                                  </span>
                                )}
                                {/* Hover tooltip shown only in desktop collapsed rail mode */}
                                {collapsed && (
                                  <span
                                    role="tooltip"
                                    className="pointer-events-none invisible absolute left-[calc(100%+10px)] top-1/2 z-50 hidden -translate-y-1/2 whitespace-nowrap rounded-md border border-slate-200 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white shadow-md opacity-0 transition-opacity lg:block lg:group-hover:visible lg:group-hover:opacity-100 lg:group-focus-visible:visible lg:group-focus-visible:opacity-100"
                                  >
                                    {item.label}
                                    {item.badge === 'review' && pendingReviewCount > 0
                                      ? ` (${pendingReviewCount})`
                                      : ''}
                                  </span>
                                )}
                              </>
                            )}
                          </NavLink>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        </nav>

        {/* Collapse toggle (desktop) + Account card */}
        <div className="shrink-0 space-y-2 border-t border-slate-100 p-2.5">
          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={cn(
              'hidden h-8 w-full items-center rounded-md text-[11.5px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 lg:flex',
              collapsed ? 'justify-center px-0' : 'gap-2 px-2.5',
            )}
          >
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
            {!collapsed && <span>Collapse sidebar</span>}
          </button>

          <Link
            to="/settings?section=security"
            onClick={onClose}
            title={collapsed ? `${user?.fullName ?? 'Account'} · ${user?.role ?? 'Member'}` : undefined}
            className={cn(
              'block rounded-lg border border-slate-200 bg-slate-50/80 transition-colors hover:border-slate-300 hover:bg-slate-100/80',
              collapsed ? 'p-2.5 lg:flex lg:justify-center lg:p-2' : 'p-2.5',
            )}
          >
            <div className={cn('flex items-center gap-2.5', collapsed && 'lg:justify-center lg:gap-0')}>
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-emerald-100 bg-emerald-50 text-emerald-600">
                <ShieldCheck size={15} />
              </span>
              <div className={cn('min-w-0', collapsed && 'lg:hidden')}>
                <p className="truncate text-[11.5px] font-semibold text-slate-700">
                  {user?.fullName ?? 'Account'}
                </p>
                <p className="truncate text-[10px] text-slate-500">{user?.role ?? 'Member'}</p>
                <p className="truncate text-[9.5px] text-slate-400">{user?.email ?? ''}</p>
              </div>
            </div>
          </Link>
        </div>
      </aside>
    </>
  );
}
