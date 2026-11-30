'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, discoverTravelPlaces, getRegionRecommendations } from '@/lib/api';
import { containsAdminPoint, resolveAdminSelection } from '@/lib/mapAdminSelection';
import { mapPlaceCategory } from '@/lib/mapPlaceMarker';
import type { DiscoveryProvider, TravelDiscoveredPlace, TravelPlaceCategory } from '@/lib/types';

type Region = NonNullable<Awaited<ReturnType<typeof resolveAdminSelection>>>;
type RegionClick = { latitude: number; longitude: number; zoom: number };
const NO_PLACES: TravelDiscoveredPlace[] = [];
const NOL_PAGE_SIZE = 20;
const REGION_PAGE_SIZE = 8;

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
    const signal = begin();
    setClick(location);
    try {
      const area = await resolveAdminSelection(location.latitude, location.longitude, location.zoom, signal);
      if (signal.aborted) return;
      if (!area) {
        setError('이 위치의 행정구역을 찾을 수 없습니다. 지도를 확대하거나 다른 지점을 선택하세요.');
        return;
      }
      setRegion(area);
      const wideArea = area.radiusKm > 50;
      const anchor = wideArea ? location : area.searchAnchor;
      const radius = Math.min(50, Math.max(1, Math.ceil(area.radiusKm)));
      const areaName = area.name.trim().slice(0, 80);
      const candidates = await getRegionRecommendations(anchor.latitude, anchor.longitude, radius, signal, wideArea && areaName.length >= 2 ? areaName : undefined);
      if (!signal.aborted) {
        setResults(candidates.filter((place) => containsAdminPoint(area.geometry, place.longitude, place.latitude)));
      }
    } catch (reason) {
      if (!signal.aborted) setError(discoveryError(reason, '지역 추천을 불러오지 못했습니다. 다시 시도하세요.'));
    } finally {
      if (!signal.aborted) setBusy(false);
    }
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
    provider, changeProvider, search, selectRegion, reset, results, busy, error, region, click, nextPage, loadMore,
    regionPlaces, regionMapPlaces, showRegionPlace, regionSelectedPlaceId,
    regionStart, regionPage, setRegionPage, regionCategory, changeRegionCategory,
    regionPageCount: Math.ceil(regionMapPlaces.length / REGION_PAGE_SIZE),
  };
}
