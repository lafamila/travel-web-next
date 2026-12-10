'use client';

import type { DragEvent, SyntheticEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Image as ImageIcon, Plus, X } from 'lucide-react';
import styles from './PlacePhotoStrip.module.css';

export const PLACE_PHOTO_PLACEHOLDER = '/place-placeholder.svg';
const EMPTY_FILES: File[] = [];
const EMPTY_PREVIEW_URLS: string[] = [];
export const MAX_VISIBLE_GALLERY_DOTS = 12;

export function visibleGalleryDotIndexes(total: number, current: number) {
  if (total <= MAX_VISIBLE_GALLERY_DOTS) return Array.from({ length: total }, (_, index) => index);
  const halfWindow = Math.floor(MAX_VISIBLE_GALLERY_DOTS / 2);
  const start = Math.min(
    Math.max(current - halfWindow, 0),
    total - MAX_VISIBLE_GALLERY_DOTS,
  );
  return Array.from({ length: MAX_VISIBLE_GALLERY_DOTS }, (_, index) => start + index);
}

interface PlacePhotoStripProps {
  existingUrls: string[];
  files?: File[];
  placeName: string;
  editable?: boolean;
  canAdd?: boolean;
  disabled?: boolean;
  onFilesAdd?: (files: File[]) => void;
  onExistingRemove?: (index: number) => void;
  onFileRemove?: (index: number) => void;
  onOpen: (images: string[], index: number) => void;
}

function useFilePreviewUrls(files: File[]) {
  const [urls, setUrls] = useState<string[]>(EMPTY_PREVIEW_URLS);
  const hadPreviews = useRef(false);

  useEffect(() => {
    if (!files.length) {
      if (hadPreviews.current) {
        hadPreviews.current = false;
        setUrls(EMPTY_PREVIEW_URLS);
      }
      return;
    }
    const nextUrls = files.map((file) => URL.createObjectURL(file));
    hadPreviews.current = true;
    // The URLs mirror the committed file draft and are revoked when that draft changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrls(nextUrls);
    return () => nextUrls.forEach((url) => URL.revokeObjectURL(url));
  }, [files]);

  return urls;
}

function replaceBrokenImage(event: SyntheticEvent<HTMLImageElement>) {
  const image = event.currentTarget;
  if (image.src.endsWith(PLACE_PHOTO_PLACEHOLDER)) return;
  image.src = PLACE_PHOTO_PLACEHOLDER;
}

