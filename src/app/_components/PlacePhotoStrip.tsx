'use client';

import type { ClipboardEventHandler, DragEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import styles from './PlacePhotoStrip.module.css';

interface PlacePhotoStripProps {
  existingUrls: string[];
  files: File[];
  placeName: string;
  onFilesAdd: (files: File[]) => void;
  onExistingRemove: (index: number) => void;
  onFileRemove: (index: number) => void;
  onOpen: (images: string[], index: number) => void;
  onPaste?: ClipboardEventHandler<HTMLDivElement>;
}

export function PlacePhotoStrip({
  existingUrls,
  files,
  placeName,
  onFilesAdd,
  onExistingRemove,
  onFileRemove,
  onOpen,
  onPaste,
}: PlacePhotoStripProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);

  useEffect(() => {
    const urls = files.map((file) => URL.createObjectURL(file));
    // Object URLs must follow the committed file list so every prior URL is revoked.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPreviewUrls(urls);

    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [files]);

  const images = [...existingUrls, ...previewUrls];
  const accessibleName = placeName.trim() || '장소';

  const appendImages = (selectedFiles: File[]) => {
    const imageFiles = selectedFiles.filter((file) => file.type.startsWith('image/'));
    if (imageFiles.length) {
      onFilesAdd(imageFiles);
    }
  };

  const handleDrop = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setIsDragging(false);
    appendImages(Array.from(event.dataTransfer.files));
  };

  return (
    <div
      className={styles.strip}
      aria-label="장소 사진"
      onPaste={onPaste}
    >
      {images.map((url, index) => {
        const isExisting = index < existingUrls.length;
        const localIndex = index - existingUrls.length;

        return (
          <div className={styles.tile} key={`${isExisting ? 'saved' : 'new'}-${url}-${index}`}>
            <button
              type="button"
              className={styles.previewButton}
              onClick={() => onOpen(images, index)}
              aria-label={`${accessibleName} 사진 ${index + 1} 크게 보기`}
            >
              {/* Dynamic external and blob URLs cannot use the static Next.js image loader. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" draggable={false} referrerPolicy="no-referrer" />
            </button>
            <span className={styles.number} aria-hidden="true">{index + 1}</span>
            <button
              type="button"
              className={styles.removeButton}
              onClick={() => isExisting ? onExistingRemove(index) : onFileRemove(localIndex)}
              aria-label={`${accessibleName} 사진 ${index + 1} 삭제`}
              title="사진 삭제"
            >
              <X size={14} strokeWidth={2.4} />
            </button>
          </div>
        );
      })}

      <button
        type="button"
        className={`${styles.addTile}${isDragging ? ` ${styles.dragging}` : ''}`}
        onClick={() => inputRef.current?.click()}
        onDragEnter={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          setIsDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setIsDragging(false);
          }
        }}
        onDrop={handleDrop}
        aria-label="장소 사진 추가"
        title="장소 사진 추가"
      >
        <Plus size={22} aria-hidden="true" />
      </button>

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
    </div>
  );
}
