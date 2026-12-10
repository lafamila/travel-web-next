'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ImagePlus, X } from 'lucide-react';
import {
  MAX_VISIBLE_GALLERY_DOTS,
  PLACE_PHOTO_PLACEHOLDER,
  visibleGalleryDotIndexes,
} from './PlacePhotoStrip';

interface ImageGalleryModalProps {
  images: string[];
  index: number;
  title: string;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}

interface PastedImageConfirmModalProps {
  files: File[];
  onConfirm: () => void;
  onCancel: () => void;
}

function replaceBrokenImage(event: React.SyntheticEvent<HTMLImageElement>) {
  const image = event.currentTarget;
  if (image.src.endsWith(PLACE_PHOTO_PLACEHOLDER)) return;
  image.src = PLACE_PHOTO_PLACEHOLDER;
}

function usePhotoDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    const previousOverflow = document.body.style.overflow;
    dialog?.showModal();
    document.body.style.overflow = 'hidden';
    return () => { dialog?.close(); document.body.style.overflow = previousOverflow; };
  }, []);
  return ref;
}

function scrollToPhoto(viewport: HTMLDivElement | null, index: number, behavior: ScrollBehavior) {
  const slide = viewport?.children.item(index) as HTMLElement | null;
  if (viewport && slide) viewport.scrollTo({ left: slide.offsetLeft - (viewport.clientWidth - slide.clientWidth) / 2, behavior });
}

export function ImageGalleryModal({
  images,
  index,
  title,
  onIndexChange,
  onClose,
}: ImageGalleryModalProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const dialogRef = usePhotoDialog();
  const safeIndex = Math.min(Math.max(index, 0), Math.max(images.length - 1, 0));
  const initialIndex = useRef(safeIndex);
  useLayoutEffect(() => {
    // Start at the clicked photo. Swipes update the index, never trigger another scroll.
    scrollToPhoto(viewportRef.current, initialIndex.current, 'instant');
  }, []);
  const selectPhoto = (next: number) => {
    if (next < 0 || next >= images.length) return;
    scrollToPhoto(viewportRef.current, next, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth');
  };

  if (!images.length) return null;

  const handleScroll = () => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const center = viewport.scrollLeft + viewport.clientWidth / 2;
    let closest = safeIndex;
    let distance = Number.POSITIVE_INFINITY;
    viewport.querySelectorAll<HTMLElement>('[data-viewer-index]').forEach((slide) => {
      const nextDistance = Math.abs(slide.offsetLeft + slide.clientWidth / 2 - center);
      if (nextDistance < distance) {
        distance = nextDistance;
        closest = Number(slide.dataset.viewerIndex);
      }
    });
    if (closest !== safeIndex) onIndexChange(closest);
  };

  return (
    <dialog ref={dialogRef}
      className="place-photo-viewer-backdrop"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onKeyDown={event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        selectPhoto(safeIndex + (event.key === 'ArrowLeft' ? -1 : 1));
      }}
      aria-modal="true"
      aria-label={`${title} 사진 보기`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="place-photo-viewer">
        <header className="place-photo-viewer__header">
          <div>
            <h2>{title}</h2>
            <p>{safeIndex + 1} / {images.length}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="사진 보기 닫기" title="닫기">
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <div className="place-photo-viewer__stage">
          <div ref={viewportRef} className="place-photo-viewer__viewport" onScroll={handleScroll}>
            {images.map((image, imageIndex) => (
              <figure key={`${image}-${imageIndex}`} data-viewer-index={imageIndex}>
                {/* Dynamic external URLs cannot use the static Next.js image loader. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={image}
                  alt={`${title} 사진 ${imageIndex + 1}`}
                  draggable={false}
                  referrerPolicy="no-referrer"
                  onError={replaceBrokenImage}
                />
              </figure>
            ))}
          </div>

          {images.length > 1 ? (
            <>
              {safeIndex > 0 ? (
                <button type="button" className="place-photo-viewer__arrow is-previous" onClick={() => selectPhoto(safeIndex - 1)} aria-label="이전 사진">
                  <ChevronLeft size={27} aria-hidden="true" />
                </button>
              ) : null}
              {safeIndex < images.length - 1 ? (
                <button type="button" className="place-photo-viewer__arrow is-next" onClick={() => selectPhoto(safeIndex + 1)} aria-label="다음 사진">
                  <ChevronRight size={27} aria-hidden="true" />
                </button>
              ) : null}
              <nav className="place-photo-viewer__dots" aria-label="사진 선택">
                {visibleGalleryDotIndexes(images.length, safeIndex).map((dotIndex) => (
                  <button
                    type="button"
                    key={dotIndex}
                    className={safeIndex === dotIndex ? 'is-active' : undefined}
                    onClick={() => selectPhoto(dotIndex)}
                    aria-label={`${dotIndex + 1}번째 사진`}
                    aria-current={safeIndex === dotIndex ? 'true' : undefined}
                  />
                ))}
                {images.length > MAX_VISIBLE_GALLERY_DOTS ? (
                  <output aria-live="polite">{safeIndex + 1} / {images.length}</output>
                ) : null}
              </nav>
            </>
          ) : null}
        </div>
      </section>
    </dialog>
  );
}

export function PastedImageConfirmModal({ files, onConfirm, onCancel }: PastedImageConfirmModalProps) {
  const dialogRef = usePhotoDialog();
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);

  useEffect(() => {
    const urls = files.map((file) => URL.createObjectURL(file));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPreviewUrls(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [files]);

  if (!files.length) return null;

  return (
    <dialog ref={dialogRef} className="place-paste-preview-backdrop" aria-modal="true" aria-labelledby="place-paste-title"
      onCancel={event => { event.preventDefault(); onCancel(); }}>
      <section className="place-paste-preview">
        <div className="place-paste-preview__image">
          {/* Blob URLs cannot use the static Next.js image loader. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={previewUrls[0] || PLACE_PHOTO_PLACEHOLDER} alt="붙여넣은 첫 번째 사진 미리보기" />
          {files.length > 1 ? <span>+{files.length - 1}</span> : null}
        </div>
        <div className="place-paste-preview__content">
          <ImagePlus size={21} aria-hidden="true" />
          <div>
            <h2 id="place-paste-title">사진을 추가할까요?</h2>
            <p>{files.length}장 · 편집 초안에 추가</p>
          </div>
        </div>
        <div className="place-paste-preview__actions">
          <button type="button" className="is-secondary" onClick={onCancel}>취소</button>
          <button type="button" className="is-primary" onClick={onConfirm}>사진 추가</button>
        </div>
      </section>
    </dialog>
  );
}
