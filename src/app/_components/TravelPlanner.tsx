'use client';

import type {
  ChangeEvent,
  Dispatch,
  SetStateAction,
} from 'react';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MapBounds, MapNavigation, PlaceMarkerMode } from './TravelMapBoard';
import { MapOptions, MapTool } from './MapRemote';
import {
  ArchiveRestore,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Clock3,
  FileText,
  Globe,
  Image as ImageIcon,
  Layers2,
  LoaderCircle,
  LockKeyhole,
  LocateFixed,
  MapPin,
  MapPinPlus,
  MapPinned,
  Compass,
  LogOut,
  Map as MapGlyph,
  Minus,
  Navigation2,
  Pencil,
  Plus,
  Users,
  Plane,
  RefreshCw,
  RotateCcw,
  Scan,
  Search,
  Sparkles,
  Tags,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { DeletedPlacesModal } from './DeletedPlacesModal';
import { ImageGalleryModal, PastedImageConfirmModal } from './ImageGalleryModal';
import { PlacePhotoStrip } from './PlacePhotoStrip';
import { RegionMemoControl } from './RegionMemoControl';
import { usePlaceDiscovery } from './usePlaceDiscovery';
import { useAddressLookup } from './useAddressLookup';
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
  DiscoveryProvider,
  TravelDiscoveredPlace,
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
import { TagEditor } from '@/components/ui/TagEditor';
import { useAuth } from '@/contexts/AuthContext';
import { TRAVEL_PLACE_CATEGORIES } from '@/lib/travelOptions';
import { mapPlaceCategory } from '@/lib/mapPlaceMarker';
import { containsAdminPoint, regionMemoTarget, type RegionSelectionMode } from '@/lib/mapAdminSelection';
import { isCompactMap, MAP_MAX_ZOOM, useCompactMap } from '@/lib/mapViewport';
import { CandidatePreview, type PreviewPlace } from './CandidatePreview';
import './travel-search-dock.css';
import './place-detail-drawer.css';

const TravelMapBoard = dynamic(
  () => import('./TravelMapBoard').then((module) => module.TravelMapBoard),
  {
    ssr: false,
    loading: () => (
      <div className="travel-map-placeholder" role="status" aria-label="지도 불러오는 중">
        <LoaderCircle size={22} className="animate-spin" />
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

function ownPlaceAtCandidate(places: TravelPlaceInterface[], candidate: PreviewPlace, accountId: string) {
  const name = normalizePlaceName(candidate.name) || candidate.name;
  return places.find(place => place.ownerAccountId === accountId
    && (normalizePlaceName(place.name) || place.name) === name
    && Math.hypot((place.latitude - candidate.latitude) * 111_000,
      (place.longitude - candidate.longitude) * 111_000 * Math.cos(candidate.latitude * Math.PI / 180)) <= 50);
}

const REGION_FETCH_TIME_FORMAT = new Intl.DateTimeFormat('ko-KR', {
  dateStyle: 'short',
  timeStyle: 'short',
});

function formatRegionFetchedAt(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : REGION_FETCH_TIME_FORMAT.format(date);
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

function getClipboardImageFiles(data: DataTransfer | null) {
  if (!data) return [];
  const filesFromItems = Array.from(data.items)
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter((file): file is File => Boolean(file));

  if (filesFromItems.length) {
    return filesFromItems;
  }

  return Array.from(data.files).filter((file) =>
    file.type.startsWith('image/'),
  );
}

const DEFAULT_CENTER = {
  latitude: 37.5665,
  longitude: 126.978,
};
const COURSES_ENABLED = false;
const PLACES_PER_PAGE = 8;
const EMPTY_REGION_PLACES: TravelDiscoveredPlace[] = [];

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
  tags: [] as string[],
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
type VisitFilter = 'all' | 'unvisited' | 'visited';
type CategoryFilter = 'all' | TravelPlaceCategory;
type PlaceListScope = { bounds?: MapBounds; keyword?: string };
type PlaceListState = { status: 'loading' | 'ready' } | { status: 'error'; scope: PlaceListScope };
type PlaceDetailState = { placeId: string; status: 'loading' | 'error'; message?: string } | null;

interface TravelPlannerProps {
  ownerFilter: TravelAccountInterface | null;
  onClearOwnerFilter: () => void;
  onFriendsClick: () => void;
  onLogout: () => void;
}

export function TravelPlanner({ ownerFilter, onClearOwnerFilter, onFriendsClick, onLogout }: TravelPlannerProps) {
  const { user } = useAuth();
  const compactMap = useCompactMap();
  const [previewPlace, setPreviewPlace] = useState<PreviewPlace | null>(null);
  const quickSaveInFlight = useRef(false);
  const [quickSaveError, setQuickSaveError] = useState<string | null>(null);
  const [selectedPlaceDetail, setSelectedPlaceDetail] = useState<TravelPlaceInterface | null>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    const workspace = workspaceRef.current;
    if (!compactMap || !viewport || !workspace) return;
    const fitKeyboard = () => {
      if (viewport.scale === 1) workspace.style.setProperty('--map-visual-height', `${viewport.height}px`);
    };
    fitKeyboard();
    viewport.addEventListener('resize', fitKeyboard);
    return () => {
      viewport.removeEventListener('resize', fitKeyboard);
      workspace.style.removeProperty('--map-visual-height');
    };
  }, [compactMap]);
  const [places, setPlaces] = useState<TravelPlaceInterface[]>([]);
  const [placeListState, setPlaceListState] = useState<PlaceListState>({ status: 'loading' });
  const [courses, setCourses] = useState<TravelCourseInterface[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [editorMode, setEditorMode] = useState<EditorMode>(null);
  const [placeEditActive, setPlaceEditActive] = useState(false);
  const [placeDetailState, setPlaceDetailState] = useState<PlaceDetailState>(null);
  const [topPanelMode, setTopPanelMode] = useState<TopPanelMode>(null);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [visitFilter, setVisitFilter] = useState<VisitFilter>('all');
  const [placesOpen, setPlacesOpen] = useState(Boolean(ownerFilter));
  const [resultsRequested, setResultsRequested] = useState(Boolean(ownerFilter));
  const navigationRef = useRef<MapNavigation | null>(null);
  const [placePage, setPlacePage] = useState(1);
  const [listMode, setListMode] = useState<'saved' | 'discover'>('saved');
  const [discoveryQuery, setDiscoveryQuery] = useState('');
  const discovery = usePlaceDiscovery();
  const [regionPicking, setRegionPicking] = useState(false);
  const [boundaries, setBoundaries] = useState(true);
  const [airportLayer, setAirportLayer] = useState(false);
  const [markerMode, setMarkerMode] = useState<PlaceMarkerMode>('thumbnail');
  const [alternativeMap, setAlternativeMap] = useState(false);
  const [picking, setPicking] = useState(false);
  const [focusZoom, setFocusZoom] = useState<number>();
  const editorRef = useRef<HTMLElement>(null);
  const resultTrackRef = useRef<HTMLDivElement>(null);
  const savedResultScroll = useRef({ left: 0, top: 0 });
  const restoreSavedResultScroll = useRef(false);
  const [resultScroll, setResultScroll] = useState({ previous: false, next: false });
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
  const [placeFormVersion, setPlaceFormVersion] = useState(0);
  const addressLookup = useAddressLookup((address) => setPlaceForm((prev) => ({ ...prev, address })));
  const editorSession = useRef(0);
  const [placePhotoUrls, setPlacePhotoUrls] = useState<string[]>([]);
  const [placeCoverMediaId, setPlaceCoverMediaId] = useState<string | null>(null);
  const [standaloneCoverUrl, setStandaloneCoverUrl] = useState<string | null>(null);
  const [placePhotoMediaIds, setPlacePhotoMediaIds] = useState<string[]>([]);
  const [placeExternalCoverImageUrl, setPlaceExternalCoverImageUrl] =
    useState<string | null>(null);
  const [placeExternalPhotoUrls, setPlaceExternalPhotoUrls] = useState<string[]>([]);
  const [newPlaceFiles, setNewPlaceFiles] = useState<File[]>([]);
  const [pendingPastedPlaceFiles, setPendingPastedPlaceFiles] = useState<File[]>([]);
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
  const readBoundsRef = useRef<(() => MapBounds | undefined) | null>(null);
  const appliedPlaceScope = useRef<PlaceListScope>({});
  const pendingPlaceScope = useRef<PlaceListScope | null>(null);
  const placeListRequest = useRef(0);

  const selectedPlace = selectedPlaceDetail?.id === selectedPlaceId ? selectedPlaceDetail
    : places.find((place) => place.id === selectedPlaceId) ?? null;
  const displayedPlaces = useMemo(() => places.filter((place) => {
    const matchesOwner = !ownerFilter || place.ownerAccountId === ownerFilter.accountId;
    const matchesCategory = categoryFilter === 'all' || place.category === categoryFilter;
    const matchesExpectation = !favoritesOnly || place.expectation === 'confident';
    const matchesVisit = visitFilter === 'all' || (
      visitFilter === 'visited' ? place.reviewCount > 0 : place.reviewCount === 0
    );
    return matchesOwner && matchesCategory && matchesExpectation && matchesVisit;
  }), [places, ownerFilter, categoryFilter, favoritesOnly, visitFilter]);
  // A region narrows the sidebar, not the saved markers available to click on the map.
  const savedRegionPlaces = useMemo(() => {
    const area = discovery.region;
    return area ? displayedPlaces.filter((place) =>
      containsAdminPoint(area.geometry, place.longitude, place.latitude)) : displayedPlaces;
  }, [displayedPlaces, discovery.region]);
  const resolvingBoundary = Boolean(discovery.click && discovery.busy && !discovery.region);
  const savedListBusy = resolvingBoundary || placeListState.status === 'loading';
  const savedListReady = !resolvingBoundary && placeListState.status === 'ready';
  const pageCount = Math.max(1, Math.ceil(savedRegionPlaces.length / PLACES_PER_PAGE));
  const currentPage = Math.min(placePage, pageCount);
  const pagePlaces = savedRegionPlaces.slice((currentPage - 1) * PLACES_PER_PAGE, currentPage * PLACES_PER_PAGE);
  const discoveryMapPlaces = useMemo(() => {
    const candidates = discovery.region ? discovery.regionMapPlaces : discovery.results ?? EMPTY_REGION_PLACES;
    if (categoryFilter === 'all' || discovery.region) return candidates;
    return candidates.filter((place) => mapPlaceCategory(place.primaryType) === categoryFilter);
  }, [categoryFilter, discovery.region, discovery.regionMapPlaces, discovery.results]);
  const discoveryPagePlaces = discovery.region ? discovery.regionPlaces : discoveryMapPlaces;
  const hasPlaceFilters = Boolean(keywordFilter) || categoryFilter !== 'all' || favoritesOnly || visitFilter !== 'all';
  const activeMapFilterCount = Number(categoryFilter !== 'all')
    + Number(listMode === 'saved' && favoritesOnly)
    + Number(listMode === 'saved' && visitFilter !== 'all');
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

  const syncPlacePhotos = (place: TravelPlaceInterface) => {
    const externalCover = getExternalPlaceCoverImageUrl(place);
    const externalPhotos = getExternalPlacePhotoUrls(place);
    const separateCover = place.coverMediaId && !place.photoMediaIds.includes(place.coverMediaId);
    setStandaloneCoverUrl(separateCover ? place.coverImageUrl ?? null : null);
    const galleryPhotoUrls = uniqueImageUrls(place.photoUrls, externalPhotos);
    setPlacePhotoUrls(externalCover && !galleryPhotoUrls.includes(externalCover)
      ? [...galleryPhotoUrls, externalCover] : galleryPhotoUrls);
    setPlaceCoverMediaId(place.coverMediaId ?? null);
    setPlacePhotoMediaIds(place.photoMediaIds);
    setPlaceExternalCoverImageUrl(externalCover);
    setPlaceExternalPhotoUrls(externalPhotos);
    setNewPlaceFiles([]);
  };

  const syncPlaceForm = (
    place: TravelPlaceInterface | null,
    coords?: { latitude: number; longitude: number } | null,
  ) => {
    setPlaceFormVersion((version) => version + 1);
    if (!place) {
      setStandaloneCoverUrl(null);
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
      tags: place.tags,
      visibility: place.visibility ?? 'public',
    });
    syncPlacePhotos(place);
  };

  const refreshPlaceList = async (requestedScope: PlaceListScope) => {
    // Even while the polygon is resolving, a viewport-only list cannot give a region total.
    const scope = (discovery.region || resolvingBoundary) && requestedScope.bounds
      ? { keyword: requestedScope.keyword } : requestedScope;
    const request = ++placeListRequest.current;
    pendingPlaceScope.current = scope;
    setPlaceListState({ status: 'loading' });
    try {
      const list = await getTravelPlaces(scope.bounds, scope.keyword);
      if (request !== placeListRequest.current) return null;
      appliedPlaceScope.current = scope;
      setKeywordFilter(scope.keyword ?? null);
      setPlaces(list);
      setPlaceListState({ status: 'ready' });
      return list;
    } catch (reason) {
      if (request !== placeListRequest.current) return null;
      setPlaceListState({ status: 'error', scope });
      throw reason;
    } finally {
      if (request === placeListRequest.current) pendingPlaceScope.current = null;
    }
  };

  const reloadSavedPlaces = (scope: PlaceListScope) => {
    // Standalone list reads report failures and offer a scoped retry in the sidebar.
    void refreshPlaceList(scope).catch(() => undefined);
  };

  const loadTravelData = async (
    preferredPlaceId?: string | null,
    preferredCourseId?: string,
    scope = pendingPlaceScope.current ?? appliedPlaceScope.current,
  ) => {
    setIsLoading(true);
    setError(null);

    const session = editorSession.current;
    try {
      if (!(await refreshPlaceList(scope))) return;
      const request = placeListRequest.current;

      const nextPlaceId = preferredPlaceId === null
        ? null
        : preferredPlaceId ?? selectedPlaceId ?? null;
      if (nextPlaceId) {
        const detail = await getTravelPlace(nextPlaceId);
        if (request !== placeListRequest.current || session !== editorSession.current) return;
        setSelectedPlaceDetail(detail);
        setPlaces((prev) =>
          prev.map((place) => (place.id === detail.id ? detail : place)),
        );
        setSelectedPlaceId(detail.id);
        if (editorMode === 'edit' && !placeEditActive) {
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

    if (!COURSES_ENABLED) return;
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

  const handleRefreshPlaces = (scopeMode: 'viewport' | 'accessible' = 'viewport') => {
    setResultsRequested(true);
    setPlacesOpen(true);
    setListMode('saved');
    setPlacePage(1);
    if (listMode !== 'saved') void discovery.switchRegionMode('saved');
    const scope = keywordFilter
      ? { keyword: keywordFilter }
      : scopeMode === 'accessible' ? {} : { bounds: readBoundsRef.current?.() };
    void loadTravelData(undefined, undefined, scope);
  };

  useEffect(() => {
    // Initial remote data synchronization.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadTravelData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canReplacePhotoDraft = () => {
    if (isSaving) {
      setError('장소 저장이 끝난 뒤 다른 장소를 열 수 있습니다.');
      return false;
    }
    if (!newPlaceFiles.length && !pendingPastedPlaceFiles.length) return true;
    return window.confirm('아직 저장하지 않은 사진이 있습니다. 사진 초안을 버릴까요?');
  };

  const openCreateEditor = (coords: { latitude: number; longitude: number }) => {
    if (isCompactMap()) return false;
    if (!canReplacePhotoDraft()) return false;
    setPreviewPlace(null);
    editorSession.current++;
    setPicking(false);
    setSelectedPlaceId(null);
    setDraftPosition(coords);
    setEditorMode('create');
    setPlaceEditActive(true);
    setPlaceDetailState(null);
    setPendingPastedPlaceFiles([]);
    setReviewComposerOpen(false);
    syncPlaceForm(null, coords);
    void addressLookup.lookup(coords.latitude, coords.longitude);
    return true;
  };

  const openResolvedCreateEditor = (resolved: PreviewPlace) => {
    const stored = isCompactMap() && user ? ownPlaceAtCandidate(places, resolved, user.id) : undefined;
    if (stored) { void openEditEditor(stored.id); return true; }
    if (!canReplacePhotoDraft()) return false;
    editorSession.current++;
    addressLookup.reset();
    if (isCompactMap()) {
      setEditorMode(null);
      setPlaceEditActive(false);
      setSelectedPlaceId(null);
      setPendingPastedPlaceFiles([]);
      setNewPlaceFiles([]);
      setDraftPosition(null);
      setPicking(false);
      setCenter({ latitude: resolved.latitude, longitude: resolved.longitude });
      setFocusZoom(MAP_MAX_ZOOM);
      setPreviewPlace(resolved);
      setQuickSaveError(null);
      return true;
    }
    setPreviewPlace(null);
    setPlaceFormVersion((version) => version + 1);
    const coords = {
      latitude: resolved.latitude,
      longitude: resolved.longitude,
    };
    setCenter(coords);
    setFocusZoom(16);
    setPicking(false);
    setSelectedPlaceId(null);
    setDraftPosition(coords);
    setEditorMode('create');
    setPlaceEditActive(true);
    setPlaceDetailState(null);
    setPendingPastedPlaceFiles([]);
    setReviewComposerOpen(false);
    setPlaceForm({
      ...DEFAULT_PLACE_FORM,
      name: resolved.name,
      latitude: coords.latitude.toFixed(6),
      longitude: coords.longitude.toFixed(6),
      address: resolved.address ?? '',
      openingHours: resolved.openingHours ?? '',
      category: mapPlaceCategory(resolved.primaryType),
    });
    if (!resolved.address?.trim()) void addressLookup.lookup(coords.latitude, coords.longitude);
    setStandaloneCoverUrl(null);
    setPlacePhotoUrls(resolved.coverImageUrl ? [resolved.coverImageUrl] : []);
    setPlaceCoverMediaId(null);
    setPlacePhotoMediaIds([]);
    setPlaceExternalCoverImageUrl(resolved.coverImageUrl ?? null);
    setPlaceExternalPhotoUrls(resolved.coverImageUrl ? [resolved.coverImageUrl] : []);
    setNewPlaceFiles([]);
    return true;
  };

  const openEditEditor = async (placeId: string) => {
    if (!canReplacePhotoDraft()) return false;
    setPreviewPlace(null);
    const session = ++editorSession.current;
    addressLookup.reset();
    setPicking(false);
    setDraftPosition(null);
    setEditorMode('edit');
    setPlaceEditActive(false);
    setPlaceDetailState({ placeId, status: 'loading' });
    setError(null);
    setPendingPastedPlaceFiles([]);
    setReviewComposerOpen(false);
    setSelectedPlaceId(placeId);
    try {
      const detail = await getTravelPlace(placeId);
      if (session !== editorSession.current) return false;
      setSelectedPlaceDetail(detail);
      setPlaces((prev) =>
        prev.map((place) => (place.id === detail.id ? detail : place)),
      );
      syncPlaceForm(detail);
      setPlaceDetailState(null);
      setCenter({
        latitude: detail.latitude,
        longitude: detail.longitude,
      });
      setFocusZoom(15);
      return true;
    } catch (loadError) {
      if (session !== editorSession.current) return false;
      const message = loadError instanceof Error
        ? loadError.message
        : '장소 정보를 불러오지 못했습니다.';
      setPlaceDetailState({ placeId, status: 'error', message });
      setError(message);
      return false;
    }
  };

  const dismissEditor = (force = false) => {
    if (!force && !canReplacePhotoDraft()) return false;
    setPreviewPlace(null);
    discovery.clearRegionPlaceSelection();
    setSelectedPlaceDetail(null);
    editorSession.current++;
    addressLookup.reset();
    setEditorMode(null);
    setPlaceEditActive(false);
    setPlaceDetailState(null);
    setDraftPosition(null);
    setSelectedPlaceId(null);
    setReviewForm(DEFAULT_REVIEW_FORM);
    setReviewFiles([]);
    setReviewComposerOpen(false);
    setNewPlaceFiles([]);
    setPendingPastedPlaceFiles([]);
    setDuplicatePrompt(null);
    return true;
  };

  const saveCandidate = async (visibility: TravelVisibility) => {
    const candidate = previewPlace;
    if (!candidate || !user || isSaving || quickSaveInFlight.current) return;
    quickSaveInFlight.current = true;
    const session = editorSession.current;
    setIsSaving(true);
    setQuickSaveError(null);
    try {
      // A fresh lookup also resolves an earlier POST whose response never reached the phone.
      const matches = await getTravelPlaces(undefined, candidate.name);
      if (session !== editorSession.current) return;
      const existing = ownPlaceAtCandidate(matches, candidate, user.id);
      const photo = candidate.coverImageUrl || candidate.thumbnailUrl;
      const saved = existing ?? await createTravelPlace({
        name: candidate.name, latitude: candidate.latitude, longitude: candidate.longitude,
        category: mapPlaceCategory(candidate.primaryType), address: candidate.address || undefined,
        openingHours: candidate.openingHours || undefined, expectation: 'ordinary', visibility,
        coverImageUrl: photo || null, photoUrls: photo ? [photo] : [], photoMediaIds: [], tags: [],
      });
      if (session !== editorSession.current) return;
      setPreviewPlace(null);
      setSelectedPlaceDetail(saved);
      setSelectedPlaceId(saved.id);
      setEditorMode('edit');
      setPlaceEditActive(false);
      setPlaceDetailState(null);
      syncPlaceForm(saved);
      const scope = pendingPlaceScope.current ?? appliedPlaceScope.current;
      if (scope.bounds || scope.keyword) reloadSavedPlaces(scope);
      else setPlaces(current => [saved, ...current.filter(p => p.id !== saved.id)]);
    } catch (reason) {
      if (session === editorSession.current) setQuickSaveError(reason instanceof Error ? reason.message : '장소를 저장하지 못했습니다.');
    } finally {
      quickSaveInFlight.current = false;
      setIsSaving(false);
    }
  };

  const handleMapPick = (coords: { latitude: number; longitude: number }) => {
    if (isCompactMap()) return;
    setFocusZoom(undefined);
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

  const handleSavedResultClick = (placeId: string) => {
    const track = resultTrackRef.current;
    if (track) savedResultScroll.current = { left: track.scrollLeft, top: track.scrollTop };
    restoreSavedResultScroll.current = true;
    handleMarkerClick(placeId);
  };

  const handleMarkerLongPress = (placeId: string) => {
    setMultiSelectMode(true);
    setSelectedPlaceIds((prev) =>
      prev.includes(placeId) ? prev : [...prev, placeId],
    );
  };

  const handleLookup = async () => {
    if (isResolving || isSaving) return;
    if (!lookupQuery.trim()) {
      if (!keywordFilter) {
        handleRefreshPlaces(compactMap ? 'accessible' : 'viewport');
        return;
      }
      setResultsRequested(true);
      setPlacesOpen(true);
      setListMode('saved');
      if (listMode !== 'saved') void discovery.switchRegionMode('saved');
      await clearKeywordFilter();
      return;
    }

    setResultsRequested(true);
    setPlacesOpen(true);
    setListMode('saved');
    if (listMode !== 'saved') void discovery.switchRegionMode('saved');

    const trimmed = lookupQuery.trim();

    // ── Map link detection ──
    if (isSupportedMapLink(trimmed)) {
      if (!canResolveMapLink) {
        setError('지도 링크 가져오기는 admin 권한부터 사용할 수 있습니다.');
        return;
      }
      setIsResolving(true);
      setError(null);
      try {
        const resolved = await resolveTravelMapLink(trimmed);
        const coords = { latitude: resolved.latitude, longitude: resolved.longitude };
        setCenter(coords);
        setLookupQuery(resolved.name);

        // Refresh places to check against latest data
        const freshPlaces = await refreshPlaceList({});
        if (!freshPlaces) return;
        setPlacePage(1);

        // Duplicate check: 50m radius (coordinates only, name can differ)
        const duplicate = isCompactMap() && user ? ownPlaceAtCandidate(freshPlaces, resolved, user.id) : freshPlaces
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
          if (opened && !isCompactMap()) {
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
    const parts = trimmed.split(',').map((part) => part.trim());

    if (parts.length === 2 && parts.every((part) => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(part))) {
      const coords = {
        latitude: Number(parts[0]),
        longitude: Number(parts[1]),
      };
      if (Math.abs(coords.latitude) > 90 || Math.abs(coords.longitude) > 180) {
        setError('위도 또는 경도 범위를 확인하세요.');
        return;
      }
      if (keywordFilter) await clearKeywordFilter(true);
      setError(null);
      setCenter(coords);
      setFocusZoom(15);
      return;
    }

    // ── Text filter across every accessible registered place ──
    setIsResolving(true);
    setError(null);
    try {
      const matches = await refreshPlaceList({ keyword: trimmed });
      if (!matches) return;
      setPlacePage(1);
      if (selectedPlaceId && !matches.some((place) => place.id === selectedPlaceId)) {
        setSelectedPlaceId(null);
        setEditorMode(null);
        setDraftPosition(null);
      }
      const firstMatch = matches.find((place) =>
        (!ownerFilter || place.ownerAccountId === ownerFilter.accountId)
        && (!discovery.region || containsAdminPoint(discovery.region.geometry, place.longitude, place.latitude)));
      if (firstMatch) {
        setCenter({
          latitude: firstMatch.latitude,
          longitude: firstMatch.longitude,
        });
        setFocusZoom(undefined);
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

  const clearKeywordFilter = async (worldwide = false) => {
    setLookupQuery('');
    setIsResolving(true);
    setError(null);
    try {
      if (!(await refreshPlaceList({ bounds: worldwide || compactMap ? undefined : readBoundsRef.current?.() }))) return;
      setPlacePage(1);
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

  const handleDiscoverySearch = () => {
    if (discovery.busy || discoveryQuery.trim().length < 2) return;
    setResultsRequested(true);
    setPlacesOpen(true);
    void discovery.search(discoveryQuery);
  };

  const handleSearchFocus = () => {
    if (!compactMap || placesOpen) return;
    setResultsRequested(true);
    setPlacesOpen(true);
    navigationRef.current?.zoomForMobileSearch();
  };

  const updateResultScroll = useCallback(() => {
    const track = resultTrackRef.current;
    if (!track) {
      setResultScroll({ previous: false, next: false });
      return;
    }
    const max = track.scrollWidth - track.clientWidth;
    setResultScroll({
      previous: track.scrollLeft > 2,
      next: max - track.scrollLeft > 2,
    });
  }, []);

  const scrollResults = (direction: -1 | 1) => {
    const track = resultTrackRef.current;
    if (!track) return;
    track.scrollBy({ left: direction * Math.max(track.clientWidth * 0.82, 220), behavior: 'smooth' });
  };

  useEffect(() => {
    const track = resultTrackRef.current;
    if (!track || !placesOpen) return;
    const frame = requestAnimationFrame(updateResultScroll);
    const observer = new ResizeObserver(updateResultScroll);
    observer.observe(track);
    track.addEventListener('scroll', updateResultScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      track.removeEventListener('scroll', updateResultScroll);
    };
  }, [placesOpen, listMode, currentPage, discovery.regionPage, pagePlaces.length, discoveryPagePlaces.length, updateResultScroll]);

  useEffect(() => {
    resultTrackRef.current?.scrollTo({ left: 0, top: 0 });
  }, [listMode, currentPage, discovery.regionPage, categoryFilter, favoritesOnly, visitFilter]);

  useEffect(() => {
    if (!placesOpen || editorMode || previewPlace || !restoreSavedResultScroll.current) return;
    restoreSavedResultScroll.current = false;
    const frame = requestAnimationFrame(() => resultTrackRef.current?.scrollTo(savedResultScroll.current));
    return () => cancelAnimationFrame(frame);
  }, [placesOpen, editorMode, previewPlace]);

  const followRegionViewport = Boolean(discovery.click && placesOpen && listMode === 'discover' && !editorMode && !previewPlace && !picking && !regionPicking);
  const { cancelViewportRefresh } = discovery;
  useEffect(() => {
    if (!followRegionViewport) cancelViewportRefresh();
  }, [followRegionViewport, cancelViewportRefresh]);

  const selectListMode = (mode: RegionSelectionMode) => {
    if (mode === listMode) return;
    setListMode(mode);
    setRegionPicking(false);
    setPlacePage(1);
    if (mode === 'discover') {
      setFavoritesOnly(false);
      setVisitFilter('all');
    }
    if (mode === 'discover' && discovery.click) {
      setResultsRequested(true);
      setPlacesOpen(true);
    }
    void discovery.switchRegionMode(mode);
  };

  const changeCategoryFilter = (category: CategoryFilter) => {
    setCategoryFilter(category);
    setPlacePage(1);
    discovery.changeRegionCategory(category);
  };

  const resetMapFilters = () => {
    changeCategoryFilter('all');
    setFavoritesOnly(false);
    setVisitFilter('all');
    setPlacePage(1);
  };

  const handleRegionPick = (coords: { latitude: number; longitude: number }, zoom: number, bounds: MapBounds, mode: RegionSelectionMode) => {
    setRegionPicking(false);
    setPicking(false);
    if (mode === 'discover') {
      setFavoritesOnly(false);
      setVisitFilter('all');
      setResultsRequested(true);
      setPlacesOpen(true);
    }
    setListMode(mode);
    setPlacePage(1);
    // "이 지역 검색" may have loaded only the viewport, which can cut across a district.
    const source = pendingPlaceScope.current ?? appliedPlaceScope.current;
    if (source.bounds) {
      reloadSavedPlaces({ keyword: source.keyword });
    }
    void discovery.selectRegion({ ...coords, zoom, bounds }, mode);
  };

  useEffect(() => {
    if (!regionPicking) return;
    const cancelSelection = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRegionPicking(false);
    };
    window.addEventListener('keydown', cancelSelection);
    return () => window.removeEventListener('keydown', cancelSelection);
  }, [regionPicking]);

  useEffect(() => {
    if (editorMode) editorRef.current?.focus();
  }, [editorMode]);

  const uploadImageFiles = async (files: File[], folder: string) => {
    if (!files.length) {
      return [];
    }
    return uploadTravelFiles(files, folder);
  };

  const appendClipboardImages = (
    event: Pick<ClipboardEvent, 'clipboardData' | 'preventDefault'>,
    setFiles: Dispatch<SetStateAction<File[]>>,
  ) => {
    const imageFiles = getClipboardImageFiles(event.clipboardData);
    if (!imageFiles.length) {
      return;
    }

    event.preventDefault();
    setFiles((prev) => [...prev, ...imageFiles]);
    setError(null);
  };

  useEffect(() => {
    const canAddPlacePhotos = editorMode === 'create' || (
      editorMode === 'edit' && canManageSelectedPlace && !placeDetailState
    );
    if (!canAddPlacePhotos || isSaving) return;
    const previewPastedImages = (event: ClipboardEvent) => {
      if (event.defaultPrevented || document.querySelector('[aria-modal="true"], dialog[open]')) return;
      const imageFiles = getClipboardImageFiles(event.clipboardData);
      if (!imageFiles.length) return;
      event.preventDefault();
      setPendingPastedPlaceFiles(imageFiles);
      setError(null);
    };
    document.addEventListener('paste', previewPastedImages);
    return () => document.removeEventListener('paste', previewPastedImages);
  }, [canManageSelectedPlace, editorMode, isSaving, placeDetailState]);

  const startPlaceEdit = () => {
    if (!selectedPlace || !canManageSelectedPlace || placeDetailState) return;
    syncPlaceForm(selectedPlace);
    setPlaceEditActive(true);
  };

  const cancelPlaceDraft = () => {
    setPendingPastedPlaceFiles([]);
    if (editorMode === 'create') {
      dismissEditor(true);
      return;
    }
    if (selectedPlace) syncPlaceForm(selectedPlace);
    setPlaceEditActive(false);
    setError(null);
  };

  const confirmPastedPlaceFiles = () => {
    if (!pendingPastedPlaceFiles.length || placeDetailState) return;
    if (editorMode === 'edit' && selectedPlace && !placeEditActive) {
      syncPlaceForm(selectedPlace);
      setPlaceEditActive(true);
    }
    setNewPlaceFiles((current) => [...current, ...pendingPastedPlaceFiles]);
    setPendingPastedPlaceFiles([]);
  };

  const addFilesToPlaceDraft = (files: File[]) => {
    if (!files.length || placeDetailState) return;
    if (editorMode === 'edit' && selectedPlace && !placeEditActive) {
      syncPlaceForm(selectedPlace);
      setPlaceEditActive(true);
    }
    setNewPlaceFiles((current) => [...current, ...files]);
    setError(null);
  };

  const removePlacePhoto = (photoIndex: number) => {
    if (standaloneCoverUrl && photoIndex === 0) {
      setStandaloneCoverUrl(null);
      setPlaceCoverMediaId(placePhotoMediaIds[0] ?? null);
      if (!placePhotoMediaIds.length && !placeExternalCoverImageUrl) setPlaceExternalCoverImageUrl(placeExternalPhotoUrls[0] ?? null);
      return;
    }
    if (standaloneCoverUrl) photoIndex -= 1;
    const removedMediaId = placePhotoMediaIds[photoIndex];
    const removedExternalUrl =
      photoIndex >= placePhotoMediaIds.length
        ? placePhotoUrls[photoIndex]
        : undefined;
    const nextMediaIds = removedMediaId
      ? placePhotoMediaIds.filter((_, index) => index !== photoIndex)
      : placePhotoMediaIds;
    const nextExternalUrls = removedExternalUrl
      ? placeExternalPhotoUrls.filter((url) => url !== removedExternalUrl)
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
    if (editorMode === 'create' && isCompactMap()) return;
    if (isSaving) return;
    const saveSession = editorSession.current;
    const saveMode = editorMode;
    const savePlaceId = selectedPlaceId;
    setIsSaving(true);
    setError(null);

    try {
      const uploadedFiles = await uploadImageFiles(newPlaceFiles, 'places');
      if (uploadedFiles.length !== newPlaceFiles.length) {
        throw new Error('선택한 사진을 모두 업로드하지 못했습니다. 사진 초안은 그대로 유지됩니다.');
      }
      if (saveSession !== editorSession.current) {
        throw new Error('장소가 전환되어 저장을 중단했습니다. 원래 장소를 다시 열어 확인해 주세요.');
      }
      const uploadedMediaIds = uploadedFiles.map((file) => file.id);
      const mergedPhotoMediaIds = [...placePhotoMediaIds, ...uploadedMediaIds];
      if (uploadedFiles.length) {
        setPlacePhotoMediaIds(mergedPhotoMediaIds);
        setPlacePhotoUrls((current) => [
          ...current.slice(0, placePhotoMediaIds.length),
          ...uploadedFiles.map((file) => file.url),
          ...current.slice(placePhotoMediaIds.length),
        ]);
        setNewPlaceFiles([]);
      }
      const coverMediaId =
        placeCoverMediaId ??
        (!placeExternalCoverImageUrl ? mergedPhotoMediaIds[0] : null) ??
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
        tags: placeForm.tags,
        visibility: placeForm.visibility,
        coverMediaId,
        photoMediaIds: mergedPhotoMediaIds,
        coverImageUrl: placeExternalCoverImageUrl,
        photoUrls: placeExternalPhotoUrls,
      };

      const place =
        saveMode === 'edit' && savePlaceId
          ? await updateTravelPlace(savePlaceId, payload)
          : await createTravelPlace(payload);

      if (saveSession !== editorSession.current) return;

      syncPlacePhotos(place);
      setSelectedPlaceDetail(place);
      setSelectedPlaceId(place.id);
      setEditorMode('edit');
      setPlaceEditActive(false);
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
      dismissEditor(true);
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
    if (keywordFilter) {
      void loadTravelData();
      return;
    }
    const bounds = appliedPlaceScope.current.bounds;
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
    <div className="place-detail-panel">
      {editorMode === 'create' || (editorMode === 'edit' && placeEditActive && canManageSelectedPlace) ? (
        <fieldset className="place-detail-form" disabled={isSaving}>
          <div className="place-detail-media">
            <PlacePhotoStrip
              key={`${selectedPlaceId ?? 'new'}-draft`}
              existingUrls={standaloneCoverUrl ? [standaloneCoverUrl, ...placePhotoUrls] : placePhotoUrls}
              files={newPlaceFiles}
              placeName={placeForm.name}
              editable
              disabled={isSaving}
              onFilesAdd={addFilesToPlaceDraft}
              onExistingRemove={removePlacePhoto}
              onFileRemove={(fileIndex) => {
                setNewPlaceFiles((current) => current.filter((_, index) => index !== fileIndex));
              }}
              onOpen={(images, index) => setPhotoViewer({
                images,
                index,
                title: placeForm.name || '장소 사진',
              })}
            />
          </div>

          <div className="place-detail-form__fields">
            <label className="is-wide">
              <span>장소명</span>
              <input aria-label="장소명" value={placeForm.name} onChange={(event) => setPlaceForm((prev) => ({ ...prev, name: event.target.value }))} />
            </label>

            <label className="is-wide">
              <span>카테고리</span>
              <select aria-label="카테고리" value={placeForm.category} onChange={(event) => setPlaceForm((prev) => ({ ...prev, category: event.target.value as TravelPlaceCategory }))}>
                {TRAVEL_PLACE_CATEGORIES.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}
              </select>
            </label>

            <div className="place-detail-bookmark-control">
              <button
                type="button"
                className={placeForm.expectation === 'confident' ? 'is-active' : undefined}
                aria-label="북마크"
                title="북마크"
                aria-pressed={placeForm.expectation === 'confident'}
                onClick={() => setPlaceForm((prev) => ({
                  ...prev,
                  expectation: prev.expectation === 'confident' ? 'ordinary' : 'confident',
                }))}
              >
                <Bookmark size={19} fill={placeForm.expectation === 'confident' ? 'currentColor' : 'none'} aria-hidden="true" />
              </button>
            </div>

            <label>
              <span>공개 범위</span>
              <select aria-label="공개 범위" value={placeForm.visibility} onChange={(event) => setPlaceForm((prev) => ({ ...prev, visibility: event.target.value as TravelVisibility }))}>
                <option value="public">공개</option>
                <option value="private">비공개</option>
              </select>
            </label>

            <div className="is-wide place-detail-address">
              <label htmlFor="place-street-address">주소</label>
              <div>
                <input id="place-street-address" aria-label="주소" value={placeForm.address} onChange={(event) => { addressLookup.reset(); setPlaceForm((prev) => ({ ...prev, address: event.target.value })); }} />
                {!placeForm.address.trim() ? (
                  <button type="button" aria-label="좌표로 주소 찾기" title="좌표로 주소 찾기" disabled={addressLookup.status === 'loading'} onClick={() => void addressLookup.lookup(Number(placeForm.latitude), Number(placeForm.longitude))}>
                    {addressLookup.status === 'loading' ? <LoaderCircle size={16} className="animate-spin" /> : <LocateFixed size={16} />}
                  </button>
                ) : null}
              </div>
              {addressLookup.status !== 'idle' ? <small role="status">{{ loading: '주소 조회 중', found: '좌표 기준 주소', empty: '주소를 찾을 수 없습니다.', error: '주소 조회에 실패했습니다.' }[addressLookup.status]}{addressLookup.status === 'found' ? <> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></> : null}</small> : null}
            </div>

            <label className="is-wide">
              <span>운영시간</span>
              <textarea aria-label="운영시간" value={placeForm.openingHours} onChange={(event) => setPlaceForm((prev) => ({ ...prev, openingHours: event.target.value }))} />
            </label>
            <label className="is-wide">
              <span>설명</span>
              <textarea aria-label="설명" value={placeForm.description} onChange={(event) => setPlaceForm((prev) => ({ ...prev, description: event.target.value }))} />
            </label>
            <label className="is-wide">
              <span>특이사항</span>
              <textarea aria-label="특이사항" value={placeForm.specialNotes} onChange={(event) => setPlaceForm((prev) => ({ ...prev, specialNotes: event.target.value }))} />
            </label>
            <div className="is-wide">
              <TagEditor key={placeFormVersion} tags={placeForm.tags} onChange={(tags) => setPlaceForm((prev) => ({ ...prev, tags }))} />
            </div>
          </div>

          <div className="place-detail-actions">
            <Button variant="secondary" onClick={cancelPlaceDraft} disabled={isSaving}>취소</Button>
            <Button onClick={() => void handlePlaceSubmit()} disabled={isSaving || addressLookup.status === 'loading'}>
              {editorMode === 'edit' ? '수정' : '저장'}
            </Button>
          </div>
        </fieldset>
      ) : selectedPlace ? (
        <article className="place-detail-read">
          <div className="place-detail-media">
            <PlacePhotoStrip
              key={`${selectedPlace.id}-read`}
              existingUrls={getPlaceGalleryImages(selectedPlace)}
              placeName={selectedPlace.name}
              canAdd={canManageSelectedPlace && !placeDetailState}
              disabled={isSaving}
              onFilesAdd={addFilesToPlaceDraft}
              onOpen={(images, index) => setPhotoViewer({ images, index, title: selectedPlace.name })}
            />
          </div>
          {placeDetailState?.placeId === selectedPlace.id ? (
            <div className={`place-detail-load-state is-${placeDetailState.status}`} role={placeDetailState.status === 'error' ? 'alert' : 'status'}>
              <span>{placeDetailState.status === 'loading' ? '장소 상세 불러오는 중' : (placeDetailState.message || '장소 상세를 불러오지 못했습니다.')}</span>
              {placeDetailState.status === 'error' ? (
                <button type="button" onClick={() => void openEditEditor(selectedPlace.id)}>다시 시도</button>
              ) : <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />}
            </div>
          ) : null}
          <div className="place-detail-read__content">
            <div className="place-detail-title-row">
              <h2>{selectedPlace.name}</h2>
              {canManageSelectedPlace && !placeDetailState ? (
                <button type="button" onClick={startPlaceEdit} aria-label="장소 수정" title="장소 수정">
                  <Pencil size={17} aria-hidden="true" />
                </button>
              ) : null}
            </div>
            {getPlaceOwner(selectedPlace) !== '나' ? (
              <p className="place-detail-owner"><UserRound size={14} aria-hidden="true" />{getPlaceOwner(selectedPlace)}</p>
            ) : null}
            <div className="place-detail-chips">
              <span className="place-detail-bookmark-state" aria-label={selectedPlace.expectation === 'confident' ? '북마크됨' : '북마크 안 됨'} title="북마크">
                <Bookmark size={15} fill={selectedPlace.expectation === 'confident' ? 'currentColor' : 'none'} aria-hidden="true" />
              </span>
              <span>{TRAVEL_PLACE_CATEGORIES.find((category) => category.value === selectedPlace.category)?.label ?? '기타'}</span>
              <span>{selectedPlace.visibility === 'private' ? '비공개' : '공개'}</span>
            </div>
            <dl className="place-detail-facts">
              <div><dt className="place-detail-sr-only">주소</dt><dd><MapPin size={18} aria-hidden="true" /><span>{selectedPlace.address || '주소 없음'}</span></dd></div>
              <div><dt className="place-detail-sr-only">운영시간</dt><dd><Clock3 size={18} aria-hidden="true" /><span>{selectedPlace.openingHours || '정보 없음'}</span></dd></div>
              <div><dt className="place-detail-sr-only">설명</dt><dd><FileText size={18} aria-hidden="true" /><span>{selectedPlace.description || '설명 없음'}</span></dd></div>
              <div><dt className="place-detail-sr-only">특이사항</dt><dd><Sparkles size={18} aria-hidden="true" /><span>{selectedPlace.specialNotes || '정보 없음'}</span></dd></div>
            </dl>
            {selectedPlace.tags.length ? <div className="place-detail-tags">{selectedPlace.tags.map((tag) => <span key={tag}>#{tag}</span>)}</div> : null}
          </div>
        </article>
      ) : null}

      {editorMode === 'edit' && selectedPlace ? (
        <div className="space-y-3 border-t border-white/10 pt-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-medium text-white">후기 <span className="text-xs text-white/60">{selectedPlace.reviews.length}</span></h3>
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
        <div className="place-detail-duplicate-cta border-t border-white/10 pt-3">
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
    <>
      <div className="travel-map-filters" aria-label="지도 장소 필터">
        <label className="travel-map-filter-field">
          <Tags size={14} aria-hidden="true" />
          <select aria-label="카테고리 필터" value={categoryFilter} onChange={(event) => changeCategoryFilter(event.target.value as CategoryFilter)}>
            <option value="all">모든 종류</option>
            {TRAVEL_PLACE_CATEGORIES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {listMode === 'saved' && <>
          <button type="button" className="travel-map-filter-toggle" aria-pressed={favoritesOnly}
            aria-label={favoritesOnly ? '북마크 필터 해제' : '북마크만 보기'}
            title={favoritesOnly ? '북마크 필터 해제' : '북마크만 보기'}
            onClick={() => { setFavoritesOnly((active) => !active); setPlacePage(1); }}>
            <Bookmark size={15} fill={favoritesOnly ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
          <label className="travel-map-filter-field">
            <MapPin size={14} aria-hidden="true" />
            <select aria-label="방문 여부 필터" value={visitFilter} onChange={(event) => { setVisitFilter(event.target.value as VisitFilter); setPlacePage(1); }}>
              <option value="all">방문 여부</option><option value="unvisited">미방문</option><option value="visited">방문</option>
            </select>
          </label>
        </>}
        {activeMapFilterCount > 0 && <button type="button" className="travel-filter-reset" onClick={resetMapFilters} title="필터 초기화" aria-label="필터 초기화">
          <RotateCcw size={14} aria-hidden="true" />
        </button>}
      </div>

      <section className={`travel-search-dock${placesOpen ? ' is-expanded' : ''}`} aria-label="장소 검색">
        <div className="travel-search-dock__surface">
          {resultsRequested && <div className="travel-search-results" hidden={!placesOpen}>
      {listMode === 'discover' && discovery.region && (
        <div className={`travel-region-snapshot${discovery.regionSnapshotStale ? ' is-stale' : ''}`}>
          <div className="travel-region-snapshot-status">
            {discovery.regionFetchedAt ? <>
              <small>마지막 업데이트</small>
              <time dateTime={discovery.regionFetchedAt}>{formatRegionFetchedAt(discovery.regionFetchedAt)}</time>
            </> : <span>{discovery.busy ? '추천 목록 조회 중' : '저장된 추천 목록 없음'}</span>}
            {discovery.regionSnapshotStale && <span role="status">저장된 추천 목록입니다. 최신 갱신이 지연되고 있습니다.</span>}
          </div>
          <button type="button" className="travel-region-refresh" onClick={() => void discovery.refreshRegion()}
            disabled={discovery.busy} title="추천 목록 새로고침" aria-label="추천 목록 새로고침">
            {discovery.regionRefreshing ? <LoaderCircle size={14} className="animate-spin" /> : <RefreshCw size={14} aria-hidden="true" />}
          </button>
        </div>
      )}

      {listMode === 'saved' ? (
        <>
          {(ownerFilter || keywordFilter) && (
            <div className="travel-active-filters">
              {ownerFilter && <button type="button" onClick={onClearOwnerFilter} aria-label="친구 필터 해제"><span>{ownerFilter.displayName || ownerFilter.name || ownerFilter.loginId}</span><X size={13} /></button>}
              {keywordFilter && <button type="button" onClick={() => void clearKeywordFilter()} disabled={isResolving} aria-label="검색 필터 해제"><span>{keywordFilter}</span><X size={13} /></button>}
            </div>
          )}
          <div className="travel-result-carousel">
            <button type="button" className="travel-result-scroll is-previous" aria-label="이전 장소 보기" disabled={!resultScroll.previous} onClick={() => scrollResults(-1)}><ChevronLeft size={18} /></button>
          <div ref={resultTrackRef} className="travel-place-list travel-result-track" aria-label="저장한 장소 목록" aria-busy={savedListBusy}>
            {savedListBusy && <p className="travel-list-state" role="status">{resolvingBoundary ? '행정 경계 확인 중' : '저장한 장소를 불러오는 중'}</p>}
            {!savedListBusy && placeListState.status === 'error' && (
              <p className="travel-list-state travel-list-error" role="alert">
                저장한 장소를 불러오지 못했습니다.{' '}
                <button type="button" className="underline" onClick={() => { setError(null); reloadSavedPlaces(placeListState.scope); }}>다시 시도</button>
              </p>
            )}
            {discovery.click && discovery.error && <p className="travel-list-state travel-list-error" role="alert">{discovery.error}</p>}
            {savedListReady && pagePlaces.map((place) => {
              const image = getPlaceImage(place);
              const selected = selectedPlaceId === place.id || selectedPlaceIds.includes(place.id);
              const category = TRAVEL_PLACE_CATEGORIES.find((item) => item.value === place.category)?.label;
              return (
                <button type="button" key={place.id} data-place-id={place.id} onClick={() => handleSavedResultClick(place.id)} className="travel-place-row travel-result-card" aria-pressed={selected}>
                  <span className={`travel-place-thumb travel-result-card__image${image ? '' : ' is-placeholder'}`} style={image ? { backgroundImage: `url(${image})` } : undefined}>
                    {!image && <MapPin size={20} aria-hidden="true" />}
                    {place.expectation === 'confident' && <Bookmark className="travel-result-card__favorite" size={15} fill="currentColor" aria-label="북마크" />}
                  </span>
                  <span className="travel-place-meta">
                    <strong>{place.name}</strong>
                    <small>{[category, place.address || (place.ownerAccountId && place.ownerAccountId !== user?.id ? getPlaceOwner(place) : '')].filter(Boolean).join(' · ')}</small>
                  </span>
                  {place.visibility === 'private' ? <LockKeyhole className="travel-row-end" size={13} aria-label="비공개" /> : <ChevronRight className="travel-row-end" size={15} aria-hidden="true" />}
                </button>
              );
            })}
            {savedListReady && pagePlaces.length === 0 && <p className="travel-list-state">{discovery.region ? '이 행정구역에 조건에 맞는 저장 장소가 없습니다.' : hasPlaceFilters ? '검색 결과가 없습니다.' : '저장된 장소가 없습니다.'}</p>}
          </div>
            <button type="button" className="travel-result-scroll is-next" aria-label="다음 장소 보기" disabled={!resultScroll.next} onClick={() => scrollResults(1)}><ChevronRight size={18} /></button>
          </div>
          <div className="travel-pagination" aria-label="장소 목록 페이지">
            <span aria-live="polite">{savedListReady && `${savedRegionPlaces.length.toLocaleString()}곳`}</span>
            {savedListReady && pageCount > 1 && <div>
              <button type="button" className="travel-icon" title="이전 페이지" aria-label="이전 페이지" disabled={currentPage <= 1} onClick={() => setPlacePage(currentPage - 1)}><ChevronLeft size={16} /></button>
              <span>{currentPage} / {pageCount}</span>
              <button type="button" className="travel-icon" title="다음 페이지" aria-label="다음 페이지" disabled={currentPage >= pageCount} onClick={() => setPlacePage(currentPage + 1)}><ChevronRight size={16} /></button>
            </div>}
          </div>
        </>
      ) : (
        <>
          <div className="travel-result-carousel">
            <button type="button" className="travel-result-scroll is-previous" aria-label="이전 장소 보기" disabled={!resultScroll.previous} onClick={() => scrollResults(-1)}><ChevronLeft size={18} /></button>
          <div ref={resultTrackRef} className="travel-place-list travel-result-track" aria-label={discovery.click ? '지역 추천 목록' : '지도 검색 결과'} aria-busy={discovery.busy}>
            {discovery.click && discovery.busy && <p className="travel-region-loading" role="status"><LoaderCircle size={15} className="animate-spin" />{discovery.region ? '추천 장소 검색 중' : '행정 경계 확인 중'}</p>}
            {discovery.error && <p className="travel-list-state travel-list-error" role="alert">{discovery.error} {discovery.click && <button type="button" className="underline" onClick={() => void (discovery.regionRefreshFailed ? discovery.refreshRegion() : discovery.selectRegion(discovery.click!))}>다시 시도</button>}</p>}
            {discovery.results && discoveryMapPlaces.length === 0 && (
              <p className="travel-list-state" role="status">{!discovery.region ? '검색 결과가 없습니다.'
                : discovery.results.length ? '선택한 카테고리의 추천 장소가 없습니다.' : '이 구역의 추천 장소가 없습니다.'}</p>
            )}
            {discoveryPagePlaces.map((result, index) => {
              const category = TRAVEL_PLACE_CATEGORIES.find((item) => item.value === mapPlaceCategory(result.primaryType))?.label;
              return (
                <button type="button" className="travel-place-row travel-result-card" data-place-id={result.id} key={result.id} aria-pressed={discovery.region ? discovery.regionSelectedPlaceId === result.id : undefined}
                  onClick={() => { if (discovery.region) discovery.showRegionPlace(result); openResolvedCreateEditor(result); }} aria-label={`${result.name} ${compactMap ? '상세' : '등록'}`}>
                  <span className="travel-place-thumb travel-discovery-thumb travel-result-card__image is-placeholder">
                    <MapPin size={18} aria-hidden="true" />
                    {result.thumbnailUrl && (
                      // The provider serves a pre-sized square image directly from its CDN.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={result.thumbnailUrl} src={result.thumbnailUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
                        onError={(event) => { event.currentTarget.hidden = true; }} />
                    )}
                    {discovery.region && <span className="travel-thumb-rank">{discovery.regionStart + index + 1}</span>}
                  </span>
                  <span className="travel-place-meta">
                    <strong>{result.name}</strong>
                    <small>{[category, result.areaName || result.address, result.reviewCount && result.rating ? `★ ${result.rating.toFixed(1)} (${result.reviewCount})` : null].filter(Boolean).join(' · ')}</small>
                  </span>
                  {!compactMap && <MapPinPlus className="travel-row-end" size={17} />}
                </button>
              );
            })}
          </div>
            <button type="button" className="travel-result-scroll is-next" aria-label="다음 장소 보기" disabled={!resultScroll.next} onClick={() => scrollResults(1)}><ChevronRight size={18} /></button>
          </div>
          {discovery.region && discovery.regionPageCount > 1 && (
            <div className="travel-pagination" aria-label="지역 추천 페이지">
              <span>{discovery.regionMapPlaces.length}곳</span>
              <div>
                <button type="button" className="travel-icon" aria-label="이전 추천 페이지" disabled={discovery.regionPage <= 1} onClick={() => discovery.setRegionPage(discovery.regionPage - 1)}><ChevronLeft size={16} /></button>
                <span>{discovery.regionPage} / {discovery.regionPageCount}</span>
                <button type="button" className="travel-icon" aria-label="다음 추천 페이지" disabled={discovery.regionPage >= discovery.regionPageCount} onClick={() => discovery.setRegionPage(discovery.regionPage + 1)}><ChevronRight size={16} /></button>
              </div>
            </div>
          )}
          <div className="travel-pagination travel-discovery-footer">{!discovery.region && (discovery.provider === 'nol'
            ? <a href="https://nol.yanolja.com/" target="_blank" rel="noreferrer">NOL</a>
            : <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>)}
            {discovery.region && <a className="travel-region-credit" href={discovery.region.license.url} target="_blank" rel="noreferrer" title={discovery.region.license.name}>{discovery.region.attribution}</a>}
            {discovery.nextPage?.query === discoveryQuery.trim() && <Button size="sm" variant="secondary" onClick={() => void discovery.loadMore()} disabled={discovery.busy}>더 보기</Button>}
          </div>
        </>
      )}
          </div>}

          <div className="travel-search-dock__controls">
            <div className="travel-search-dock__modes" aria-label="검색 범위">
              <button type="button" aria-label="저장한 장소" title="저장한 장소" aria-pressed={listMode === 'saved'} onClick={() => selectListMode('saved')}><MapPin size={15} /><span>저장한 장소</span></button>
              <button type="button" aria-label="새 장소 찾기" title="새 장소 찾기" aria-pressed={listMode === 'discover'} onClick={() => selectListMode('discover')}><Globe size={15} /><span>새 장소 찾기</span></button>
            </div>
            <form className="travel-search" onSubmit={(event) => { event.preventDefault(); if (listMode === 'saved') void handleLookup(); else handleDiscoverySearch(); }}>
              <Search size={16} aria-hidden="true" />
              {listMode === 'discover' && <select aria-label="장소 검색 출처" value={discovery.provider} onChange={(event) => discovery.changeProvider(event.target.value as DiscoveryProvider)}>
                <option value="nol">NOL</option><option value="photon">OSM</option>
              </select>}
              <input
                aria-label={listMode === 'saved' ? '저장한 장소 검색' : '지도 장소 검색'}
                maxLength={listMode === 'discover' ? 120 : undefined}
                placeholder={listMode === 'discover' ? '장소명 또는 주소' : canResolveMapLink ? '검색어, 좌표 또는 지도 링크' : '검색어 또는 좌표'}
                value={listMode === 'saved' ? lookupQuery : discoveryQuery}
                onChange={(event) => listMode === 'saved' ? setLookupQuery(event.target.value) : setDiscoveryQuery(event.target.value)}
                onFocus={handleSearchFocus}
              />
              <button type="submit" className="travel-icon" title="검색" aria-label="검색" disabled={listMode === 'saved' ? isResolving : discovery.busy || discoveryQuery.trim().length < 2}>
                {((listMode === 'saved' && isResolving) || (listMode === 'discover' && discovery.busy)) ? <LoaderCircle size={16} className="animate-spin" /> : <ChevronRight size={18} />}
              </button>
            </form>
            {resultsRequested && <button type="button" className="travel-icon travel-search-dock__expand"
              title={placesOpen ? '결과 접기' : '결과 펼치기'} aria-label={placesOpen ? '검색 결과 접기' : '검색 결과 펼치기'}
              onClick={() => setPlacesOpen((open) => !open)}>{placesOpen ? <ChevronDown size={17} /> : <ChevronUp size={17} />}</button>}
          </div>
        </div>
      </section>
    </>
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

  const showDetail = Boolean(previewPlace || (editorMode && (!compactMap || editorMode !== 'create')));
  return (
    <div ref={workspaceRef} className={`travel-workspace${compactMap ? ' is-compact' : ''}${placesOpen || showDetail ? ' is-sheet-open' : ''}${showDetail ? ' has-editor' : ''}`}>
      {placeGallery}
      <section className="travel-map-pane" aria-label="여행 지도">
        <TravelMapBoard
          places={displayedPlaces}
          center={center}
          focusZoom={focusZoom}
          selectedPlaceId={selectedPlaceId}
          selectedPlaceIds={selectedPlaceIds}
          draftPosition={draftPosition}
          picking={picking && !compactMap}
          boundaries={boundaries}
          airportLayer={airportLayer}
          onAirportError={() => setError('공항 정보를 불러오지 못했습니다. 공항 표시를 다시 켜 주세요.')}
          regionPicking={regionPicking}
          onRegionPick={handleRegionPick}
          onRegionViewportChange={followRegionViewport
            ? (coords, zoom, bounds) => { void discovery.selectRegion({ ...coords, zoom, bounds, followViewport: true }); }
            : undefined}
          regionGeometry={discovery.region?.geometry ?? null}
          regionPlaces={listMode === 'discover' ? discoveryMapPlaces : EMPTY_REGION_PLACES}
          onRegionPlacePick={(place) => {
            setResultsRequested(true);
            setPlacesOpen(true);
            discovery.showRegionPlace(place);
            openResolvedCreateEditor(place);
            requestAnimationFrame(() => {
              const list = resultTrackRef.current;
              const row = list?.querySelector('[aria-pressed="true"]');
              if (!list || !row) return;
              row.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
            });
          }}
          markerMode={markerMode}
          alternative={alternativeMap}
          onMarkerClick={handleMarkerClick}
          onMarkerLongPress={COURSES_ENABLED ? handleMarkerLongPress : handleMarkerClick}
          onMapPick={handleMapPick}
          onPoiPick={listMode === 'discover' && placesOpen && !discovery.click ? openResolvedCreateEditor : undefined}
          readBoundsRef={readBoundsRef}
          navigationRef={navigationRef}
        />
        {error && <div role="alert" className="travel-map-error"><span>{error}</span><button type="button" className="travel-icon" aria-label="오류 닫기" onClick={() => setError(null)}><X size={16} /></button></div>}
        {COURSES_ENABLED && topPanelMode === 'export' && exportPanel}
        {COURSES_ENABLED && topPanelMode === 'import' && importPanel}
      </section>

      <nav className="map-remote" aria-label="지도 리모컨">
        {discovery.region && (
          <div className="map-region-name">
            <strong title={discovery.region.name}>{discovery.region.name}</strong>
            <button type="button" aria-label="지역 선택 해제" title="지역 선택 해제"
              onClick={() => { discovery.reset(); setPlacePage(1); }}><X size={14} /></button>
          </div>
        )}
        <div className="map-tool-group">
          <MapTool label="현재 위치" onClick={() => navigationRef.current?.locate()}><Navigation2 size={19} /></MapTool>
          <MapTool label="지도 확대" onClick={() => navigationRef.current?.zoom(1)}><Plus size={20} /></MapTool>
          <MapTool label="지도 축소" onClick={() => navigationRef.current?.zoom(-1)}><Minus size={20} /></MapTool>
        </div>
        <div className="map-tool-group">
          {!compactMap && <MapTool label="지도에서 위치 선택" aria-pressed={picking} onClick={() => { setRegionPicking(false); setPicking(!picking); }}><MapPinPlus size={19} /></MapTool>}
          <MapTool label="지도에서 추천 지역 선택" aria-pressed={regionPicking} onClick={() => { setPicking(false); setRegionPicking(!regionPicking); }}><MapPinned size={19} /></MapTool>
          {user?.id && <RegionMemoControl key={user.id} accountSub={user.id} region={regionMemoTarget(discovery.region)} />}
          <MapTool label="친구 열기" onClick={onFriendsClick}><Users size={19} /></MapTool>
        </div>
        <MapOptions>
          <MapTool label="이 지역 검색" disabled={isLoading || isResolving || placeListState.status === 'loading'} onClick={() => handleRefreshPlaces('viewport')}><Scan size={18} /></MapTool>
          <MapTool label="행정 경계" aria-pressed={boundaries} onClick={() => setBoundaries(!boundaries)}><Layers2 size={18} /></MapTool>
          <MapTool label="공항 표시" aria-pressed={airportLayer} onClick={() => setAirportLayer(!airportLayer)}><Plane size={18} /></MapTool>
          <MapTool label="장소 마커 종류 표시" aria-pressed={markerMode === 'category'} onClick={() => setMarkerMode(markerMode === 'thumbnail' ? 'category' : 'thumbnail')}>{markerMode === 'category' ? <Tags size={18} /> : <ImageIcon size={18} />}</MapTool>
          <MapTool label="대체 지도" aria-pressed={alternativeMap} onClick={() => setAlternativeMap(!alternativeMap)}><MapGlyph size={18} /></MapTool>
          <MapTool label="북쪽 정렬" onClick={() => navigationRef.current?.north()}><Compass size={18} /></MapTool>
          <MapTool label="삭제된 장소" onClick={() => setDeletedPlacesOpen(true)}><ArchiveRestore size={18} /></MapTool>
          <MapTool label="로그아웃" onClick={onLogout}><LogOut size={18} /></MapTool>
        </MapOptions>
      </nav>

      {previewPlace && <CandidatePreview key={`${previewPlace.latitude}:${previewPlace.longitude}:${previewPlace.name}`}
        place={previewPlace} saving={isSaving} saveError={quickSaveError} onSave={visibility => void saveCandidate(visibility)} onBack={() => dismissEditor(true)}
        onPhoto={(images, index) => setPhotoViewer({ images, index, title: previewPlace.name })} />}
      {showDetail && !previewPlace && editorMode && (
        <aside className="travel-editor place-detail-drawer" ref={editorRef} tabIndex={-1} aria-label={editorMode === 'create' ? '새 장소' : '장소 상세'}>
          <div className="travel-editor-heading">
            <h2>{editorMode === 'create' ? '새 장소' : placeEditActive ? '장소 수정' : '장소 상세'}</h2>
            {editorMode === 'edit' && selectedPlaceId && canManageSelectedPlace && (
              <button type="button" className="place-detail-heading-action is-danger" aria-label="장소 삭제" title="장소 삭제" onClick={() => void handleDeletePlace()} disabled={isSaving || Boolean(placeDetailState)}><Trash2 size={17} /></button>
            )}
            <button type="button" className="place-detail-heading-action place-detail-close-desktop" aria-label="장소 상세 닫기" title="닫기" onClick={() => dismissEditor()}><X size={19} /></button>
            {editorMode === 'edit' ? (
              <button type="button" className="place-detail-heading-action place-detail-back-mobile" aria-label="장소 상세 뒤로" title="뒤로" onClick={() => dismissEditor()}><ChevronLeft size={20} /></button>
            ) : null}
          </div>
          <div className="travel-editor-body">{placeEditorPanel}</div>
        </aside>
      )}

      {COURSES_ENABLED && footerCourses}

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

      {pendingPastedPlaceFiles.length ? (
        <PastedImageConfirmModal
          files={pendingPastedPlaceFiles}
          onConfirm={confirmPastedPlaceFiles}
          onCancel={() => setPendingPastedPlaceFiles([])}
        />
      ) : null}

      {deletedPlacesOpen ? (
        <DeletedPlacesModal
          onClose={() => setDeletedPlacesOpen(false)}
          onRestored={handlePlaceRestored}
        />
      ) : null}

      {duplicatePrompt && !compactMap ? (
        <div
          className="fixed inset-0 z-[160] grid place-items-center bg-black/72 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="duplicate-place-title"
        >
          <section className="w-full max-w-md rounded-md border border-white/12 bg-[#18232c] p-4 shadow-xl">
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
