"use client";

import { useEffect } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

interface ImageGalleryModalProps {
  images: string[];
  index: number;
  title: string;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}

export function ImageGalleryModal({
  images,
  index,
  title,
  onIndexChange,
  onClose,
}: ImageGalleryModalProps) {
  const safeIndex = Math.min(Math.max(index, 0), Math.max(images.length - 1, 0));

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      } else if (event.key === "ArrowLeft" && safeIndex > 0) {
        onIndexChange(safeIndex - 1);
      } else if (event.key === "ArrowRight" && safeIndex < images.length - 1) {
        onIndexChange(safeIndex + 1);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [images.length, onClose, onIndexChange, safeIndex]);

  if (!images.length) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[150] grid place-items-center bg-black/85 p-2 backdrop-blur-md sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`${title} 사진 보기`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="relative flex h-[min(92dvh,860px)] w-[min(98vw,1180px)] flex-col overflow-hidden rounded-lg border border-[#344550] bg-[#111a22] shadow-[0_30px_100px_rgba(0,0,0,.72)]">
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-[#2a3944] px-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{title}</p>
            <p className="text-xs text-slate-500">
              {safeIndex + 1} / {images.length}
            </p>
          </div>
          <button
            type="button"
            className="grid h-8 w-8 place-items-center rounded-md border border-[#344550] text-slate-400 transition hover:border-[#526875] hover:text-white"
            onClick={onClose}
            aria-label="사진 보기 닫기"
          >
            <X size={17} />
          </button>
        </div>

        <div className="relative min-h-0 flex-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={images[safeIndex]}
            alt={`${title} ${safeIndex + 1}`}
            className="h-full w-full object-contain"
          />
          <button
            type="button"
            className="absolute left-2 top-1/2 grid h-11 w-9 -translate-y-1/2 place-items-center rounded-md border border-[#526875] bg-[#111a22]/85 text-slate-200 backdrop-blur transition hover:border-[#62d6bd]/60 hover:text-[#62d6bd] disabled:invisible sm:left-4 sm:h-12 sm:w-10"
            disabled={safeIndex === 0}
            onClick={() => onIndexChange(safeIndex - 1)}
            aria-label="이전 사진"
          >
            <ChevronLeft size={22} />
          </button>
          <button
            type="button"
            className="absolute right-2 top-1/2 grid h-11 w-9 -translate-y-1/2 place-items-center rounded-md border border-[#526875] bg-[#111a22]/85 text-slate-200 backdrop-blur transition hover:border-[#62d6bd]/60 hover:text-[#62d6bd] disabled:invisible sm:right-4 sm:h-12 sm:w-10"
            disabled={safeIndex === images.length - 1}
            onClick={() => onIndexChange(safeIndex + 1)}
            aria-label="다음 사진"
          >
            <ChevronRight size={22} />
          </button>
        </div>
      </div>
    </div>
  );
}
