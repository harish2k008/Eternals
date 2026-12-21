import {
  BarChart3,
  ClipboardCheck,
  FileStack,
  GitCompare,
  LayoutDashboard,
  ScanText,
  Settings,
  UploadCloud,
  Workflow,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  end?: boolean;
  section: 'Workspace' | 'Intelligence' | 'Account';
  badge?: 'review';
}

export const navItems: NavItem[] = [
  { label: 'Overview', to: '/', icon: LayoutDashboard, end: true, section: 'Workspace' },
  { label: 'Documents', to: '/documents', icon: FileStack, section: 'Workspace' },
  { label: 'Upload Documents', to: '/upload', icon: UploadCloud, section: 'Workspace' },
  { label: 'Processing Pipeline', to: '/pipeline', icon: Workflow, section: 'Intelligence' },
  { label: 'Extraction Results', to: '/extraction', icon: ScanText, section: 'Intelligence' },
  { label: 'Validation & Comparison', to: '/validation', icon: GitCompare, section: 'Intelligence' },
  {
    label: 'Review Center',
    to: '/review',
    icon: ClipboardCheck,
    section: 'Intelligence',
    badge: 'review',
  },
  { label: 'Analytics', to: '/analytics', icon: BarChart3, section: 'Account' },
  { label: 'Settings', to: '/settings', icon: Settings, section: 'Account' },
];

export const navSections: Array<NavItem['section']> = ['Workspace', 'Intelligence', 'Account'];

export interface RouteMeta {
  title: string;
  subtitle: string;
  breadcrumb: string;
}

export const routeMeta: Record<string, RouteMeta> = {
  '/': {
    title: 'Dashboard',
    subtitle: 'Monitor document throughput, verification quality and review workload.',
    breadcrumb: 'Overview',
  },
  '/documents': {
    title: 'Documents',
    subtitle: 'Search, filter and inspect every document in your workspace.',
    breadcrumb: 'Documents',
  },
  '/upload': {
    title: 'Upload Documents',
    subtitle: 'Add source documents for classification, extraction and verification.',
    breadcrumb: 'Upload Documents',
  },
  '/pipeline': {
    title: 'Processing Pipeline',
    subtitle: 'Follow each document through the 11-stage intelligence workflow.',
    breadcrumb: 'Processing Pipeline',
  },
  '/extraction': {
    title: 'Extraction Results',
    subtitle: 'Review structured fields, confidence scores and source regions.',
    breadcrumb: 'Extraction Results',
  },
  '/validation': {
    title: 'Validation & Comparison',
    subtitle: 'Compare values across documents and resolve cross-record conflicts.',
    breadcrumb: 'Validation & Comparison',
  },
  '/review': {
    title: 'Review Center',
    subtitle: 'Resolve flagged fields and approve or reject exceptions.',
    breadcrumb: 'Review Center',
  },
  '/analytics': {
    title: 'Analytics',
    subtitle: 'Measure throughput, quality, duplicates and processing duration.',
    breadcrumb: 'Analytics',
  },
  '/settings': {
    title: 'Settings',
    subtitle: 'Manage your profile, processing rules and workspace preferences.',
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
