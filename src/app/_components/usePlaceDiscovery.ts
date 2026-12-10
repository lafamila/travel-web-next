'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  discoverTravelPlaces,
  getRegionRecommendationSnapshot,
  refreshRegionRecommendations,
} from '@/lib/api';
import {
  buildRegionRecommendationQuery,
  containsAdminPoint,
  resolveAdminSelection,
  selectionAdminLevel,
  viewportContains,
  type RegionSelectionMode,
} from '@/lib/mapAdminSelection';
import type { MapBounds } from './TravelMapBoard';
import { mapPlaceCategory } from '@/lib/mapPlaceMarker';
import type { DiscoveryProvider, TravelDiscoveredPlace, TravelPlaceCategory } from '@/lib/types';

type Region = NonNullable<Awaited<ReturnType<typeof resolveAdminSelection>>>;
type RegionClick = { latitude: number; longitude: number; zoom: number; bounds: MapBounds; followViewport?: boolean };
const NO_PLACES: TravelDiscoveredPlace[] = [];
const NOL_PAGE_SIZE = 20;
const REGION_PAGE_SIZE = 8;
const REGION_SNAPSHOT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1_000;
const STALE_SNAPSHOT_RETRY_MS = 60 * 1_000;
const FAILED_SNAPSHOT_RETRY_MS = 5 * 60 * 1_000;
type RegionQuery = ReturnType<typeof buildRegionRecommendationQuery>;
type RegionRequestTarget = {
  area: Region;
  regionKey: string;
  location: RegionClick;
  query: RegionQuery;
};
type ActiveRegionSnapshot = RegionRequestTarget & {
  places: TravelDiscoveredPlace[];
  fetchedAt: string;
  stale: boolean;
  readAt: number;
};

function regionSelectionKey(area: Region) {
  return [area.source, area.countryCode, area.adminLevel, area.code, area.name].join(':');
}

