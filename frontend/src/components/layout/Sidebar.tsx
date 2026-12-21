import { NavLink, Link } from 'react-router-dom';
import { ShieldCheck, X } from 'lucide-react';
import logoMark from '../../assets/logo.svg';
import { useApp } from '../../hooks/useApp';
import { navItems, navSections } from '../../routes/navigation';
import { cn } from '../../utils/cn';

export function Sidebar({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { pendingReviewCount } = useApp();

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
          'fixed inset-y-0 left-0 z-50 flex w-[232px] flex-col border-r border-slate-200 bg-white transition-transform duration-200 lg:translate-x-0',
          open ? 'translate-x-0 shadow-pop' : '-translate-x-full',
        )}
        aria-label="Primary navigation"
      >
        <div className="flex h-[68px] shrink-0 items-center justify-between px-4">
          <Link to="/" onClick={onClose} className="flex items-center gap-2.5">
            <img src={logoMark} alt="" className="h-8 w-8" />
            <span className="leading-none">
              <span className="block text-[16.5px] font-bold tracking-[-0.03em] text-slate-900">
                Eternals
              </span>
              <span className="mt-1 block text-[8.5px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                Document Intelligence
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

        <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
          {navSections.map((section) => (
            <div key={section} className="mb-3 last:mb-0">
              <p className="mb-1.5 px-2.5 text-[9.5px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                {section}
              </p>
              <ul className="space-y-0.5">
                {navItems
                  .filter((item) => item.section === section)
                  .map((item) => {
                    const Icon = item.icon;
                    return (
                      <li key={item.to}>
                        <NavLink
                          to={item.to}
                          end={item.end}
                          onClick={onClose}
                          className={({ isActive }) =>
                            cn(
                              'group flex h-[34px] items-center gap-2.5 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                              isActive
                                ? 'bg-ink text-white shadow-sm'
                                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                            )
                          }
                        >
                          {({ isActive }) => (
                            <>
                              <Icon
                                size={15}
                                strokeWidth={2}
                                className={cn(
                                  'shrink-0 transition-colors',
                                  isActive ? 'text-white' : 'text-slate-500 group-hover:text-slate-700',
                                )}
                              />
                              <span className="min-w-0 flex-1 truncate">{item.label}</span>
                              {item.badge === 'review' && pendingReviewCount > 0 && (
                                <span
                                  className={cn(
                                    'rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold leading-none',
                                    isActive
                                      ? 'bg-white/15 text-white'
                                      : 'bg-orange-50 text-orange-700',
                                  )}
                                >
                                  {pendingReviewCount}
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
          ))}
        </nav>

        <div className="shrink-0 border-t border-slate-100 p-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-md border border-emerald-100 bg-emerald-50 text-emerald-600">
                <ShieldCheck size={15} />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-slate-700">Demo workspace</p>
                <p className="text-[10px] font-medium text-slate-600">Deadpool</p>
                <p className="text-[9.5px] text-slate-500">Operations Administrator</p>
                <p className="text-[10px] text-slate-500">Synthetic data · local only</p>
              </div>
            </div>
            <div className="mt-2.5 flex items-center gap-1.5 text-[10px] font-medium text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              All systems operational
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
