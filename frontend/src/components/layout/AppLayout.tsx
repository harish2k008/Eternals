import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';

export function AppLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-canvas">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="flex min-h-screen min-w-0 flex-col lg:pl-[232px]">
        <Topbar onOpenSidebar={() => setSidebarOpen(true)} />
        <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 pb-8 pt-4 sm:px-6 lg:px-7">
          <Outlet />
        </main>
        <footer className="mx-auto flex w-full max-w-[1600px] flex-col items-center justify-between gap-1 px-4 pb-5 text-[10.5px] text-slate-400 sm:flex-row sm:px-6 lg:px-7">
          <span>© 2026 Eternals · Document Intelligence Platform</span>
          <span>Frontend demo · Synthetic data · No real OCR or AI processing runs</span>
        </footer>
      </div>
    </div>
  );
}
