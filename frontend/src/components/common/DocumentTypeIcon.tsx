import {
  Award,
  BarChart3,
  Briefcase,
  ClipboardList,
  CreditCard,
  FileSignature,
  FileText,
  IdCard,
  Landmark,
  ReceiptText,
  ShoppingCart,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { DocumentType } from '../../types';
import { cn } from '../../utils/cn';
import { documentTypeTone } from '../../utils/status';

const iconMap: Record<DocumentType, LucideIcon> = {
  Invoice: ReceiptText,
  Receipt: CreditCard,
  Certificate: Award,
  'Identity Document': IdCard,
  Contract: FileSignature,
  'Purchase Order': ShoppingCart,
  'Bank Statement': Landmark,
  'Resume / CV': Briefcase,
  Form: ClipboardList,
  Report: BarChart3,
  Other: FileText,
};

const sizeMap = {
  sm: { tile: 'h-7 w-7 rounded-md', icon: 14 },
  md: { tile: 'h-9 w-9 rounded-lg', icon: 17 },
  lg: { tile: 'h-11 w-11 rounded-lg', icon: 20 },
};

export function DocumentTypeIcon({
  type,
  size = 'md',
  className,
}: {
  type: DocumentType;
  size?: keyof typeof sizeMap;
  className?: string;
}) {
  const safeType = iconMap[type] ? type : 'Other';
  const Icon = iconMap[safeType];
  const sizing = sizeMap[size];
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center border',
        sizing.tile,
        documentTypeTone[safeType].tile,
        className,
      )}
      aria-hidden="true"
    >
      <Icon size={sizing.icon} strokeWidth={2} />
    </span>
  );
}

export function documentTypeIconComponent(type: DocumentType): LucideIcon {
  return iconMap[type] ?? FileText;
}