export function PlacePhotoStrip({
  existingUrls,
  files = EMPTY_FILES,
  placeName,
  editable = false,
  canAdd = editable,
  disabled = false,
  onFilesAdd,
  onExistingRemove,
  onFileRemove,
  onOpen,
}: PlacePhotoStripProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const dragDepth = useRef(0);
  const previewUrls = useFilePreviewUrls(files);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const images = [...existingUrls, ...previewUrls];
  const accessibleName = placeName.trim() || '장소';

  useEffect(() => {
    if (currentIndex >= images.length) {
      // Keep the carousel on a valid media slide when a draft image is removed.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCurrentIndex(Math.max(images.length - 1, 0));
    }
  }, [currentIndex, images.length]);

  const appendImages = (selectedFiles: File[]) => {
    if (!canAdd || disabled || !onFilesAdd) return;
    const imageFiles = selectedFiles.filter((file) => file.type.startsWith('image/'));
    if (imageFiles.length) onFilesAdd(imageFiles);
  };

  const openFilePicker = () => {
    const input = inputRef.current;
    if (!input) return;
    if (typeof input.showPicker === 'function') input.showPicker();
    else input.click();
  };

  const scrollToIndex = (index: number) => {
    const viewport = viewportRef.current;
    const slide = viewport?.querySelector<HTMLElement>(`[data-photo-index="${index}"]`);
    if (!viewport || !slide) return;
    viewport.scrollTo({
      left: slide.offsetLeft - (viewport.clientWidth - slide.clientWidth) / 2,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
    setCurrentIndex(index);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepth.current = 0;
    setIsDragging(false);
    appendImages(Array.from(event.dataTransfer.files));
  };

  const handleScroll = () => {
    const viewport = viewportRef.current;
    if (!viewport || !images.length) return;
    const center = viewport.scrollLeft + viewport.clientWidth / 2;
    let closest = 0;
    let distance = Number.POSITIVE_INFINITY;
    viewport.querySelectorAll<HTMLElement>('[data-photo-index]').forEach((slide) => {
      const nextDistance = Math.abs(slide.offsetLeft + slide.clientWidth / 2 - center);
      if (nextDistance < distance) {
        distance = nextDistance;
        closest = Number(slide.dataset.photoIndex);
      }
    });
    setCurrentIndex(closest);
  };

  return (
    <section
      className={`${styles.gallery}${isDragging ? ` ${styles.dragging}` : ''}`}
      aria-label={`${accessibleName} 사진`}
      aria-roledescription="carousel"
      onDragEnter={canAdd ? (event) => {
        event.preventDefault();
        dragDepth.current += 1;
        setIsDragging(true);
      } : undefined}
      onDragOver={canAdd ? (event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      } : undefined}
      onDragLeave={canAdd ? () => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setIsDragging(false);
      } : undefined}
      onDrop={canAdd ? handleDrop : undefined}
    >
      <div ref={viewportRef} className={styles.viewport} onScroll={handleScroll}>
        {images.length ? images.map((url, index) => {
          const isExisting = index < existingUrls.length;
          const localIndex = index - existingUrls.length;
          return (
            <article
              className={styles.slide}
              data-photo-index={index}
              key={`${isExisting ? 'saved' : 'new'}-${url}-${index}`}
              aria-label={`${images.length}장 중 ${index + 1}번째 사진`}
            >
              <button
                type="button"
                className={styles.previewButton}
                onClick={() => onOpen(images, index)}
                aria-label={`${accessibleName} 사진 ${index + 1} 크게 보기`}
              >
                {/* Dynamic external and blob URLs cannot use the static Next.js image loader. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt="" draggable={false} referrerPolicy="no-referrer" onError={replaceBrokenImage} />
              </button>
              {editable ? (
                <button
                  type="button"
                  className={styles.removeButton}
                  onClick={() => isExisting ? onExistingRemove?.(index) : onFileRemove?.(localIndex)}
                  aria-label={`${accessibleName} 사진 ${index + 1} 삭제`}
                  title="사진 삭제"
                  disabled={disabled}
                >
                  <X size={17} strokeWidth={2.3} />
                </button>
              ) : null}
            </article>
          );
        }) : (
          <div className={`${styles.slide} ${styles.placeholder}`} data-photo-index="0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={PLACE_PHOTO_PLACEHOLDER} alt="" onError={replaceBrokenImage} />
            <span><ImageIcon size={20} aria-hidden="true" />사진 없음</span>
          </div>
        )}

      </div>

      {images.length > 1 && currentIndex > 0 ? (
          <button
            type="button"
            className={`${styles.arrow} ${styles.previous}`}
            onClick={() => scrollToIndex(currentIndex - 1)}
            aria-label="이전 사진"
          >
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
      ) : null}
      {canAdd && currentIndex >= images.length - 1 ? (
        <button
          type="button"
          className={`${styles.arrow} ${styles.next} ${styles.addButton}`}
          onClick={openFilePicker}
          aria-label="장소 사진 추가"
          title="장소 사진 추가"
          disabled={disabled}
        >
          <Plus size={24} aria-hidden="true" />
        </button>
      ) : images.length > 1 && currentIndex < images.length - 1 ? (
          <button
            type="button"
            className={`${styles.arrow} ${styles.next}`}
            onClick={() => scrollToIndex(currentIndex + 1)}
            aria-label="다음 사진"
          >
            <ChevronRight size={22} aria-hidden="true" />
          </button>
      ) : null}
      {images.length > 1 ? (
        <nav className={styles.dots} aria-label="사진 선택">
          {visibleGalleryDotIndexes(images.length, currentIndex).map((dotIndex) => (
            <button
              type="button"
              key={dotIndex}
              className={currentIndex === dotIndex ? styles.activeDot : undefined}
              onClick={() => scrollToIndex(dotIndex)}
              aria-label={`${dotIndex + 1}번째 사진`}
              aria-current={currentIndex === dotIndex ? 'true' : undefined}
            />
          ))}
          {images.length > MAX_VISIBLE_GALLERY_DOTS ? (
            <output aria-live="polite">{currentIndex + 1} / {images.length}</output>
          ) : null}
        </nav>
      ) : null}

      {isDragging ? (
        <div className={styles.dropOverlay} aria-hidden="true">
          <ImageIcon size={25} />
          <span>놓아서 사진 추가</span>
        </div>
      ) : null}

      {canAdd ? (
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/*"
          className={styles.fileInput}
          onChange={(event) => {
            appendImages(Array.from(event.target.files ?? []));
            event.target.value = '';
          }}
          tabIndex={-1}
          aria-hidden="true"
        />
      ) : null}
    </section>
  );
}
