import { useEffect, useRef, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { Button } from './Button';

/**
 * Single "Download" button that opens an Excel / PDF format picker on click.
 */
export function DownloadFormatButton({
  onSelectExcel,
  onSelectPdf,
  disabled = false,
  loading = false,
  label = 'Download',
  variant = 'outline',
  size = 'md',
  align = 'right',
}) {
  const [open, setOpen] = useState(false);
  const [busyFormat, setBusyFormat] = useState(null);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;

    const handleOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };

    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  const handleChoose = async (format, handler) => {
    setOpen(false);
    if (!handler) return;
    setBusyFormat(format);
    try {
      await handler();
    } finally {
      setBusyFormat(null);
    }
  };

  const isBusy = loading || busyFormat !== null;

  return (
    <div ref={containerRef} className="relative inline-block">
      <Button
        type="button"
        variant={variant}
        size={size}
        disabled={disabled || isBusy}
        loading={isBusy}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        {!isBusy && <Download className="h-4 w-4" />}
        {label}
      </Button>

      {open && (
        <div
          role="menu"
          className={`absolute ${align === 'left' ? 'left-0' : 'right-0'} top-full z-40 mt-2 w-48 overflow-hidden rounded-xl border border-[#d7defa] bg-white p-1.5 shadow-lg shadow-[#11156B]/10`}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => handleChoose('excel', onSelectExcel)}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold text-[#171A35] transition-colors hover:bg-[#F5F7FF] hover:text-[#11156B] cursor-pointer"
          >
            <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>Download Excel</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => handleChoose('pdf', onSelectPdf)}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold text-[#171A35] transition-colors hover:bg-[#F5F7FF] hover:text-[#11156B] cursor-pointer"
          >
            <FileText className="h-4 w-4 shrink-0 text-rose-600" />
            <span>Download PDF</span>
          </button>
        </div>
      )}
    </div>
  );
}
