import { useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent } from 'react';
import { FolderOpen, UploadCloud } from 'lucide-react';
import { cn } from '../../utils/cn';

export const ACCEPTED_UPLOAD_EXTENSIONS = ['pdf', 'docx', 'jpg', 'jpeg', 'png'];
export const ACCEPTED_UPLOAD_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/jpeg',
  'image/png',
  'image/jpg',
];
export const MAX_UPLOAD_SIZE_MB = 10;

export function UploadDropzone({
  onFiles,
  disabled = false,
}: {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
}) {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const openPicker = () => {
    if (!disabled) inputRef.current?.click();
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (disabled) return;
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) onFiles(files);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!disabled) setDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragging(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openPicker();
    }
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label="Drop documents here or browse files"
      aria-disabled={disabled}
      onClick={openPicker}
      onKeyDown={handleKeyDown}
      onDragEnter={handleDragOver}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={cn(
        'flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-5 py-7 text-center transition sm:py-9',
        dragging
          ? 'border-blue-500 bg-blue-50/70'
          : 'border-slate-300 bg-slate-50/60 hover:border-blue-400 hover:bg-blue-50/40',
        disabled && 'cursor-not-allowed opacity-60',
      )}
    >
      <span
        className={cn(
          'flex h-12 w-12 items-center justify-center rounded-xl border bg-white shadow-sm transition',
          dragging
            ? 'border-blue-200 text-blue-600'
            : 'border-slate-200 text-slate-500',
        )}
      >
        <UploadCloud size={23} strokeWidth={1.9} />
      </span>
      <p className="mt-3.5 text-[13.5px] font-semibold text-slate-800">
        {dragging ? 'Drop files to add them to the queue' : 'Drag and drop files here'}
      </p>
      <p className="mt-1 text-[11.5px] text-slate-500">
        or choose files from your computer
      </p>
      <span className="mt-3.5 inline-flex h-8 items-center gap-1.5 rounded-md bg-ink px-3.5 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-800">
        <FolderOpen size={14} />
        Browse files
      </span>
      <p className="mt-3 text-[10.5px] text-slate-400">
        PDF, JPG, JPEG, PNG · up to {MAX_UPLOAD_SIZE_MB} MB per file
      </p>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
        className="hidden"
        disabled={disabled}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          if (files.length > 0) onFiles(files);
        }}
      />
    </div>
  );
}
