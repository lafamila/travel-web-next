'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, discoverTravelPlaces, getRegionRecommendations } from '@/lib/api';
import { containsAdminPoint, getRegionSearchPoints, resolveAdminSelection, selectionAdminLevel, viewportContains } from '@/lib/mapAdminSelection';
import type { MapBounds } from './TravelMapBoard';
import { mapPlaceCategory } from '@/lib/mapPlaceMarker';
import type { DiscoveryProvider, TravelDiscoveredPlace, TravelPlaceCategory } from '@/lib/types';

type Region = NonNullable<Awaited<ReturnType<typeof resolveAdminSelection>>>;
type RegionClick = { latitude: number; longitude: number; zoom: number; bounds: MapBounds; followViewport?: boolean };
const NO_PLACES: TravelDiscoveredPlace[] = [];
const NOL_PAGE_SIZE = 20;
const REGION_PAGE_SIZE = 8;

function viewportWidth(bounds: MapBounds) {
  const span = bounds.neLng - bounds.swLng;
  return span >= 0 ? Math.min(span, 360) : ((span % 360) + 360) % 360;
}

function viewportRadiusKm(bounds: MapBounds, latitude: number) {
  const width = viewportWidth(bounds) * 111.32 * Math.cos(latitude * Math.PI / 180);
  const height = (bounds.neLat - bounds.swLat) * 111.32;
  return Math.hypot(width, height) / 2;
}

function waitUntil(time: number, signal: AbortSignal) {
  if (signal.aborted || time <= Date.now()) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const finish = () => {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = window.setTimeout(finish, time - Date.now());
    signal.addEventListener('abort', finish, { once: true });
  });
}

function discoveryError(error: unknown, fallback: string) {
  return error instanceof ApiError && error.status === 429
    ? '검색 요청이 많습니다. 잠시 후 다시 시도하세요.'
    : fallback;
}

