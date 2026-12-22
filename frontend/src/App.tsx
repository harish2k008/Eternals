import { BrowserRouter } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { AppProvider, useApp } from './hooks/useApp';
import { AppRoutes } from './routes/AppRoutes';
import AuthPage from './pages/AuthPage';

function AppShell() {
  const { user, authLoading } = useApp();

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <div className="flex items-center gap-2.5 text-[12.5px] font-medium text-zinc-600">
          <Loader2 size={15} className="animate-spin text-zinc-800" />
          Loading workspace…
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  return <AppRoutes />;
}

export default function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AppProvider>
        <AppShell />
      </AppProvider>
    </BrowserRouter>
  );
}
