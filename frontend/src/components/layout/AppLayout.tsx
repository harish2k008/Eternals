import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useLocalStorage } from '../../hooks/useLocalStorage';
import { cn } from '../../utils/cn';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';

export function AppLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useLocalStorage<boolean>(
    'eternals.sidebar.collapsed',
    false,
  );
  const location = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-canvas">
      <Sidebar
        open={sidebarOpen}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        onClose={() => setSidebarOpen(false)}
      />
      <div
        className={cn(
          'flex min-h-screen min-w-0 flex-col bg-canvas transition-[padding] duration-150',
          sidebarCollapsed ? 'lg:pl-[64px]' : 'lg:pl-[228px]',
        )}
      >
        <Topbar onOpenSidebar={() => setSidebarOpen(true)} />
        <main className="min-w-0 flex-1 bg-canvas">
          <Outlet />
        </main>
        <footer className="flex w-full items-center justify-between gap-2 border-t border-zinc-100 px-5 py-3 text-[11px] text-zinc-400 sm:px-7">
          <span>Eternals · Document Management</span>
          <span className="font-mono text-[10.5px]">© 2026</span>
        </footer>
      </div>
    </div>
  );
}
