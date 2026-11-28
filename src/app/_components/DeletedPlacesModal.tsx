'use client';

import { useEffect, useState } from 'react';
import { LoaderCircle, RotateCcw, Trash2, X } from 'lucide-react';
import { getDeletedTravelPlaces, restoreTravelPlace } from '@/lib/api';
import type { TravelPlaceInterface } from '@/lib/types';

interface DeletedPlacesModalProps {
  onClose: () => void;
  onRestored: (place: TravelPlaceInterface) => void | Promise<void>;
}

const deletedDateFormatter = new Intl.DateTimeFormat('ko-KR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Seoul',
});

function formatDeletedAt(value: string | null) {
  if (!value) return '삭제 시각 없음';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : deletedDateFormatter.format(date);
}

export function DeletedPlacesModal({
  onClose,
  onRestored,
}: DeletedPlacesModalProps) {
  const [places, setPlaces] = useState<TravelPlaceInterface[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDeletedPlaces = async () => {
    setIsLoading(true);
    setError(null);
    try {
      setPlaces(await getDeletedTravelPlaces());
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : '삭제된 장소를 불러오지 못했습니다.',
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    getDeletedTravelPlaces()
      .then((deletedPlaces) => {
        if (!cancelled) setPlaces(deletedPlaces);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : '삭제된 장소를 불러오지 못했습니다.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !restoringId) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, restoringId]);

  const handleRestore = async (placeId: string) => {
    setRestoringId(placeId);
    setError(null);
    try {
      const restoredPlace = await restoreTravelPlace(placeId);
      setPlaces((current) => current.filter((place) => place.id !== placeId));
      await onRestored(restoredPlace);
    } catch (restoreError) {
      setError(
        restoreError instanceof Error
          ? restoreError.message
          : '장소를 복원하지 못했습니다.',
      );
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[140] grid place-items-center bg-black/65 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="deleted-places-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !restoringId) onClose();
      }}
    >
      <section className="flex max-h-[min(82dvh,680px)] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-[#2a3944] bg-[#111a22] shadow-[0_28px_90px_rgba(0,0,0,.55)]">
        <header className="flex h-14 items-center justify-between gap-3 border-b border-[#2a3944] px-4">
          <div className="min-w-0">
            <h2 id="deleted-places-title" className="flex items-center gap-2 text-base font-semibold text-white">
              <Trash2 size={17} aria-hidden="true" /> 삭제된 장소
            </h2>
          </div>
          <button
            type="button"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-[#344550] text-slate-400 transition hover:border-[#526875] hover:text-white disabled:opacity-40"
            onClick={onClose}
            disabled={Boolean(restoringId)}
            aria-label="삭제된 장소 닫기"
          >
            <X size={17} />
          </button>
        </header>

        <div className="min-h-[180px] overflow-y-auto p-3 sm:p-4">
          {error ? (
            <div className="mb-3 rounded-md border border-rose-400/25 bg-rose-400/10 px-3 py-2.5 text-sm text-rose-100">
              <p>{error}</p>
              {!restoringId ? (
                <button type="button" className="mt-2 text-xs font-semibold text-rose-100 underline underline-offset-4" onClick={() => void loadDeletedPlaces()}>
                  다시 불러오기
                </button>
              ) : null}
            </div>
          ) : null}

          {isLoading ? (
            <div className="grid min-h-[150px] place-items-center text-sm text-slate-400">
              <span className="inline-flex items-center gap-2"><LoaderCircle size={16} className="animate-spin" /> 불러오는 중...</span>
            </div>
          ) : places.length ? (
            <ul className="space-y-2">
              {places.map((place) => (
                <li key={place.id} className="flex items-center gap-3 rounded-md border border-[#2a3944] bg-[#17232d] px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-white">{place.name}</p>
                    <time dateTime={place.deletedAt ?? undefined} className="mt-1 block text-xs text-slate-500">
                      {formatDeletedAt(place.deletedAt)}
                    </time>
                  </div>
                  <button
                    type="button"
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-[#62d6bd]/25 bg-[#62d6bd]/10 px-2.5 text-xs font-semibold text-[#b8f3e6] transition hover:border-[#62d6bd]/45 hover:bg-[#62d6bd]/15 disabled:opacity-45"
                    onClick={() => void handleRestore(place.id)}
                    disabled={Boolean(restoringId)}
                  >
                    {restoringId === place.id ? <LoaderCircle size={14} className="animate-spin" /> : <RotateCcw size={14} />}
                    복원
                  </button>
                </li>
              ))}
            </ul>
          ) : !error ? (
            <div className="grid min-h-[150px] place-items-center rounded-md border border-dashed border-[#344550] text-center text-sm text-slate-500">
              삭제된 장소가 없습니다.
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
