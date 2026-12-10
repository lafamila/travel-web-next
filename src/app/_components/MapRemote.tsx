'use client';

import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Layers } from 'lucide-react';

type ToolProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title'> & { label: string };

export function MapTool({ label, children, ...props }: ToolProps) {
  return (
    <button type="button" {...props} className="map-tool" aria-label={label} title={label}>
      {children}
    </button>
  );
}

export function MapOptions({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <div ref={root} className="map-options">
      <button ref={trigger} type="button" className="map-tool" aria-label="지도 옵션" title="지도 옵션"
        aria-expanded={open} onClick={() => setOpen(!open)}><Layers size={19} /></button>
      {open && <div className="map-tool-palette" role="group" aria-label="지도 옵션">
        {children}
      </div>}
    </div>
  );
}
