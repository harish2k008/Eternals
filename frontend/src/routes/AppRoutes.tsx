import { Route, Routes } from 'react-router-dom';
import { AppLayout } from '../components/layout/AppLayout';
import { AnalyticsPage, DashboardPage, DocumentsPage, ExtractionPage, NotFoundPage, PipelinePage, ReviewPage, SettingsPage, UploadPage, ValidationPage } from './lazyPages';

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="documents" element={<DocumentsPage />} />
        <Route path="upload" element={<UploadPage />} />
        <Route path="pipeline" element={<PipelinePage />} />
        <Route path="extraction" element={<ExtractionPage />} />
        <Route path="validation" element={<ValidationPage />} />
        <Route path="review" element={<ReviewPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
