'use client';

import type {
  ChangeEvent,
  ClipboardEvent,
  Dispatch,
  SetStateAction,
} from 'react';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MapBounds } from './TravelMapBoard';
import {
  ArchiveRestore,
  ChevronRight,
  MapPinPlus,
  MousePointer2,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { DeletedPlacesModal } from './DeletedPlacesModal';
import { ImageGalleryModal } from './ImageGalleryModal';
import {
  createTravelPlace,
  createTravelReview,
  deleteTravelCourse,
  deleteTravelPlace,
  exportTravelCourse,
  getTravelCourse,
  getTravelCourses,
  getTravelPlace,
  getTravelPlaces,
  importTravelCourse,
  resolveTravelMapLink,
  updateTravelPlace,
  uploadTravelFiles,
} from '@/lib/api';
import type {
  TravelCourseExportResponseInterface,
  TravelCourseImportPayloadInterface,
  TravelCourseInterface,
  TravelAccountInterface,
  TravelMapLinkResolutionInterface,
  TravelPlaceCategory,
  TravelPlaceExpectation,
  TravelPlaceInterface,
  TravelPlaceRequestInterface,
  TravelReviewRequestInterface,
  TravelVisibility,
} from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/contexts/AuthContext';
import { TRAVEL_PLACE_CATEGORIES } from '@/lib/travelOptions';

const TravelMapBoard = dynamic(
  () => import('./TravelMapBoard').then((module) => module.TravelMapBoard),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full min-h-[70vh] items-center justify-center rounded-[1.25rem] border border-white/10 bg-[#08111f] text-sm text-white/55">
        실제 지도를 불러오는 중...
      </div>
    ),
  },
);

const MAP_LINK_HOSTS = new Set([
  'maps.app.goo.gl',
  'goo.gl',
  'google.com',
  'www.google.com',
  'maps.google.com',
  'www.google.co.kr',
  'maps.google.co.kr',
  'place.map.kakao.com',
  'map.naver.com',
  'naver.me',
  'm.place.naver.com',
  'pcmap.place.naver.com',
]);

const PRIMARY_TYPE_TO_CATEGORY: Record<string, TravelPlaceCategory> = {
  restaurant: 'food', meal_delivery: 'food', meal_takeaway: 'food',
  bakery: 'food', food: 'food',
  cafe: 'coffee', coffee_shop: 'coffee',
  bar: 'bar', night_club: 'bar', pub: 'bar',
  museum: 'culture', art_gallery: 'culture', library: 'culture',
  movie_theater: 'culture', tourist_attraction: 'culture',
  park: 'nature', campground: 'nature', beach: 'nature',
  shopping_mall: 'shopping', store: 'shopping',
  clothing_store: 'shopping', supermarket: 'shopping',
  hotel: 'stay', motel: 'stay', lodging: 'stay',
  hostel: 'stay', resort_hotel: 'stay',
  '음식점': 'food', '한식': 'food', '중식': 'food', '일식': 'food', '양식': 'food',
  '카페': 'coffee', '베이커리': 'coffee',
  '술집': 'bar',
  '복합문화공간': 'culture', '관광명소': 'culture', '미술관': 'culture', '박물관': 'culture',
  '호텔': 'stay', '펜션': 'stay', '게스트하우스': 'stay',
};

