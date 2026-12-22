import { NavLink, Link } from 'react-router-dom';
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import logoMark from '../../assets/logo.svg';
import { useApp } from '../../hooks/useApp';
import { navItems, navSections } from '../../routes/navigation';
import { cn } from '../../utils/cn';
import { getInitials } from '../../utils/format';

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
  const initials = getInitials(user?.fullName ?? 'U');

  return (
    <>
      <div
        className={cn(
          'fixed inset-0 z-40 bg-zinc-900/30 transition-opacity lg:hidden',
          open ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex flex-col border-r border-zinc-200 bg-zinc-50 text-zinc-700 transition-[width,transform] duration-150 lg:translate-x-0',
          collapsed ? 'w-[228px] lg:w-[64px]' : 'w-[228px]',
          open ? 'translate-x-0 shadow-pop' : '-translate-x-full',
        )}
        aria-label="Primary navigation"
      >
        {/* Brand header */}
        <div
          className={cn(
            'flex h-[52px] shrink-0 items-center border-b border-zinc-200/80',
            collapsed ? 'justify-between px-4 lg:justify-center lg:px-2' : 'justify-between px-4',
          )}
        >
          <Link
            to="/"
            onClick={onClose}
            title={collapsed ? 'Eternals — Document Management' : undefined}
            className="flex min-w-0 items-center gap-2.5 rounded-[4px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
          >
            <img src={logoMark} alt="Eternals" className="h-7 w-7 shrink-0" />
            <span className={cn('min-w-0 leading-none', collapsed && 'lg:hidden')}>
              <span className="block truncate text-[14.5px] font-semibold tracking-[-0.02em] text-zinc-800">
                Eternals
              </span>
              <span className="mt-0.5 block truncate text-[10px] font-normal text-zinc-500">
                Verification Suite
              </span>
            </span>
          </Link>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-zinc-500 transition-colors hover:bg-zinc-200/60 hover:text-zinc-800 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400 lg:hidden"
            aria-label="Close navigation"
          >
            <X size={16} />
          </button>
        </div>

        {/* Grouped navigation */}
        <nav className="min-h-0 flex-1 overflow-y-auto overflow-x-visible px-2.5 py-4">
          <div className="space-y-5">
            {navSections.map((section) => {
              const items = navItems.filter((item) => item.section === section.id);
              return (
                <div key={section.id}>
                  <p
                    className={cn(
                      'mb-1.5 px-2.5 text-[10px] font-medium uppercase tracking-[0.09em] text-zinc-400',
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
                                'group relative flex h-[34px] items-center rounded-[4px] text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400',
                                collapsed
                                  ? 'gap-2.5 px-2.5 lg:justify-center lg:gap-0 lg:px-0'
                                  : 'gap-2.5 px-2.5',
                                isActive
                                  ? 'bg-zinc-200/75 font-semibold text-zinc-900'
                                  : 'font-normal text-zinc-600 hover:bg-zinc-200/50 hover:text-zinc-900',
                              )
                            }
                          >
                            {({ isActive }) => (
                              <>
                                {isActive && (
                                  <span
                                    aria-hidden="true"
                                    className="absolute inset-y-1.5 left-0 w-[2px] rounded-full bg-zinc-600"
                                  />
                                )}
                                <Icon
                                  size={15}
                                  strokeWidth={isActive ? 2 : 1.65}
                                  className={cn(
                                    'shrink-0 transition-colors',
                                    isActive
                                      ? 'text-zinc-800'
                                      : 'text-zinc-400 group-hover:text-zinc-700',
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
                                      'rounded-[3px] font-mono text-[10px] font-medium leading-none tabular-nums',
                                      collapsed
                                        ? 'px-1.5 py-0.5 lg:absolute lg:right-1 lg:top-1 lg:flex lg:h-3.5 lg:min-w-[14px] lg:items-center lg:justify-center lg:px-1 lg:py-0 lg:text-[9px]'
                                        : 'px-1.5 py-0.5',
                                      isActive
                                        ? 'border border-zinc-300 bg-white text-zinc-700'
                                        : 'border border-amber-200/90 bg-amber-50 text-amber-800',
                                    )}
                                  >
                                    {pendingReviewCount > 99 ? '99+' : pendingReviewCount}
                                  </span>
                                )}
                                {/* Hover tooltip shown only in desktop collapsed rail mode */}
                                {collapsed && (
                                  <span
                                    role="tooltip"
                                    className="pointer-events-none invisible absolute left-[calc(100%+10px)] top-1/2 z-50 hidden -translate-y-1/2 whitespace-nowrap rounded-[4px] border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-100 shadow-pop opacity-0 transition-opacity lg:block lg:group-hover:visible lg:group-hover:opacity-100 lg:group-focus-visible:visible lg:group-focus-visible:opacity-100"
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

        {/* Collapse toggle (desktop) + Account link */}
        <div className="shrink-0 space-y-1 border-t border-zinc-200/80 p-2.5">
          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={cn(
              'hidden h-8 w-full items-center rounded-[4px] text-[11.5px] font-normal text-zinc-500 transition-colors hover:bg-zinc-200/50 hover:text-zinc-800 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400 lg:flex',
              collapsed ? 'justify-center px-0' : 'gap-2 px-2.5',
            )}
          >
            {collapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
            {!collapsed && <span>Collapse sidebar</span>}
          </button>

          <Link
            to="/settings?section=security"
            onClick={onClose}
            title={collapsed ? `${user?.fullName ?? 'Account'} · ${user?.role ?? 'Member'}` : undefined}
            className={cn(
              'flex items-center rounded-[4px] transition-colors hover:bg-zinc-200/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400',
              collapsed ? 'gap-2.5 px-2 py-2 lg:justify-center lg:gap-0 lg:px-0' : 'gap-2.5 px-2 py-2',
            )}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[4px] border border-zinc-300/70 bg-zinc-200/70 text-[10.5px] font-semibold text-zinc-700">
              {initials}
            </span>
            <div className={cn('min-w-0 leading-tight', collapsed && 'lg:hidden')}>
              <p className="truncate text-[12px] font-medium text-zinc-800">
                {user?.fullName ?? 'Account'}
              </p>
              <p className="truncate text-[10.5px] text-zinc-500">
                {user?.role ?? 'Member'}
              </p>
            </div>
          </Link>
        </div>
      </aside>
    </>
  );
}
