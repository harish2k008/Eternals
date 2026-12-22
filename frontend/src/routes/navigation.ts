import {
  BarChart3,
  ClipboardCheck,
  FileStack,
  LayoutDashboard,
  ScanText,
  Settings,
  Workflow,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  end?: boolean;
  badge?: 'review';
  section: 'workspace' | 'system';
}

export const navItems: NavItem[] = [
  { label: 'Dashboard', to: '/', icon: LayoutDashboard, end: true, section: 'workspace' },
  { label: 'Documents', to: '/documents', icon: FileStack, section: 'workspace' },
  { label: 'Pipeline', to: '/pipeline', icon: Workflow, section: 'workspace' },
  {
    label: 'Human Verification',
    to: '/review',
    icon: ClipboardCheck,
    badge: 'review',
    section: 'workspace',
  },
  { label: 'Final Verification', to: '/extraction', icon: ScanText, section: 'workspace' },
  { label: 'Analytics', to: '/analytics', icon: BarChart3, section: 'system' },
  { label: 'Settings', to: '/settings', icon: Settings, section: 'system' },
];

export const navSections: Array<{ id: 'workspace' | 'system'; label: string }> = [
  { id: 'workspace', label: 'Workspace' },
  { id: 'system', label: 'Insights & System' },
];

export interface RouteMeta {
  title: string;
  subtitle: string;
  breadcrumb: string;
}

export const routeMeta: Record<string, RouteMeta> = {
  '/': {
    title: 'Dashboard',
    subtitle: 'Overview of your uploaded documents and items requiring attention.',
    breadcrumb: 'Dashboard',
  },
  '/documents': {
    title: 'Documents',
    subtitle: 'Manage, upload, search, and export your documents.',
    breadcrumb: 'Documents',
  },
  '/upload': {
    title: 'Upload Documents',
    subtitle: 'Add documents for information extraction and validation.',
    breadcrumb: 'Upload',
  },
  '/pipeline': {
    title: 'Pipeline',
    subtitle: 'Track document progress and see the recommended next action for each file.',
    breadcrumb: 'Pipeline',
  },
  '/review': {
    title: 'Human Verification',
    subtitle: 'Review and resolve flagged fields before final verification.',
    breadcrumb: 'Human Verification',
  },
  '/extraction': {
    title: 'Final Verification',
    subtitle: 'Inspect verified information and export to CSV or Excel.',
    breadcrumb: 'Final Verification',
  },
  '/validation': {
    title: 'Document Comparison',
    subtitle: 'Compare extracted values across multiple documents.',
    breadcrumb: 'Comparison',
  },
  '/analytics': {
    title: 'Analytics',
    subtitle: 'Real-time metrics, document volume, verification outcomes, and processing trends.',
    breadcrumb: 'Analytics',
  },
  '/settings': {
    title: 'Settings',
    subtitle: 'Manage your general, document, verification, and account security preferences.',
    breadcrumb: 'Settings',
  },
};

const notFoundMeta: RouteMeta = {
  title: 'Page not found',
  subtitle: 'The page you requested does not exist.',
  breadcrumb: 'Not found',
};

export function getRouteMeta(pathname: string): RouteMeta {
  return routeMeta[pathname] ?? notFoundMeta;
}
