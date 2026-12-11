'use client';

import { useSyncExternalStore } from 'react';

// A landscape phone is still a touch-first device even when it is wider than 700px.
const COMPACT_QUERY = '(max-width: 700px), (hover: none) and (pointer: coarse)';
export const MAP_MAX_ZOOM = 22;
export const MOBILE_NEIGHBORHOOD_ZOOM = 14;
export const isCompactMap = () => typeof window !== 'undefined' && window.matchMedia(COMPACT_QUERY).matches;

function subscribe(listener: () => void) {
  const media = window.matchMedia(COMPACT_QUERY);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}

export const useCompactMap = () => useSyncExternalStore(subscribe, isCompactMap, () => false);