export function usePlaceDiscovery() {
  const [provider, setProvider] = useState<DiscoveryProvider>('nol');
  const [results, setResults] = useState<TravelDiscoveredPlace[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nextPage, setNextPage] = useState<{ query: string; offset: number } | null>(null);
  const [region, setRegion] = useState<Region | null>(null);
  const [regionPage, setRegionPage] = useState(1);
  const [regionCategory, setRegionCategory] = useState<TravelPlaceCategory | 'all'>('all');
  const [regionSelectedPlaceId, setRegionSelectedPlaceId] = useState<string | null>(null);
  const [click, setClick] = useState<RegionClick | null>(null);
  const request = useRef<AbortController | null>(null);
  const viewportRequest = useRef<AbortController | null>(null);
  const lastCompletedClick = useRef<RegionClick | null>(null);
  const nextRegionRequestAt = useRef(0);
  const regionStart = (regionPage - 1) * REGION_PAGE_SIZE;
  const regionMapPlaces = useMemo(() => {
    if (!region || !results) return NO_PLACES;
    if (regionCategory === 'all') return results;
    return results.filter((place) => mapPlaceCategory(place.primaryType) === regionCategory);
  }, [region, results, regionCategory]);
  const regionPlaces = regionMapPlaces.slice(regionStart, regionStart + REGION_PAGE_SIZE);

  useEffect(() => () => request.current?.abort(), []);

  function reset() {
    request.current?.abort();
    request.current = null;
    viewportRequest.current = null;
    lastCompletedClick.current = null;
    setBusy(false);
    setError(null);
    setResults(null);
    setNextPage(null);
    setRegion(null);
    setRegionPage(1);
    setRegionSelectedPlaceId(null);
    setClick(null);
  }

  function begin() {
    reset();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    return controller.signal;
  }

  async function search(query: string) {
    const text = query.trim();
    if (text.length < 2) return;
    const signal = begin();
    try {
      const places = await discoverTravelPlaces(text, { provider, signal });
      if (!signal.aborted) {
        setResults(places);
        if (provider === 'nol' && places.length === NOL_PAGE_SIZE) setNextPage({ query: text, offset: NOL_PAGE_SIZE });
      }
    } catch (reason) {
      if (!signal.aborted) setError(discoveryError(reason, '장소 검색에 실패했습니다. 잠시 후 다시 시도하세요.'));
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  async function loadMore() {
    const signal = request.current?.signal;
    if (!nextPage || !signal || signal.aborted || busy) return;
    setBusy(true);
    setError(null);
    try {
      const places = await discoverTravelPlaces(nextPage.query, { provider: 'nol', offset: nextPage.offset, signal });
      if (signal.aborted) return;
      setResults((current) => {
        const list = current ?? [];
        const ids = new Set(list.map((place) => place.id));
        return [...list, ...places.filter((place) => !ids.has(place.id))];
      });
      setNextPage(places.length === NOL_PAGE_SIZE ? { ...nextPage, offset: nextPage.offset + NOL_PAGE_SIZE } : null);
    } catch (reason) {
      if (!signal.aborted) setError(discoveryError(reason, '다음 장소를 불러오지 못했습니다.'));
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  async function selectRegion(location: RegionClick) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    viewportRequest.current = location.followViewport ? controller : null;
    const { signal } = controller;
    setBusy(true);
    setError(null);
    setNextPage(null);
    if (!location.followViewport) {
      setRegion(null);
      setResults(null);
    }
    setClick(location);
    try {
      const level = selectionAdminLevel(location.zoom);
      const reuseBoundary = location.followViewport && region?.adminLevel === level
        && containsAdminPoint(region.geometry, location.longitude, location.latitude);
      const area = reuseBoundary ? region : await resolveAdminSelection(location.latitude, location.longitude, location.zoom, signal);
      if (signal.aborted) return;
      if (!area) {
        setRegion(null);
        setResults(null);
        setError('이 위치의 행정구역을 찾을 수 없습니다. 지도를 확대하거나 다른 지점을 선택하세요.');
        return;
      }
      if (!reuseBoundary) {
        // Region actions (including the personal memo) don't depend on a recommendation provider.
        setRegion(area);
        setResults(null);
        setRegionPage(1);
        setRegionSelectedPlaceId(null);
      }
      const points = getRegionSearchPoints(area, location, location.bounds, !!location.followViewport);
      const viewRadius = area.radiusKm > 50 || location.followViewport
        ? viewportRadiusKm(location.bounds, location.latitude) : area.radiusKm;
      const radius = Math.max(0.25, Math.min(50, Math.ceil(Math.min(area.radiusKm, viewRadius) * 10) / 10));
      const areaName = area.name.trim().slice(0, 80);
      const fetchCandidates = () => getRegionRecommendations(points, radius, signal, !location.followViewport && areaName.length >= 2 ? areaName : undefined);
      if (location.followViewport && nextRegionRequestAt.current > Date.now()) {
        await waitUntil(nextRegionRequestAt.current, signal);
        if (signal.aborted) return;
      }
      let candidates: TravelDiscoveredPlace[];
      try {
        candidates = await fetchCandidates();
      } catch (reason) {
        if (!location.followViewport || !(reason instanceof ApiError) || reason.status !== 429) throw reason;
        // The API's 429 includes Retry-After: 60. A later pan cancels this retry.
        nextRegionRequestAt.current = Date.now() + 60_000;
        await waitUntil(nextRegionRequestAt.current, signal);
        if (signal.aborted) return;
        candidates = await fetchCandidates();
      }
      if (!signal.aborted) {
        lastCompletedClick.current = location;
        setRegion(area);
        setRegionPage(1);
        setRegionSelectedPlaceId(null);
        setResults(candidates.filter((place) =>
          (!location.followViewport || viewportContains(location.bounds, [place.longitude, place.latitude]))
          && containsAdminPoint(area.geometry, place.longitude, place.latitude)));
      }
    } catch (reason) {
      if (!signal.aborted) {
        if (reason instanceof ApiError && reason.status === 429) nextRegionRequestAt.current = Date.now() + 60_000;
        setError(discoveryError(reason, '지역 추천을 불러오지 못했습니다. 다시 시도하세요.'));
      }
    } finally {
      if (viewportRequest.current === controller) viewportRequest.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  const cancelViewportRefresh = useCallback(() => {
    if (!viewportRequest.current) return;
    viewportRequest.current.abort();
    viewportRequest.current = null;
    setBusy(false);
    setClick(lastCompletedClick.current);
  }, []);

  function changeProvider(next: DiscoveryProvider) {
    reset();
    setProvider(next);
  }

  function showRegionPlace(place: TravelDiscoveredPlace) {
    const index = regionMapPlaces.findIndex((candidate) => candidate.id === place.id);
    if (index < 0) return;
    setRegionSelectedPlaceId(place.id);
    setRegionPage(Math.floor(index / REGION_PAGE_SIZE) + 1);
  }

  function changeRegionCategory(category: typeof regionCategory) {
    setRegionCategory(category);
    setRegionPage(1);
    setRegionSelectedPlaceId(null);
  }

  return {
    provider, changeProvider, search, selectRegion, cancelViewportRefresh, reset, results, busy, error, region, click, nextPage, loadMore,
    regionPlaces, regionMapPlaces, showRegionPlace, regionSelectedPlaceId,
    regionStart, regionPage, setRegionPage, regionCategory, changeRegionCategory,
    regionPageCount: Math.ceil(regionMapPlaces.length / REGION_PAGE_SIZE),
  };
}