function canReuseRegionSnapshot(snapshot: ActiveRegionSnapshot, now = Date.now()) {
  if (snapshot.stale) return now - snapshot.readAt < STALE_SNAPSHOT_RETRY_MS;
  const fetchedAt = Date.parse(snapshot.fetchedAt);
  return Number.isFinite(fetchedAt) && now - fetchedAt < REGION_SNAPSHOT_MAX_AGE_MS;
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
  const [regionFetchedAt, setRegionFetchedAt] = useState<string | null>(null);
  const [regionSnapshotStale, setRegionSnapshotStale] = useState(false);
  const [regionRefreshing, setRegionRefreshing] = useState(false);
  const [regionRefreshFailed, setRegionRefreshFailed] = useState(false);
  const [click, setClick] = useState<RegionClick | null>(null);
  const request = useRef<AbortController | null>(null);
  const viewportRequest = useRef<AbortController | null>(null);
  const selectedRegionTarget = useRef<RegionRequestTarget | null>(null);
  const activeRegionSnapshot = useRef<ActiveRegionSnapshot | null>(null);
  const requestKind = useRef<'search' | 'region-selection' | 'region' | 'manual-refresh' | null>(null);
  const regionMode = useRef<RegionSelectionMode>('saved');
  const snapshotRetry = useRef<{ key: string; after: number } | null>(null);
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
    selectedRegionTarget.current = null;
    activeRegionSnapshot.current = null;
    requestKind.current = null;
    snapshotRetry.current = null;
    setBusy(false);
    setRegionRefreshing(false);
    setRegionRefreshFailed(false);
    setError(null);
    setResults(null);
    setNextPage(null);
    setRegion(null);
    setRegionPage(1);
    setRegionSelectedPlaceId(null);
    setRegionFetchedAt(null);
    setRegionSnapshotStale(false);
    setClick(null);
  }

  function begin() {
    reset();
    regionMode.current = 'discover';
    const controller = new AbortController();
    request.current = controller;
    requestKind.current = 'search';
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

  async function selectRegion(
    location: RegionClick,
    mode: RegionSelectionMode = 'discover',
  ) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    requestKind.current = mode === 'discover' ? 'region' : 'region-selection';
    regionMode.current = mode;
    viewportRequest.current = mode === 'discover' && location.followViewport ? controller : null;
    const { signal } = controller;
    setBusy(true);
    setRegionRefreshing(false);
    setRegionRefreshFailed(false);
    setError(null);
    setNextPage(null);
    setClick(location);
    let snapshotTargetKey: string | null = null;
    try {
      const level = selectionAdminLevel(location.zoom);
      const reuseBoundary = region?.adminLevel === level
        && containsAdminPoint(region.geometry, location.longitude, location.latitude);
      if (!reuseBoundary) {
        selectedRegionTarget.current = null;
        setRegion(null);
        setResults(null);
        setRegionFetchedAt(null);
        setRegionSnapshotStale(false);
        setRegionPage(1);
        setRegionSelectedPlaceId(null);
      }
      const area = reuseBoundary ? region : await resolveAdminSelection(location.latitude, location.longitude, location.zoom, signal);
      if (signal.aborted) return;
      if (!area) {
        selectedRegionTarget.current = null;
        setRegion(null);
        setResults(null);
        setRegionFetchedAt(null);
        setRegionSnapshotStale(false);
        setError('이 위치의 행정구역을 찾을 수 없습니다. 지도를 확대하거나 다른 지점을 선택하세요.');
        return;
      }
      setRegion(area);
      setRegionPage(1);
      setRegionSelectedPlaceId(null);
      if (mode === 'saved') {
        selectedRegionTarget.current = null;
        setResults(null);
        setRegionFetchedAt(null);
        setRegionSnapshotStale(false);
        return;
      }
      const query = buildRegionRecommendationQuery(area, location, !!location.followViewport);
      const regionKey = regionSelectionKey(area);
      snapshotTargetKey = `${regionKey}\n${query.key}`;
      selectedRegionTarget.current = { area, regionKey, location, query };
      const active = activeRegionSnapshot.current;
      const sameTarget = active?.regionKey === regionKey && active.query.key === query.key;
      if (sameTarget) {
        setResults(filterRegionPlaces(active.places, area, location));
        setRegionFetchedAt(active.fetchedAt);
        setRegionSnapshotStale(active.stale);
      } else {
        setResults(null);
        setRegionFetchedAt(null);
        setRegionSnapshotStale(false);
      }
      if (location.followViewport && sameTarget && canReuseRegionSnapshot(active)) {
        const nextActive = { ...active, area, location, query };
        activeRegionSnapshot.current = nextActive;
        return;
      }
      const fetchSnapshot = () => getRegionRecommendationSnapshot(
        query.points,
        query.radiusKm,
        signal,
        query.areaName,
      );
      const retry = snapshotRetry.current;
      if (location.followViewport && retry?.key === snapshotTargetKey && retry.after > Date.now()) {
        setError('잠시 후 지도를 움직이거나 지역을 다시 선택해 조회하세요. 추천 목록 새로고침은 바로 사용할 수 있습니다.');
        return;
      }
      const snapshot = await fetchSnapshot();
      if (!signal.aborted) {
        const nextActive = { area, regionKey, location, query, ...snapshot, readAt: Date.now() };
        activeRegionSnapshot.current = nextActive;
        setRegionPage(1);
        setRegionSelectedPlaceId(null);
        setResults(filterRegionPlaces(snapshot.places, area, location));
        setRegionFetchedAt(snapshot.fetchedAt);
        setRegionSnapshotStale(snapshot.stale);
        if (snapshotRetry.current?.key === snapshotTargetKey) snapshotRetry.current = null;
      }
    } catch (reason) {
      if (!signal.aborted) {
        if (snapshotTargetKey) {
          snapshotRetry.current = { key: snapshotTargetKey, after: Date.now() + FAILED_SNAPSHOT_RETRY_MS };
        }
        setError(discoveryError(reason, mode === 'saved'
          ? '행정 경계를 불러오지 못했습니다. 지도를 다시 선택하세요.'
          : '지역 추천을 불러오지 못했습니다. 다시 시도하세요.'));
      }
    } finally {
      if (viewportRequest.current === controller) viewportRequest.current = null;
      if (request.current === controller) {
        request.current = null;
        requestKind.current = null;
        setBusy(false);
      }
    }
  }

  async function refreshRegion() {
    if (regionMode.current !== 'discover') return;
    const target = selectedRegionTarget.current;
    if (!target || requestKind.current === 'manual-refresh') return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    requestKind.current = 'manual-refresh';
    viewportRequest.current = null;
    setBusy(true);
    setRegionRefreshing(true);
    setRegionRefreshFailed(false);
    setError(null);
    try {
      const snapshot = await refreshRegionRecommendations(
        target.query.points,
        target.query.radiusKm,
        controller.signal,
        target.query.areaName,
      );
      if (controller.signal.aborted) return;
      const nextActive: ActiveRegionSnapshot = { ...target, ...snapshot, readAt: Date.now() };
      activeRegionSnapshot.current = nextActive;
      setRegion(target.area);
      setClick(target.location);
      setRegionPage(1);
      setRegionSelectedPlaceId(null);
      setResults(filterRegionPlaces(snapshot.places, target.area, target.location));
      setRegionFetchedAt(snapshot.fetchedAt);
      setRegionSnapshotStale(snapshot.stale);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setRegionRefreshFailed(true);
        setError(discoveryError(reason, regionFetchedAt
          ? '추천 목록을 새로고침하지 못했습니다. 기존 목록과 마지막 업데이트 시간을 유지합니다.'
          : '추천 목록을 불러오지 못했습니다. 잠시 후 다시 시도하세요.'));
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        requestKind.current = null;
        setBusy(false);
        setRegionRefreshing(false);
      }
    }
  }

  const cancelViewportRefresh = useCallback(() => {
    if (!viewportRequest.current) return;
    viewportRequest.current.abort();
    viewportRequest.current = null;
    request.current = null;
    requestKind.current = null;
    setBusy(false);
    const active = activeRegionSnapshot.current;
    if (active) {
      selectedRegionTarget.current = {
        area: active.area,
        regionKey: active.regionKey,
        location: active.location,
        query: active.query,
      };
      setRegion(active.area);
      setClick(active.location);
      setResults(filterRegionPlaces(active.places, active.area, active.location));
      setRegionFetchedAt(active.fetchedAt);
      setRegionSnapshotStale(active.stale);
    }
  }, []);

  async function switchRegionMode(mode: RegionSelectionMode) {
    regionMode.current = mode;
    if (!click) {
      if (mode === 'saved') reset();
      return;
    }
    await selectRegion(click, mode);
  }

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
    provider, changeProvider, search, selectRegion, switchRegionMode, cancelViewportRefresh, reset, results, busy, error, region, click, nextPage, loadMore,
    regionPlaces, regionMapPlaces, showRegionPlace, regionSelectedPlaceId,
    clearRegionPlaceSelection: () => setRegionSelectedPlaceId(null),
    regionStart, regionPage, setRegionPage, regionCategory, changeRegionCategory,
    regionFetchedAt, regionSnapshotStale, regionRefreshing, regionRefreshFailed,
    refreshRegion,
    regionPageCount: Math.ceil(regionMapPlaces.length / REGION_PAGE_SIZE),
  };
}

function filterRegionPlaces(places: TravelDiscoveredPlace[], area: Region, location: RegionClick) {
  return places.filter((place) =>
    (!location.followViewport || viewportContains(location.bounds, [place.longitude, place.latitude]))
    && containsAdminPoint(area.geometry, place.longitude, place.latitude));
}