function isSupportedMapLink(value: string) {
  try {
    const parsed = new URL(value);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      MAP_LINK_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function normalizePlaceName(value: string) {
  return value.toLocaleLowerCase('ko-KR').replace(/[^\p{L}\p{N}]/gu, '');
}

function mapPrimaryTypeToCategory(primaryType: string | null | undefined): TravelPlaceCategory {
  if (!primaryType) return 'other';
  const normalized = primaryType.toLowerCase().replace(/[\s-]/g, '_');
  return PRIMARY_TYPE_TO_CATEGORY[normalized] ?? 'other';
}

function getPlaceImage(place: TravelPlaceInterface) {
  return place.coverImageUrl || place.photoUrls[0] || null;
}

function uniqueImageUrls(...groups: Array<Array<string | null | undefined>>) {
  return Array.from(
    new Set(groups.flat().filter((value): value is string => Boolean(value))),
  );
}

function getPlaceGalleryImages(place: TravelPlaceInterface) {
  return uniqueImageUrls(
    [place.coverImageUrl],
    place.photoUrls,
    [place.externalCoverImageUrl],
    place.externalPhotoUrls,
  );
}

function getReviewGalleryImages(review: TravelPlaceInterface['reviews'][number]) {
  return uniqueImageUrls(review.photoUrls, review.externalPhotoUrls);
}

function getExternalPlacePhotoUrls(place: TravelPlaceInterface) {
  return place.externalPhotoUrls;
}

function getExternalPlaceCoverImageUrl(place: TravelPlaceInterface) {
  return place.externalCoverImageUrl ?? null;
}

function getPlaceOwner(place: TravelPlaceInterface) {
  return place.owner?.displayName || place.owner?.name || place.ownerName || place.ownerLoginId || '나';
}

function getClipboardImageFiles(event: ClipboardEvent<HTMLElement>) {
  const filesFromItems = Array.from(event.clipboardData.items)
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter((file): file is File => Boolean(file));

  if (filesFromItems.length) {
    return filesFromItems;
  }

  return Array.from(event.clipboardData.files).filter((file) =>
    file.type.startsWith('image/'),
  );
}

const DEFAULT_CENTER = {
  latitude: 37.5665,
  longitude: 126.978,
};

const DEFAULT_PLACE_FORM = {
  name: '',
  category: 'other' as TravelPlaceCategory,
  expectation: 'ordinary' as TravelPlaceExpectation,
  latitude: String(DEFAULT_CENTER.latitude),
  longitude: String(DEFAULT_CENTER.longitude),
  address: '',
  description: '',
  openingHours: '',
  specialNotes: '',
  tags: '',
  visibility: 'public' as TravelVisibility,
};

const DEFAULT_REVIEW_FORM = {
  rating: '5',
  headline: '',
  body: '',
  visitedAt: '',
};

type TopPanelMode = 'export' | 'import' | null;
type EditorMode = 'create' | 'edit' | null;
type ExpectationFilter = 'all' | TravelPlaceExpectation;
type VisitFilter = 'all' | 'unvisited' | 'visited';

interface TravelPlannerProps {
  ownerFilter: TravelAccountInterface | null;
  onClearOwnerFilter: () => void;
}

export function TravelPlanner({ ownerFilter, onClearOwnerFilter }: TravelPlannerProps) {
  const { user } = useAuth();
  const [places, setPlaces] = useState<TravelPlaceInterface[]>([]);
  const [courses, setCourses] = useState<TravelCourseInterface[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [editorMode, setEditorMode] = useState<EditorMode>(null);
  const [topPanelMode, setTopPanelMode] = useState<TopPanelMode>(null);
  const [expectationFilter, setExpectationFilter] = useState<ExpectationFilter>('all');
  const [visitFilter, setVisitFilter] = useState<VisitFilter>('all');
  const [placesOpen, setPlacesOpen] = useState(true);
  const [deletedPlacesOpen, setDeletedPlacesOpen] = useState(false);
  const [duplicatePrompt, setDuplicatePrompt] = useState<{
    existingName: string;
    resolved: TravelMapLinkResolutionInterface;
  } | null>(null);
  const [draftPosition, setDraftPosition] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [center, setCenter] = useState(DEFAULT_CENTER);
  const [lookupQuery, setLookupQuery] = useState('');
  const [keywordFilter, setKeywordFilter] = useState<string | null>(null);
  const [placeForm, setPlaceForm] = useState(DEFAULT_PLACE_FORM);
  const [placePhotoUrls, setPlacePhotoUrls] = useState<string[]>([]);
  const [placeCoverMediaId, setPlaceCoverMediaId] = useState<string | null>(null);
  const [placePhotoMediaIds, setPlacePhotoMediaIds] = useState<string[]>([]);
  const [placeExternalCoverImageUrl, setPlaceExternalCoverImageUrl] =
    useState<string | null>(null);
  const [placeExternalPhotoUrls, setPlaceExternalPhotoUrls] = useState<string[]>([]);
  const [newPlaceFiles, setNewPlaceFiles] = useState<File[]>([]);
  const [reviewForm, setReviewForm] = useState(DEFAULT_REVIEW_FORM);
  const [reviewFiles, setReviewFiles] = useState<File[]>([]);
  const [reviewComposerOpen, setReviewComposerOpen] = useState(false);
  const [photoViewer, setPhotoViewer] = useState<{
    images: string[];
    index: number;
    title: string;
  } | null>(null);
  const [selectedPlaceIds, setSelectedPlaceIds] = useState<string[]>([]);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [tripStartLocation, setTripStartLocation] = useState('');
  const [tripStartAt, setTripStartAt] = useState('');
  const [tripEndAt, setTripEndAt] = useState('');
  const [tripTheme, setTripTheme] = useState('');
  const [tripPace, setTripPace] = useState('');
  const [importText, setImportText] = useState('');
  const [exportResult, setExportResult] =
    useState<TravelCourseExportResponseInterface | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isResolving, setIsResolving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const boundsRef = useRef<MapBounds | null>(null);

  const selectedPlace = places.find((place) => place.id === selectedPlaceId) ?? null;
  const displayedPlaces = places.filter((place) => {
    const matchesOwner = !ownerFilter || place.ownerAccountId === ownerFilter.accountId;
    const matchesExpectation = expectationFilter === 'all' || place.expectation === expectationFilter;
    const matchesVisit = visitFilter === 'all' || (
      visitFilter === 'visited' ? place.reviewCount > 0 : place.reviewCount === 0
    );
    return matchesOwner && matchesExpectation && matchesVisit;
  });
  const hasPlaceFilters = Boolean(keywordFilter) || expectationFilter !== 'all' || visitFilter !== 'all';
  const selectedCourse = courses.find((course) => course.id === selectedCourseId) ?? null;
  const canResolveMapLink = user?.permission === 'admin' || user?.permission === 'superadmin';
  const canManageSelectedPlace = Boolean(
    selectedPlace && (
      user?.permission === 'superadmin' ||
      selectedPlace.canEdit ||
      selectedPlace.isOwner ||
      selectedPlace.ownerAccountId === user?.id ||
      (!selectedPlace.ownerAccountId && !selectedPlace.owner)
    ),
  );

  const syncPlaceForm = (
    place: TravelPlaceInterface | null,
    coords?: { latitude: number; longitude: number } | null,
  ) => {
    if (!place) {
      const nextCoords = coords ?? center;
      setPlaceForm({
        ...DEFAULT_PLACE_FORM,
        latitude: nextCoords.latitude.toFixed(6),
        longitude: nextCoords.longitude.toFixed(6),
      });
      setPlacePhotoUrls([]);
      setPlaceCoverMediaId(null);
      setPlacePhotoMediaIds([]);
      setPlaceExternalCoverImageUrl(null);
      setPlaceExternalPhotoUrls([]);
      setNewPlaceFiles([]);
      return;
    }

    setPlaceForm({
      name: place.name,
      category: place.category,
      expectation: place.expectation,
      latitude: String(place.latitude),
      longitude: String(place.longitude),
      address: place.address ?? '',
      description: place.description ?? '',
      openingHours: place.openingHours ?? '',
      specialNotes: place.specialNotes ?? '',
      tags: place.tags.join(', '),
      visibility: place.visibility ?? 'public',
    });
    setPlacePhotoUrls(place.photoUrls);
    setPlaceCoverMediaId(place.coverMediaId ?? null);
    setPlacePhotoMediaIds(place.photoMediaIds);
    setPlaceExternalCoverImageUrl(getExternalPlaceCoverImageUrl(place));
    setPlaceExternalPhotoUrls(getExternalPlacePhotoUrls(place));
    setNewPlaceFiles([]);
  };

  const loadTravelData = async (
    preferredPlaceId?: string | null,
    preferredCourseId?: string,
    keywordOverride?: string | null,
  ) => {
    setIsLoading(true);
    setError(null);

    try {
      const activeKeyword = keywordOverride === undefined ? keywordFilter : keywordOverride;
      const bbox = activeKeyword ? undefined : boundsRef.current ?? undefined;
      const placeList = await getTravelPlaces(bbox, activeKeyword ?? undefined);

      setPlaces(placeList);

      const nextPlaceId = preferredPlaceId === null
        ? null
        : preferredPlaceId ?? selectedPlaceId ?? null;
      if (nextPlaceId) {
        const detail = await getTravelPlace(nextPlaceId);
        setPlaces((prev) =>
          prev.map((place) => (place.id === detail.id ? detail : place)),
        );
        setSelectedPlaceId(detail.id);
        if (editorMode === 'edit') {
          syncPlaceForm(detail);
        }
      }
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : '여행 데이터를 불러오지 못했습니다.',
      );
    } finally {
      setIsLoading(false);
    }

    try {
      const courseList = await getTravelCourses();
      setCourses(courseList);

      const nextCourseId = preferredCourseId ?? selectedCourseId ?? courseList[0]?.id ?? null;
      if (!nextCourseId) {
        setSelectedCourseId(null);
        return;
      }

      const detail = await getTravelCourse(nextCourseId);
      setCourses((prev) =>
        prev.map((course) => (course.id === detail.id ? detail : course)),
      );
      setSelectedCourseId(detail.id);
    } catch {
      setCourses([]);
      setSelectedCourseId(null);
    }
  };

  const handleBoundsChange = useCallback((bounds: MapBounds) => {
    boundsRef.current = bounds;
  }, []);

  const handleRefreshPlaces = useCallback(() => {
    void loadTravelData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Initial remote data synchronization.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadTravelData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openCreateEditor = (coords: { latitude: number; longitude: number }) => {
    setSelectedPlaceId(null);
    setDraftPosition(coords);
    setEditorMode('create');
    setReviewComposerOpen(false);
    syncPlaceForm(null, coords);
  };

  const openResolvedCreateEditor = (resolved: TravelMapLinkResolutionInterface) => {
    const coords = {
      latitude: resolved.latitude,
      longitude: resolved.longitude,
    };
    setCenter(coords);
    setLookupQuery(resolved.name);
    setSelectedPlaceId(null);
    setDraftPosition(coords);
    setEditorMode('create');
    setReviewComposerOpen(false);
    setPlaceForm({
      ...DEFAULT_PLACE_FORM,
      name: resolved.name,
      latitude: coords.latitude.toFixed(6),
      longitude: coords.longitude.toFixed(6),
      address: resolved.address ?? '',
      openingHours: resolved.openingHours ?? '',
      category: mapPrimaryTypeToCategory(resolved.primaryType),
    });
    setPlacePhotoUrls(resolved.coverImageUrl ? [resolved.coverImageUrl] : []);
    setPlaceCoverMediaId(null);
    setPlacePhotoMediaIds([]);
    setPlaceExternalCoverImageUrl(resolved.coverImageUrl ?? null);
    setPlaceExternalPhotoUrls(resolved.coverImageUrl ? [resolved.coverImageUrl] : []);
    setNewPlaceFiles([]);
  };

  const openEditEditor = async (placeId: string) => {
    setDraftPosition(null);
    setEditorMode('edit');
    setReviewComposerOpen(false);
    setSelectedPlaceId(placeId);
    try {
      const detail = await getTravelPlace(placeId);
      setPlaces((prev) =>
        prev.map((place) => (place.id === detail.id ? detail : place)),
      );
      syncPlaceForm(detail);
      setCenter({
        latitude: detail.latitude,
        longitude: detail.longitude,
      });
      return true;
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : '장소 정보를 불러오지 못했습니다.',
      );
      return false;
    }
  };

  const dismissEditor = () => {
    setEditorMode(null);
    setDraftPosition(null);
    setSelectedPlaceId(null);
    setReviewForm(DEFAULT_REVIEW_FORM);
    setReviewFiles([]);
    setReviewComposerOpen(false);
    setNewPlaceFiles([]);
    setDuplicatePrompt(null);
  };

  const handleMapPick = (coords: { latitude: number; longitude: number }) => {
    setCenter(coords);
    openCreateEditor(coords);
  };

  const handleMarkerClick = (placeId: string) => {
    if (multiSelectMode) {
      setSelectedPlaceIds((prev) =>
        prev.includes(placeId)
          ? prev.filter((id) => id !== placeId)
          : [...prev, placeId],
      );
      return;
    }

    void openEditEditor(placeId);
  };

  const handleMarkerLongPress = (placeId: string) => {
    setMultiSelectMode(true);
    setSelectedPlaceIds((prev) =>
      prev.includes(placeId) ? prev : [...prev, placeId],
    );
  };

  const handleLookup = async () => {
    if (!lookupQuery.trim()) {
      setKeywordFilter(null);
      setIsResolving(true);
      setError(null);
      try {
        const placeList = await getTravelPlaces(boundsRef.current ?? undefined);
        setPlaces(placeList);
      } catch (lookupError) {
        setError(
          lookupError instanceof Error
            ? lookupError.message
            : '장소를 불러오지 못했습니다.',
        );
      } finally {
        setIsResolving(false);
      }
      return;
    }

    const trimmed = lookupQuery.trim();

    // ── Map link detection ──
    if (isSupportedMapLink(trimmed)) {
      if (!canResolveMapLink) {
        setError('지도 링크 가져오기는 admin 권한부터 사용할 수 있습니다.');
        return;
      }
      setIsResolving(true);
      setError(null);
      setKeywordFilter(null);
      try {
        const resolved = await resolveTravelMapLink(trimmed);
        const coords = { latitude: resolved.latitude, longitude: resolved.longitude };
        setCenter(coords);
        setLookupQuery(resolved.name);

        // Refresh places to check against latest data
        const freshPlaces = await getTravelPlaces();
        setPlaces(freshPlaces);

        // Duplicate check: 50m radius (coordinates only, name can differ)
        const duplicate = freshPlaces
          .map((place) => {
            const dLat = (place.latitude - coords.latitude) * 111_000;
            const dLng =
              (place.longitude - coords.longitude) *
              111_000 *
              Math.cos(coords.latitude * (Math.PI / 180));
            const distance = Math.sqrt(dLat * dLat + dLng * dLng);
            return { place, distance };
          })
          .filter(({ place, distance }) => {
            const sameName = normalizePlaceName(place.name) === normalizePlaceName(resolved.name);
            return distance <= 50 || (sameName && distance <= 150);
          })
          .sort((left, right) => left.distance - right.distance)[0]?.place;

        if (duplicate) {
          const opened = await openEditEditor(duplicate.id);
          if (opened) {
            setDuplicatePrompt({
              existingName: duplicate.name,
              resolved,
            });
          }
        } else {
          openResolvedCreateEditor(resolved);
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : '지도 링크를 처리하지 못했습니다.',
        );
      } finally {
        setIsResolving(false);
      }
      return;
    }

    // ── Coordinate format: lat,lng ──
    const normalized = trimmed.toLowerCase();
    const parts = normalized.split(',').map((part) => Number(part.trim()));

    if (parts.length === 2 && parts.every((value) => Number.isFinite(value))) {
      const coords = {
        latitude: parts[0],
        longitude: parts[1],
      };
      if (keywordFilter) {
        setKeywordFilter(null);
        setIsResolving(true);
        setError(null);
        try {
          setPlaces(await getTravelPlaces());
        } catch (lookupError) {
          setError(
            lookupError instanceof Error
              ? lookupError.message
              : '장소를 불러오지 못했습니다.',
          );
        } finally {
          setIsResolving(false);
        }
      }
      setCenter(coords);
      return;
    }

    // ── Text filter across every accessible registered place ──
    setIsResolving(true);
    setError(null);
    try {
      const matches = await getTravelPlaces(undefined, trimmed);
      setKeywordFilter(trimmed);
      setPlaces(matches);
      if (selectedPlaceId && !matches.some((place) => place.id === selectedPlaceId)) {
        setSelectedPlaceId(null);
        setEditorMode(null);
        setDraftPosition(null);
      }
      if (matches[0]) {
        setCenter({
          latitude: matches[0].latitude,
          longitude: matches[0].longitude,
        });
      }
    } catch (lookupError) {
      setError(
        lookupError instanceof Error
          ? lookupError.message
          : '장소를 검색하지 못했습니다.',
      );
    } finally {
      setIsResolving(false);
    }
  };

  const clearKeywordFilter = async () => {
    setLookupQuery('');
    setKeywordFilter(null);
    setIsResolving(true);
    setError(null);
    try {
      setPlaces(await getTravelPlaces(boundsRef.current ?? undefined));
    } catch (lookupError) {
      setError(
        lookupError instanceof Error
          ? lookupError.message
          : '장소를 불러오지 못했습니다.',
      );
    } finally {
      setIsResolving(false);
    }
  };

  const uploadImageFiles = async (files: File[], folder: string) => {
    if (!files.length) {
      return [];
    }
    return uploadTravelFiles(files, folder);
  };

  const appendClipboardImages = (
    event: ClipboardEvent<HTMLElement>,
    setFiles: Dispatch<SetStateAction<File[]>>,
  ) => {
    const imageFiles = getClipboardImageFiles(event);
    if (!imageFiles.length) {
      return;
    }

    event.preventDefault();
    setFiles((prev) => [...prev, ...imageFiles]);
    setError(null);
  };

  const removePlacePhoto = (photoIndex: number) => {
    const removedMediaId = placePhotoMediaIds[photoIndex];
    const externalPhotoIndex = photoIndex - placePhotoMediaIds.length;
    const removedExternalUrl =
      externalPhotoIndex >= 0
        ? placeExternalPhotoUrls[externalPhotoIndex]
        : undefined;
    const nextMediaIds = removedMediaId
      ? placePhotoMediaIds.filter((_, index) => index !== photoIndex)
      : placePhotoMediaIds;
    const nextExternalUrls = removedExternalUrl
      ? placeExternalPhotoUrls.filter((_, index) => index !== externalPhotoIndex)
      : placeExternalPhotoUrls;

    setPlacePhotoUrls((prev) =>
      prev.filter((_, index) => index !== photoIndex),
    );
    setPlacePhotoMediaIds(nextMediaIds);
    setPlaceExternalPhotoUrls(nextExternalUrls);

    if (removedMediaId === placeCoverMediaId) {
      setPlaceCoverMediaId(nextMediaIds[0] ?? null);
      setPlaceExternalCoverImageUrl(
        nextMediaIds.length ? null : (nextExternalUrls[0] ?? null),
      );
    } else if (
      removedExternalUrl &&
      removedExternalUrl === placeExternalCoverImageUrl
    ) {
      setPlaceExternalCoverImageUrl(nextExternalUrls[0] ?? null);
    }
  };

  const handlePlaceSubmit = async () => {
    setIsSaving(true);
    setError(null);

    try {
      const uploadedFiles = await uploadImageFiles(newPlaceFiles, 'places');
      const uploadedMediaIds = uploadedFiles.map((file) => file.id);
      const mergedPhotoMediaIds = [...placePhotoMediaIds, ...uploadedMediaIds];
      const coverMediaId =
        placeCoverMediaId ??
        (editorMode === 'create' || !placeExternalCoverImageUrl
          ? mergedPhotoMediaIds[0]
          : null) ??
        null;

      const payload: TravelPlaceRequestInterface = {
        name: placeForm.name,
        category: placeForm.category,
        expectation: placeForm.expectation,
        latitude: Number(placeForm.latitude),
        longitude: Number(placeForm.longitude),
        address: placeForm.address || undefined,
        description: placeForm.description || undefined,
        openingHours: placeForm.openingHours || undefined,
        specialNotes: placeForm.specialNotes || undefined,
        tags: placeForm.tags
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean),
        visibility: placeForm.visibility,
        coverMediaId,
        photoMediaIds: mergedPhotoMediaIds,
        coverImageUrl: placeExternalCoverImageUrl,
        photoUrls: placeExternalPhotoUrls,
      };

      const place =
        editorMode === 'edit' && selectedPlaceId
          ? await updateTravelPlace(selectedPlaceId, payload)
          : await createTravelPlace(payload);

      setSelectedPlaceId(place.id);
      setEditorMode('edit');
      setDraftPosition(null);
      setReviewFiles([]);
      setReviewForm(DEFAULT_REVIEW_FORM);
      await loadTravelData(place.id, selectedCourseId ?? undefined);
      // Set center after loadTravelData so markers render with the updated places array
      setCenter({
        latitude: place.latitude,
        longitude: place.longitude,
      });
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : '장소 저장에 실패했습니다.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeletePlace = async () => {
    if (!selectedPlaceId) {
      return;
    }
    const placeName = selectedPlace?.name || '이 장소';
    if (!window.confirm(`"${placeName}"을 삭제하시겠습니까?\n삭제한 장소는 삭제된 장소 메뉴에서 복원할 수 있습니다.`)) {
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      await deleteTravelPlace(selectedPlaceId);
      dismissEditor();
      await loadTravelData(null, selectedCourseId ?? undefined);
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : '장소 삭제에 실패했습니다.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handlePlaceRestored = (restoredPlace: TravelPlaceInterface) => {
    const bounds = boundsRef.current;
    const isInsideCurrentBounds = !bounds || (
      restoredPlace.latitude >= bounds.swLat &&
      restoredPlace.latitude <= bounds.neLat &&
      restoredPlace.longitude >= bounds.swLng &&
      restoredPlace.longitude <= bounds.neLng
    );
    setPlaces((current) => isInsideCurrentBounds
      ? [restoredPlace, ...current.filter((place) => place.id !== restoredPlace.id)]
      : current.filter((place) => place.id !== restoredPlace.id));
    setError(null);
  };

  const handleReviewSubmit = async () => {
    if (!selectedPlaceId) {
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      const uploadedFiles = await uploadImageFiles(reviewFiles, 'reviews');
      const payload: TravelReviewRequestInterface = {
        rating: Number(reviewForm.rating),
        headline: reviewForm.headline || undefined,
        body: reviewForm.body,
        visitedAt: reviewForm.visitedAt || undefined,
        photoMediaIds: uploadedFiles.map((file) => file.id),
      };

      await createTravelReview(selectedPlaceId, payload);
      setReviewForm(DEFAULT_REVIEW_FORM);
      setReviewFiles([]);
      setReviewComposerOpen(false);
      await loadTravelData(selectedPlaceId, selectedCourseId ?? undefined);
    } catch (reviewError) {
      setError(
        reviewError instanceof Error
          ? reviewError.message
          : '후기 저장에 실패했습니다.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleExport = async () => {
    if (!selectedPlaceIds.length || !tripStartAt || !tripEndAt) {
      setError('코스 선택, 시작/종료 일시를 먼저 입력하세요.');
      return;
    }

    setIsSaving(true);
    setError(null);
    try {
      const selectedPlaces = places
        .filter((place) => selectedPlaceIds.includes(place.id))
        .map((place) => ({
          placeId: place.id,
          name: place.name,
          latitude: place.latitude,
          longitude: place.longitude,
          address: place.address ?? undefined,
          openingHours: place.openingHours ?? undefined,
          specialNotes: place.specialNotes ?? undefined,
          coverImageUrl: place.coverImageUrl ?? undefined,
          reviewSummary: place.reviews
            .slice(0, 2)
            .map((review) => review.headline || review.body),
        }));

      const result = await exportTravelCourse({
        tripWindow: {
          startAt: tripStartAt,
          endAt: tripEndAt,
        },
        courseStart: tripStartLocation
          ? { label: tripStartLocation }
          : {
              latitude: center.latitude,
              longitude: center.longitude,
            },
        selectedPlaces,
        selectionContext: {
          theme: tripTheme || 'free-form',
          pace: tripPace || 'balanced',
        },
      });
      setExportResult(result);
    } catch (exportError) {
      setError(
        exportError instanceof Error
          ? exportError.message
          : '코스 export 생성에 실패했습니다.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleImport = async () => {
    if (!importText.trim()) {
      setError('import 할 JSON을 입력하세요.');
      return;
    }

    setIsSaving(true);
    setError(null);
    try {
      const payload = JSON.parse(importText) as TravelCourseImportPayloadInterface;
      const course = await importTravelCourse(payload);
      setSelectedCourseId(course.id);
      setTopPanelMode(null);
      setImportText('');
      await loadTravelData(selectedPlaceId ?? undefined, course.id);
    } catch (importError) {
      setError(
        importError instanceof Error
          ? importError.message
          : '코스 import에 실패했습니다.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    setImportText(await file.text());
  };

  const handleDeleteCourse = async (courseId: string) => {
    setIsSaving(true);
    setError(null);
    try {
      await deleteTravelCourse(courseId);
      const nextCourseId =
        selectedCourseId === courseId ? null : selectedCourseId;
      setSelectedCourseId(nextCourseId);
      await loadTravelData(selectedPlaceId ?? undefined, nextCourseId ?? undefined);
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : '코스 삭제에 실패했습니다.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const placeEditorPanel = (
    <div className="space-y-3 pt-3">
      {editorMode !== 'edit' || canManageSelectedPlace ? (
      <fieldset className="space-y-3">
      <div className="sticky top-0 z-10 -mx-4 border-b border-white/10 bg-slate-950/96 px-4 pb-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-white">
            {editorMode === 'edit' ? '장소 수정' : '새 장소 등록'}
          </h2>
          {editorMode === 'edit' && selectedPlaceId && canManageSelectedPlace ? (
            <Button variant="ghost" onClick={() => void handleDeletePlace()} disabled={isSaving}>
              장소 삭제
            </Button>
          ) : null}
        </div>

        <div className="mt-3 grid gap-2.5">
          <label className="text-sm text-white/60">
            장소명
            <input
              className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white outline-none"
              value={placeForm.name}
              onChange={(event) => setPlaceForm((prev) => ({ ...prev, name: event.target.value }))}
            />
          </label>

          <label className="text-sm text-white/60">
            카테고리
            <select
              className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white outline-none"
              value={placeForm.category}
              onChange={(event) =>
                setPlaceForm((prev) => ({
                  ...prev,
                  category: event.target.value as TravelPlaceCategory,
                }))
              }
            >
              {TRAVEL_PLACE_CATEGORIES.map((category) => (
                <option key={category.value} value={category.value} className="bg-slate-950">
                  {category.label}
                </option>
              ))}
            </select>
          </label>

          <label className="text-sm text-white/60">
            기대도
            <select
              className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white outline-none"
              value={placeForm.expectation}
              onChange={(event) => setPlaceForm((prev) => ({
                ...prev,
                expectation: event.target.value as TravelPlaceExpectation,
              }))}
            >
              <option value="ordinary" className="bg-slate-950">평범</option>
              <option value="confident" className="bg-slate-950">확신</option>
            </select>
          </label>

          <label className="text-sm text-white/60">
            공개 범위
            <select
              className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white outline-none"
              value={placeForm.visibility}
              onChange={(event) => setPlaceForm((prev) => ({
                ...prev,
                visibility: event.target.value as 'public' | 'private',
              }))}
            >
              <option value="public" className="bg-slate-950">공개 · 친구에게 표시</option>
              <option value="private" className="bg-slate-950">비공개 · 나만 보기</option>
            </select>
          </label>
        </div>
      </div>

      <div className="grid gap-2.5">

        <label className="text-sm text-white/60">
          주소
          <input
            className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white outline-none"
            value={placeForm.address}
            onChange={(event) => setPlaceForm((prev) => ({ ...prev, address: event.target.value }))}
          />
        </label>

        <label className="text-sm text-white/60">
          운영시간
          <textarea
            className="mt-1 min-h-[64px] w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white outline-none"
            value={placeForm.openingHours}
            onChange={(event) => setPlaceForm((prev) => ({ ...prev, openingHours: event.target.value }))}
          />
        </label>

        <label className="text-sm text-white/60">
          설명
          <textarea
            className="mt-1 min-h-[72px] w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white outline-none"
            value={placeForm.description}
            onChange={(event) => setPlaceForm((prev) => ({ ...prev, description: event.target.value }))}
          />
        </label>

        <label className="text-sm text-white/60">
          특이사항
          <textarea
            className="mt-1 min-h-[72px] w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white outline-none"
            value={placeForm.specialNotes}
            onChange={(event) => setPlaceForm((prev) => ({ ...prev, specialNotes: event.target.value }))}
          />
        </label>

        <label className="text-sm text-white/60">
          태그
          <input
            className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white outline-none"
            placeholder="예: brunch, night-view"
            value={placeForm.tags}
            onChange={(event) => setPlaceForm((prev) => ({ ...prev, tags: event.target.value }))}
          />
        </label>

        <label
          className="rounded-xl border border-dashed border-white/10 bg-white/[0.03] p-3 text-sm text-white/60 outline-none transition focus:border-sky-300/45 focus:bg-sky-300/5"
          tabIndex={0}
          onPaste={(event) => appendClipboardImages(event, setNewPlaceFiles)}
        >
          장소 사진 업로드
          <span className="ml-2 text-xs text-white/40">
            파일 선택 또는 이미지 붙여넣기
          </span>
          <input
            type="file"
            multiple
            accept="image/*"
            className="mt-2 block w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white file:mr-3 file:rounded-full file:border-0 file:bg-white file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-slate-950"
            onChange={(event) =>
              setNewPlaceFiles(Array.from(event.target.files ?? []))
            }
          />
        </label>
      </div>

      {(placePhotoUrls.length || newPlaceFiles.length) ? (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2.5">
            {placePhotoUrls.map((url, index) => (
              <div key={`${url}-${index}`} className="space-y-2">
                <button
                  type="button"
                  className="aspect-square rounded-xl border border-white/10 bg-cover bg-center"
                  style={{ backgroundImage: `url(${url})` }}
                  onClick={() => setPhotoViewer({
                    images: placePhotoUrls,
                    index,
                    title: placeForm.name || '장소 사진',
                  })}
                  aria-label={`${placeForm.name || '장소'} 사진 ${index + 1} 크게 보기`}
                />
                <button
                  type="button"
                  className="w-full rounded-full border border-white/10 px-3 py-1 text-xs text-white/65"
                  onClick={() => removePlacePhoto(index)}
                >
                  제거
                </button>
              </div>
            ))}
            {newPlaceFiles.map((file) => (
              <div
                key={`${file.name}-${file.size}`}
                className="flex aspect-square items-end rounded-xl border border-dashed border-sky-300/30 bg-sky-400/5 p-2.5 text-xs text-sky-100"
              >
                {file.name}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void handlePlaceSubmit()} disabled={isSaving}>
          {editorMode === 'edit' ? '장소 저장' : '장소 등록'}
        </Button>
      </div>
      </fieldset>
      ) : selectedPlace ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-sky-300/20 bg-sky-300/5 p-4">
            <p className="text-xs font-semibold uppercase tracking-[.2em] text-sky-200/65">Friend&apos;s public place</p>
            <h2 className="mt-2 text-xl font-semibold text-white">{selectedPlace.name}</h2>
            <p className="mt-1 text-sm text-white/50">
              {selectedPlace.owner?.displayName || selectedPlace.owner?.name || selectedPlace.ownerName || selectedPlace.ownerLoginId || '친구'}님의 공개 장소
            </p>
          </div>
          {getPlaceImage(selectedPlace) ? (
            <button
              type="button"
              className="aspect-video w-full rounded-2xl border border-white/10 bg-cover bg-center"
              style={{ backgroundImage: `url(${getPlaceImage(selectedPlace)})` }}
              onClick={() => setPhotoViewer({
                images: getPlaceGalleryImages(selectedPlace),
                index: 0,
                title: selectedPlace.name,
              })}
              aria-label={`${selectedPlace.name} 사진 크게 보기`}
            />
          ) : null}
          <dl className="grid gap-3 text-sm">
            <div><dt className="text-white/40">주소</dt><dd className="mt-1 text-white/75">{selectedPlace.address || '주소 없음'}</dd></div>
            <div><dt className="text-white/40">설명</dt><dd className="mt-1 whitespace-pre-wrap text-white/75">{selectedPlace.description || '설명 없음'}</dd></div>
            <div><dt className="text-white/40">운영시간</dt><dd className="mt-1 whitespace-pre-wrap text-white/75">{selectedPlace.openingHours || '정보 없음'}</dd></div>
            <div><dt className="text-white/40">특이사항</dt><dd className="mt-1 whitespace-pre-wrap text-white/75">{selectedPlace.specialNotes || '정보 없음'}</dd></div>
          </dl>
          <p className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white/45">공유 장소의 원본은 소유자만 수정할 수 있습니다. 아래에 방문 후기는 남길 수 있습니다.</p>
        </div>
      ) : null}

      {editorMode === 'edit' && selectedPlace ? (
        <div className="space-y-3 border-t border-white/10 pt-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-medium text-white">후기</h3>
              <p className="mt-0.5 text-xs text-white/40">
                {selectedPlace.reviews.length}개의 방문 기록
              </p>
            </div>
            {!reviewComposerOpen ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setReviewComposerOpen(true)}
              >
                후기 추가
              </Button>
            ) : null}
          </div>

          {selectedPlace.reviews.length ? (
            <div className="space-y-2.5">
              {selectedPlace.reviews.map((review) => {
                const reviewImages = getReviewGalleryImages(review);
                const visibleImages = reviewImages.length > 3
                  ? reviewImages.slice(0, 2)
                  : reviewImages.slice(0, 3);

                return (
                  <article key={review.id} className="rounded-xl border border-white/10 bg-white/5 p-3 text-sm text-white/70">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h4 className="truncate font-medium text-white">
                          {review.headline || '제목 없는 후기'}
                        </h4>
                        <p className="mt-1 text-xs text-white/35">
                          {review.author?.displayName || review.author?.name || review.authorName || review.authorLoginId || '작성자'}
                          {review.visitedAt ? ` · ${review.visitedAt}` : ''}
                        </p>
                      </div>
                      <span className="shrink-0 text-amber-300">{'★'.repeat(review.rating)}</span>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-white/60">{review.body}</p>

                    {reviewImages.length ? (
                      <div className="mt-3 grid grid-cols-3 gap-2">
                        {visibleImages.map((url, index) => (
                          <button
                            type="button"
                            key={`${review.id}-${url}`}
                            className="aspect-square rounded-md border border-white/10 bg-cover bg-center"
                            style={{ backgroundImage: `url(${url})` }}
                            onClick={() => setPhotoViewer({
                              images: reviewImages,
                              index,
                              title: review.headline || `${selectedPlace.name} 후기`,
                            })}
                            aria-label={`후기 사진 ${index + 1} 크게 보기`}
                          />
                        ))}
                        {reviewImages.length > 3 ? (
                          <button
                            type="button"
                            className="grid aspect-square place-items-center rounded-md border border-white/10 bg-white/10 text-sm font-semibold text-white/65"
                            onClick={() => setPhotoViewer({
                              images: reviewImages,
                              index: 2,
                              title: review.headline || `${selectedPlace.name} 후기`,
                            })}
                            aria-label={`나머지 후기 사진 ${reviewImages.length - 2}장 보기`}
                          >
                            ...+{reviewImages.length - 2}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-white/10 px-3 py-5 text-center text-sm text-white/35">
              등록된 후기가 없습니다.
            </p>
          )}

          {reviewComposerOpen ? (
            <div className="grid gap-3 rounded-xl border border-sky-300/20 bg-sky-300/5 p-3">
              <h4 className="font-medium text-white">후기 추가</h4>
              <div className="grid gap-2.5 sm:grid-cols-[96px_1fr]">
                <label className="text-sm text-white/60">
                  별점
                  <input
                    type="number"
                    min="1"
                    max="5"
                    className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white outline-none"
                    value={reviewForm.rating}
                    onChange={(event) => setReviewForm((prev) => ({ ...prev, rating: event.target.value }))}
                  />
                </label>
                <label className="text-sm text-white/60">
                  한줄 요약
                  <input
                    className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white outline-none"
                    value={reviewForm.headline}
                    onChange={(event) => setReviewForm((prev) => ({ ...prev, headline: event.target.value }))}
                  />
                </label>
              </div>

              <label className="text-sm text-white/60">
                방문일
                <input
                  type="date"
                  className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white outline-none"
                  value={reviewForm.visitedAt}
                  onChange={(event) => setReviewForm((prev) => ({ ...prev, visitedAt: event.target.value }))}
                />
              </label>

              <label className="text-sm text-white/60">
                후기 내용
                <textarea
                  className="mt-1 min-h-[78px] w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white outline-none"
                  value={reviewForm.body}
                  onChange={(event) => setReviewForm((prev) => ({ ...prev, body: event.target.value }))}
                />
              </label>

              <label
                className="rounded-xl border border-dashed border-white/10 bg-white/[0.03] p-3 text-sm text-white/60 outline-none transition focus:border-sky-300/45 focus:bg-sky-300/5"
                tabIndex={0}
                onPaste={(event) => appendClipboardImages(event, setReviewFiles)}
              >
                후기 사진 업로드
                <span className="ml-2 text-xs text-white/40">
                  파일 선택 또는 이미지 붙여넣기
                </span>
                <input
                  type="file"
                  multiple
                  accept="image/*"
                  className="mt-2 block w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white file:mr-3 file:rounded-full file:border-0 file:bg-white file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-slate-950"
                  onChange={(event) =>
                    setReviewFiles(Array.from(event.target.files ?? []))
                  }
                />
              </label>

              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => void handleReviewSubmit()} disabled={isSaving}>
                  후기 저장
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setReviewComposerOpen(false);
                    setReviewForm(DEFAULT_REVIEW_FORM);
                    setReviewFiles([]);
                  }}
                  disabled={isSaving}
                >
                  취소
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {editorMode === 'edit' && selectedPlace ? (
        <div className="border-t border-white/10 pt-3">
          <button
            type="button"
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.035] px-3 py-2.5 text-sm font-medium text-white/65 transition hover:border-cyan-200/25 hover:bg-cyan-200/5 hover:text-cyan-50"
            onClick={() => openCreateEditor({
              latitude: selectedPlace.latitude,
              longitude: selectedPlace.longitude,
            })}
          >
            <MapPinPlus size={16} aria-hidden="true" />
            이 위치에 다른 장소 추가하기
          </button>
        </div>
      ) : null}
    </div>
  );

  const exportPanel = (
    <div className="mt-3 grid gap-2.5 rounded-2xl border border-white/10 bg-slate-950/85 p-3 backdrop-blur">
      <div className="grid gap-2.5 md:grid-cols-2">
        <input
          className="rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white outline-none"
          placeholder="코스 시작 위치"
          value={tripStartLocation}
          onChange={(event) => setTripStartLocation(event.target.value)}
        />
        <input
          className="rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white outline-none"
          placeholder="테마"
          value={tripTheme}
          onChange={(event) => setTripTheme(event.target.value)}
        />
        <input
          type="datetime-local"
          className="rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white outline-none"
          value={tripStartAt}
          onChange={(event) => setTripStartAt(event.target.value)}
        />
        <input
          type="datetime-local"
          className="rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white outline-none"
          value={tripEndAt}
          onChange={(event) => setTripEndAt(event.target.value)}
        />
      </div>
      <input
        className="rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-white outline-none"
        placeholder="여행 페이스"
        value={tripPace}
        onChange={(event) => setTripPace(event.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void handleExport()} disabled={isSaving || !selectedPlaceIds.length}>
          export 생성
        </Button>
        <span className="rounded-full border border-white/10 px-3 py-2 text-xs text-white/55">
          selected {selectedPlaceIds.length}
        </span>
      </div>
      {exportResult ? (
        <div className="grid gap-3 lg:grid-cols-[1fr_auto]">
          <pre className="max-h-[220px] overflow-auto rounded-xl bg-black/40 p-3 text-xs text-emerald-100">
            {JSON.stringify(exportResult.payload, null, 2)}
          </pre>
          <div className="flex flex-col gap-2">
            <Button
              size="sm"
              onClick={() => void navigator.clipboard.writeText(exportResult.promptText)}
            >
              prompt 복사
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                const blob = new Blob(
                  [
                    `${exportResult.promptText}\n\n${JSON.stringify(exportResult.payload, null, 2)}`,
                  ],
                  { type: 'text/plain;charset=utf-8' },
                );
                const url = URL.createObjectURL(blob);
                const anchor = document.createElement('a');
                anchor.href = url;
                anchor.download = 'travel-course-export.txt';
                anchor.click();
                URL.revokeObjectURL(url);
              }}
            >
              txt 저장
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );

  const importPanel = (
    <div className="mt-3 grid gap-2.5 rounded-2xl border border-white/10 bg-slate-950/85 p-3 backdrop-blur">
      <textarea
        className="min-h-[160px] rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white outline-none"
        placeholder="코스 JSON을 붙여넣으세요."
        value={importText}
        onChange={(event) => setImportText(event.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <label className="inline-flex cursor-pointer items-center rounded-full border border-white/10 px-4 py-2 text-sm text-white/75">
          JSON 파일 불러오기
          <input type="file" accept=".json" className="hidden" onChange={(event) => void handleImportFile(event)} />
        </label>
        <Button variant="secondary" onClick={() => void handleImport()} disabled={isSaving}>
          import 실행
        </Button>
      </div>
    </div>
  );

  const placeGallery = (
    <aside className="order-3 flex min-h-0 flex-col overflow-hidden rounded-[1.35rem] border border-white/10 bg-[#f4f0e8] text-[#2d261e] shadow-[0_24px_54px_rgba(0,0,0,0.25)] lg:order-none">
      <div className="border-b border-[#2d261e]/10 px-4 py-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-semibold leading-tight">Places</h2>
            {ownerFilter ? (
              <button
                type="button"
                onClick={onClearOwnerFilter}
                className="mt-1 text-left text-xs font-medium text-sky-700 hover:text-sky-900"
              >
                {ownerFilter.name || ownerFilter.loginId}의 공개 장소 · 전체 보기
              </button>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => setPlacesOpen(false)}
            className="hidden rounded-full border border-[#2d261e]/10 px-3 py-1 text-sm text-[#6e6258] hover:border-[#2d261e]/25 lg:inline-flex"
          >
            접기
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {displayedPlaces.length ? (
          <div className="grid gap-2.5">
            {displayedPlaces.map((place) => {
              const image = getPlaceImage(place);
              const selected = selectedPlaceId === place.id || selectedPlaceIds.includes(place.id);
              return (
                <button
                  key={place.id}
                  type="button"
                  onClick={() => handleMarkerClick(place.id)}
                  className={`group overflow-hidden rounded-[1.05rem] border bg-white text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-xl ${
                    selected ? 'border-[#2d261e]' : 'border-black/5'
                  }`}
                >
                  <div className="relative aspect-[16/10] overflow-hidden bg-[#d9d2c7]">
                    {image ? (
                      <div
                        className="h-full w-full bg-cover bg-center transition duration-500 group-hover:scale-105"
                        style={{ backgroundImage: `url(${image})` }}
                      />
                    ) : (
                      <div className="h-full w-full bg-[linear-gradient(135deg,#d5c1a2,#7aa4a9)]" />
                    )}
                    {selected ? (
                      <div className="absolute right-3 top-3 h-3 w-3 rounded-full bg-[#2d261e] ring-2 ring-white" />
                    ) : null}
                    <div className="absolute bottom-2 left-2 flex gap-1.5">
                      <span className="rounded-full bg-[#2d261e]/90 px-2 py-1 text-[10px] font-semibold text-white">
                        {place.visibility === 'private' ? '비공개' : '공개'}
                      </span>
                      {place.ownerAccountId && place.ownerAccountId !== user?.id ? (
                        <span className="rounded-full bg-sky-700/90 px-2 py-1 text-[10px] font-semibold text-white">{getPlaceOwner(place)}</span>
                      ) : null}
                    </div>
                  </div>
                  <div className="space-y-1.5 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="line-clamp-2 text-lg font-semibold leading-tight">
                        {place.name}
                      </h3>
                    </div>
                    <p className="line-clamp-2 text-sm leading-5 text-[#6e6258]">
                      {place.address || place.description || place.specialNotes || ''}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <span className="rounded-full bg-[#e9e3d9] px-2.5 py-0.5 text-xs font-medium text-[#5f554c]">
                        {place.expectation === 'confident' ? '확신' : '평범'}
                      </span>
                      <span className="rounded-full bg-[#e9e3d9] px-2.5 py-0.5 text-xs text-[#6e6258]">
                        {place.reviewCount > 0 ? `방문 ${place.reviewCount}` : '미방문'}
                      </span>
                      {place.tags.slice(0, 3).map((tag) => (
                        <span key={tag} className="rounded-full bg-[#f0ede6] px-2.5 py-0.5 text-xs text-[#6e6258]">
                          #{tag}
                        </span>
                      ))}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="rounded-[1.05rem] border border-dashed border-[#2d261e]/20 bg-white/50 p-4 text-sm leading-6 text-[#6e6258]">
            {hasPlaceFilters
              ? '선택한 필터에 맞는 장소가 없습니다.'
              : ownerFilter
                ? '이 친구가 공개한 장소가 없습니다.'
                : '저장된 장소가 없습니다.'}
          </div>
        )}
      </div>
    </aside>
  );

  const collapsedPlaces = (
    <aside className="order-3 hidden min-h-[52px] items-center justify-center rounded-[1.1rem] border border-white/10 bg-[#f4f0e8] text-[#2d261e] shadow-[0_20px_42px_rgba(0,0,0,0.24)] lg:order-none lg:flex lg:min-h-0">
      <button
        type="button"
        onClick={() => setPlacesOpen(true)}
        aria-label="Places 펼치기"
        className="flex h-full min-h-[52px] w-full items-center justify-center rounded-[1.1rem] text-[#6e6258] transition hover:bg-white/45 hover:text-[#2d261e]"
      >
        <ChevronRight size={20} strokeWidth={2.4} aria-hidden="true" />
      </button>
    </aside>
  );

  const footerCourses = (
    <div className="order-4 border-t border-white/10 bg-[#070d15]/94 px-3 py-3 backdrop-blur md:px-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-white">My Courses</h2>
            <p className="text-xs text-white/40">코스는 내 계정에만 저장되며 친구에게 공유되지 않습니다.</p>
          </div>
        </div>
        <div className="mb-3 flex flex-wrap gap-2">
          <Button
            variant={multiSelectMode ? 'primary' : 'secondary'}
            onClick={() => {
              if (multiSelectMode) {
                setMultiSelectMode(false);
                setSelectedPlaceIds([]);
                setExportResult(null);
              } else {
                setMultiSelectMode(true);
              }
            }}
          >
            {multiSelectMode ? '선택 해제' : '코스 선택'}
          </Button>
          <Button
            variant={topPanelMode === 'export' ? 'primary' : 'ghost'}
            onClick={() => setTopPanelMode((prev) => (prev === 'export' ? null : 'export'))}
          >
            Export
          </Button>
          <Button
            variant={topPanelMode === 'import' ? 'primary' : 'ghost'}
            onClick={() => setTopPanelMode((prev) => (prev === 'import' ? null : 'import'))}
          >
            Import
          </Button>
        </div>

        <div className="flex gap-2.5 overflow-x-auto pb-1">
          {courses.map((course) => (
            <button
              key={course.id}
              type="button"
              onClick={() => setSelectedCourseId(course.id)}
              className={`min-w-[260px] rounded-2xl border px-3 py-3 text-left transition ${
                selectedCourseId === course.id
                  ? 'border-sky-300/45 bg-sky-400/10'
                  : 'border-white/10 bg-white/5 hover:border-white/25'
              }`}
            >
              <p className="text-xs uppercase tracking-[0.24em] text-white/45">
                {course.outputFormatVersion}
              </p>
              <h3 className="mt-2 font-semibold text-white">{course.title}</h3>
              <p className="mt-2 line-clamp-2 text-sm text-white/55">
                {course.summary || '요약 없음'}
              </p>
            </button>
          ))}
        </div>

        {selectedCourse ? (
          <div className="mt-3 rounded-2xl border border-white/10 bg-black/25 p-3 text-sm text-white/70">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-xl font-semibold text-white">{selectedCourse.title}</h3>
                <p className="mt-1 text-white/50">
                  {selectedCourse.startLocation || '시작 위치 미정'} /{' '}
                  {selectedCourse.transportMode || '교통수단 미정'}
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => void handleDeleteCourse(selectedCourse.id)}>
                코스 삭제
              </Button>
            </div>

            <div className="mt-3 grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
              {selectedCourse.stops.map((stop) => (
                <div key={`${selectedCourse.id}-${stop.order}`} className="rounded-xl border border-white/10 bg-white/5 p-3">
                  <div className="flex items-center justify-between text-xs uppercase tracking-[0.2em] text-white/40">
                    <span>Stop {stop.order}</span>
                    <span>{stop.scheduledAt || '시간 미정'}</span>
                  </div>
                  <h4 className="mt-2 font-semibold text-white">{stop.placeName}</h4>
                  <p className="mt-2 text-white/55">{stop.note || '메모 없음'}</p>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
  );

  return (
    <div className="flex min-h-screen flex-col bg-[radial-gradient(circle_at_20%_0%,rgba(120,172,188,0.24),transparent_28%),radial-gradient(circle_at_85%_12%,rgba(175,138,92,0.18),transparent_28%),linear-gradient(180deg,#050b14,#08111f_46%,#070b10)]">
      <div
        className={`flex min-h-0 flex-1 flex-col gap-3 px-2.5 pb-2.5 pt-2.5 lg:grid lg:px-4 lg:pb-4 ${
          editorMode
            ? placesOpen
              ? 'lg:grid-cols-[340px_minmax(0,1fr)_400px]'
              : 'lg:grid-cols-[44px_minmax(0,1fr)_400px]'
            : placesOpen
              ? 'lg:grid-cols-[340px_minmax(0,1fr)]'
              : 'lg:grid-cols-[44px_minmax(0,1fr)]'
        }`}
      >
        {placesOpen ? placeGallery : collapsedPlaces}

        <main className="relative order-1 min-h-[620px] overflow-hidden rounded-[1.5rem] border border-white/10 bg-[#111820] shadow-[0_30px_72px_rgba(0,0,0,0.34)] lg:order-none lg:min-h-[780px]">
          <div className="absolute inset-x-0 top-0 z-20 border-b border-white/10 bg-[#071019]/80 px-3 py-3 backdrop-blur-xl md:px-4">
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-2.5 2xl:flex-row">
                <div className="flex min-w-0 flex-1 overflow-hidden rounded-[1rem] border border-white/10 bg-white text-[#2d261e] shadow-[0_14px_28px_rgba(0,0,0,0.16)]">
                  <div className="flex items-center px-3 text-[#8b6f4d]">
                    <Search size={18} />
                  </div>
                  <input
                    className="min-w-0 flex-1 bg-transparent py-2.5 pr-3 text-sm outline-none placeholder:text-[#8b8176]"
                    placeholder={canResolveMapLink ? '장소 정보 검색, lat,lng 또는 지도 링크' : '장소 정보 검색 또는 lat,lng'}
                    value={lookupQuery}
                    onChange={(event) => setLookupQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        handleLookup();
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleLookup}
                    disabled={isResolving}
                    className="m-1 inline-flex items-center gap-2 rounded-[0.8rem] bg-[#2d261e] px-3 py-2 text-sm font-semibold text-white transition hover:bg-[#3b332a] disabled:opacity-55"
                  >
                    <MousePointer2 size={16} />
                    {isResolving ? '검색 중' : '검색'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-white/55">
                <span className="inline-flex items-center gap-1.5 pr-1 font-medium text-white/45">
                  <SlidersHorizontal size={14} aria-hidden="true" /> 필터
                </span>
                <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2">
                  <span className="text-white/35">기대</span>
                  <select
                    className="bg-transparent font-medium text-white/75 outline-none"
                    value={expectationFilter}
                    onChange={(event) => setExpectationFilter(event.target.value as ExpectationFilter)}
                    aria-label="기대도 필터"
                  >
                    <option value="all" className="bg-slate-950">전체</option>
                    <option value="ordinary" className="bg-slate-950">평범</option>
                    <option value="confident" className="bg-slate-950">확신</option>
                  </select>
                </label>
                <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2">
                  <span className="text-white/35">방문</span>
                  <select
                    className="bg-transparent font-medium text-white/75 outline-none"
                    value={visitFilter}
                    onChange={(event) => setVisitFilter(event.target.value as VisitFilter)}
                    aria-label="방문 여부 필터"
                  >
                    <option value="all" className="bg-slate-950">전체</option>
                    <option value="unvisited" className="bg-slate-950">미방문</option>
                    <option value="visited" className="bg-slate-950">방문</option>
                  </select>
                </label>
                {keywordFilter ? (
                  <button
                    type="button"
                    onClick={() => void clearKeywordFilter()}
                    className="inline-flex h-8 max-w-[220px] items-center gap-1.5 rounded-lg border border-sky-300/25 bg-sky-300/10 px-2.5 font-medium text-sky-100 transition hover:border-sky-300/45 hover:bg-sky-300/15"
                    title="검색 필터 해제"
                  >
                    <Search size={12} aria-hidden="true" />
                    <span className="truncate">{keywordFilter}</span>
                    <X size={12} aria-hidden="true" />
                  </button>
                ) : null}
                <span className="text-white/35">{displayedPlaces.length}곳</span>
                <button
                  type="button"
                  className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 text-white/55 transition hover:border-white/25 hover:text-white"
                  onClick={() => setDeletedPlacesOpen(true)}
                  title="삭제된 장소 열기"
                  aria-label="삭제된 장소 열기"
                >
                  <ArchiveRestore size={15} aria-hidden="true" />
                  <span className="hidden sm:inline">삭제된 장소</span>
                </button>
                {canResolveMapLink ? (
                  <span className="hidden rounded-full border border-sky-300/20 bg-sky-300/5 px-2.5 py-1 text-sky-100/60 xl:inline">Admin · Google · Kakao · Naver</span>
                ) : null}
              </div>

              {topPanelMode === 'export' ? exportPanel : null}
              {topPanelMode === 'import' ? importPanel : null}
            </div>
          </div>

          {error ? (
            <div className="absolute inset-x-3 top-[152px] z-20 rounded-xl border border-rose-400/30 bg-rose-500/15 px-3 py-2.5 text-sm text-rose-100 backdrop-blur sm:top-[122px] md:inset-x-4">
              {error}
            </div>
          ) : null}

          <div className="h-[620px] pt-[164px] sm:pt-[134px] lg:h-full lg:min-h-[780px]">
            <TravelMapBoard
              places={displayedPlaces}
              center={center}
              selectedPlaceId={selectedPlaceId}
              selectedPlaceIds={selectedPlaceIds}
              draftPosition={draftPosition}
              onMarkerClick={handleMarkerClick}
              onMarkerLongPress={handleMarkerLongPress}
              onMapPick={handleMapPick}
              onBoundsChange={handleBoundsChange}
              onRefresh={handleRefreshPlaces}
            />
          </div>
        </main>

        {editorMode ? (
          <aside className="order-2 min-h-0 overflow-hidden rounded-[1.35rem] border border-white/10 bg-slate-950/96 shadow-[0_24px_54px_rgba(0,0,0,0.32)] lg:order-none">
            <div className="flex items-center justify-end border-b border-white/10 px-4 py-3">
              <button
                type="button"
                onClick={dismissEditor}
                className="rounded-full border border-white/10 px-3 py-1 text-xs text-white/65 hover:border-white/25 hover:text-white"
              >
                닫기
              </button>
            </div>
            <div className="max-h-none overflow-y-auto px-4 pb-4 lg:max-h-[calc(100vh-160px)]">
              {placeEditorPanel}
            </div>
          </aside>
        ) : null}
      </div>

      {footerCourses}

      {isLoading ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/35 backdrop-blur-sm">
          <div className="rounded-full border border-white/10 bg-slate-950/92 px-5 py-3 text-sm text-white/70">
            travel data loading...
          </div>
        </div>
      ) : null}

      {photoViewer ? (
        <ImageGalleryModal
          images={photoViewer.images}
          index={photoViewer.index}
          title={photoViewer.title}
          onIndexChange={(index) => setPhotoViewer((current) => (
            current ? { ...current, index } : current
          ))}
          onClose={() => setPhotoViewer(null)}
        />
      ) : null}

      {deletedPlacesOpen ? (
        <DeletedPlacesModal
          onClose={() => setDeletedPlacesOpen(false)}
          onRestored={handlePlaceRestored}
        />
      ) : null}

      {duplicatePrompt ? (
        <div
          className="fixed inset-0 z-[160] grid place-items-center bg-black/72 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="duplicate-place-title"
        >
          <section className="w-full max-w-md rounded-2xl border border-white/12 bg-[#08111f] p-5 shadow-[0_28px_90px_rgba(0,0,0,.68)]">
            <p className="text-xs font-semibold uppercase tracking-[.18em] text-amber-200/60">중복 장소 확인</p>
            <h2 id="duplicate-place-title" className="mt-2 text-lg font-semibold text-white">
              {duplicatePrompt.existingName}
            </h2>
            <p className="mt-3 text-sm leading-6 text-white/65">
              이미 존재하는 장소입니다. 새로운 장소로 추가하시겠습니까?
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" className="border border-white/10 text-white/70 hover:bg-white/5" onClick={() => setDuplicatePrompt(null)}>
                아니요
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  const { resolved } = duplicatePrompt;
                  setDuplicatePrompt(null);
                  openResolvedCreateEditor(resolved);
                }}
              >
                예, 새 장소로 추가
              </Button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
