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
        'flex cursor-pointer flex-col items-center justify-center rounded-[5px] border border-dashed px-6 py-10 text-center transition-colors sm:py-12',
        dragging
          ? 'border-zinc-900 bg-surface'
          : 'border-zinc-300 bg-surface/50 hover:border-zinc-400 hover:bg-surface',
        disabled && 'cursor-not-allowed opacity-55',
      )}
    >
      <span
        className={cn(
          'flex h-10 w-10 items-center justify-center rounded-[4px] border bg-white transition-colors',
          dragging
            ? 'border-zinc-900 text-zinc-950'
            : 'border-zinc-200 text-zinc-500',
        )}
      >
        <UploadCloud size={19} strokeWidth={1.7} />
      </span>
      <p className="mt-3.5 text-[13.5px] font-semibold tracking-[-0.01em] text-zinc-900">
        {dragging ? 'Drop files to add them to the queue' : 'Drag and drop files here'}
      </p>
      <p className="mt-1 text-[12px] text-zinc-500">
        or select files from your computer
      </p>
      <span className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-zinc-900 bg-zinc-900 px-3.5 text-[12px] font-medium text-white transition-colors hover:bg-zinc-800">
        <FolderOpen size={13.5} />
        Browse files
      </span>
      <p className="mt-3 font-mono text-[10.5px] text-zinc-400">
        PDF · JPG · JPEG · PNG · max {MAX_UPLOAD_SIZE_MB} MB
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
