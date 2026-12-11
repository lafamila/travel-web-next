'use client';

import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import maplibregl, {
  GeolocateControl,
  Marker,
  type LngLatLike,
  type ExpressionSpecification,
  type FilterSpecification,
  type MapMouseEvent,
  type Map as MapLibreMap,
} from 'maplibre-gl';
import type { TravelDiscoveredPlace, TravelPlaceInterface } from '@/lib/types';
import { createAirportOverlay } from '@/lib/mapAirports';
import { localizeAreaLabels, setKoreanAreaLabels } from '@/lib/mapAreaLabels';
import { applyNightPalette } from '@/lib/mapNightPalette';
import { isCompactMap, MAP_MAX_ZOOM, MOBILE_NEIGHBORHOOD_ZOOM } from '@/lib/mapViewport';
import { selectionAdminLevel, type RegionSelectionMode } from '@/lib/mapAdminSelection';
import {
  buildMarkerOffsets,
  createPlaceMarkerElement,
  type PlaceMarkerMode,
} from '@/lib/mapPlaceMarker';
import { createMapRegionOverlay } from '@/lib/mapRegionOverlay';
import { TRAVEL_PLACE_CATEGORIES } from '@/lib/travelOptions';
import './map-place-markers.css';
import './region-markers.css';

interface FloatingPanelAnchor {
  latitude: number;
  longitude: number;
}

export interface MapBounds {
  swLat: number;
  swLng: number;
  neLat: number;
  neLng: number;
}

type RegionViewportCallback = (
  coords: FloatingPanelAnchor,
  zoom: number,
  bounds: MapBounds,
) => void;

type RegionPickCallback = (
  coords: FloatingPanelAnchor,
  zoom: number,
  bounds: MapBounds,
  mode: RegionSelectionMode,
) => void;

interface RegionViewport {
  coords: FloatingPanelAnchor;
  zoom: number;
  bounds: MapBounds;
}

export type { PlaceMarkerMode } from '@/lib/mapPlaceMarker';

export interface MapNavigation {
  zoom: (direction: 1 | -1) => void;
  locate: () => void;
  north: () => void;
}

interface TravelMapBoardProps {
  places: TravelPlaceInterface[];
  center: FloatingPanelAnchor;
  selectedPlaceId: string | null;
  selectedPlaceIds: string[];
  draftPosition: FloatingPanelAnchor | null;
  onMarkerClick: (placeId: string) => void;
  onMarkerLongPress: (placeId: string) => void;
  onMapPick: (coords: FloatingPanelAnchor) => void;
  onPoiPick?: (place: FloatingPanelAnchor & { name: string; primaryType?: string }) => void;
  picking: boolean;
  regionPicking: boolean;
  onRegionPick: RegionPickCallback;
  onRegionViewportChange?: RegionViewportCallback;
  regionGeometry: GeoJSON.Polygon | GeoJSON.MultiPolygon | null;
  regionPlaces: TravelDiscoveredPlace[];
  regionSelectedPlaceId: string | null;
  onRegionPlacePick: (place: TravelDiscoveredPlace) => void;
  boundaries: boolean;
  airportLayer: boolean;
  onAirportError: () => void;
  markerMode: PlaceMarkerMode;
  alternative: boolean;
  focusZoom?: number;
  readBoundsRef: Ref<() => MapBounds | undefined>;
  navigationRef: Ref<MapNavigation>;
}

const MAP_STYLES = {
  standard: 'https://tiles.openfreemap.org/styles/dark',
  alternative: 'https://tiles.versatiles.org/assets/styles/colorful/style.json',
};
const ADMIN_SOURCE = 'travel-administrative';
const DISCOVERY_POIS = 'travel-discovery-pois';
const ADMIN_LEVEL: ExpressionSpecification = ['to-number', ['get', 'admin_level'], 99];
const ADMIN_BANDS = [
  { id: 'regional', min: 3, max: 4, zoom: 4, width: 1.6, color: '#317b70' },
  { id: 'local', min: 5, max: 6, zoom: 7, width: 1.4, color: '#437c89' },
  { id: 'district', min: 7, max: 8, zoom: 10, width: 1.15, color: '#527481' },
];
const REGION_VIEWPORT_DEBOUNCE_MS = 400;
const REGION_VIEWPORT_PAN_RATIO = 0.4;
const REGION_VIEWPORT_ZOOM_DELTA = 1;
const REGION_CLICK_DELAY_MS = 500;

function regionViewport(map: MapLibreMap): RegionViewport {
  const center = map.getCenter().wrap();
  const bounds = map.getBounds();
  return {
    coords: { latitude: center.lat, longitude: center.lng },
    zoom: map.getZoom(),
    bounds: {
      swLat: bounds.getSouth(),
      swLng: bounds.getWest(),
      neLat: bounds.getNorth(),
      neLng: bounds.getEast(),
    },
  };
}

function hasMaterialViewportChange(
  map: MapLibreMap,
  baseline: RegionViewport,
  current: RegionViewport,
) {
  if (Math.abs(current.zoom - baseline.zoom) >= REGION_VIEWPORT_ZOOM_DELTA) return true;
  if (selectionAdminLevel(current.zoom) !== selectionAdminLevel(baseline.zoom)) return true;

  const canvas = map.getCanvas();
  const width = canvas.clientWidth || canvas.getBoundingClientRect().width;
  const height = canvas.clientHeight || canvas.getBoundingClientRect().height;
  if (!width || !height) return false;

  const wrappedBaselineLongitude = baseline.coords.longitude
    + Math.round((current.coords.longitude - baseline.coords.longitude) / 360) * 360;
  const baselinePoint = map.project([
    wrappedBaselineLongitude,
    baseline.coords.latitude,
  ]);
  const currentPoint = map.project([
    current.coords.longitude,
    current.coords.latitude,
  ]);
  return Math.abs(currentPoint.x - baselinePoint.x) >= width * REGION_VIEWPORT_PAN_RATIO
    || Math.abs(currentPoint.y - baselinePoint.y) >= height * REGION_VIEWPORT_PAN_RATIO;
}

function showBoundaries(map: MapLibreMap, enabled: boolean) {
  const style = map.getStyle();
  if (!style?.layers.length) return;
  const boundary = style.layers.find((layer) => layer.type === 'line' && layer['source-layer'] === 'boundary');
  const source = boundary?.type === 'line' ? boundary.source : ADMIN_SOURCE;
  if (!map.getSource(source)) {
    if (!enabled) return;
    map.addSource(source, { type: 'vector', url: 'https://tiles.openfreemap.org/backup_planet' });
  }
  if (map.getLayer('boundary_3')) map.setLayoutProperty('boundary_3', 'visibility', 'none');
  const labels = style.layers.find((layer) => layer.type === 'symbol')?.id;
  for (const band of ADMIN_BANDS) {
    const id = `travel-boundaries-${band.id}`;
    if (!map.getLayer(id)) {
      map.addLayer({
        id, type: 'line', source, 'source-layer': 'boundary', minzoom: band.zoom,
        filter: ['all', ['>=', ADMIN_LEVEL, band.min], ['<=', ADMIN_LEVEL, band.max],
          ['!=', ['get', 'maritime'], 1], ['!=', ['get', 'disputed'], 1], ['!', ['has', 'claimed_by']]] as FilterSpecification,
        paint: { 'line-color': band.color, 'line-width': band.width, 'line-opacity': .9, 'line-dasharray': [4, 2] },
      }, labels);
    }
    map.setLayoutProperty(id, 'visibility', enabled ? 'visible' : 'none');
  }
}

function showDiscoveryPlaces(map: MapLibreMap, enabled: boolean) {
  if (!map.getSource('openmaptiles')) return;
  if (enabled && !map.getLayer(DISCOVERY_POIS)) {
    map.addLayer({
      id: DISCOVERY_POIS, type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi', minzoom: 14,
      filter: ['all', ['has', 'name'], ['<=', ['to-number', ['get', 'rank'], 99], 14]],
      layout: {
        'text-field': ['coalesce', ['get', 'name:ko'], ['get', 'name']],
        'text-font': ['Noto Sans Regular'],
        'text-size': 11,
        'text-max-width': 9,
      },
      paint: { 'text-color': '#b1c7bd', 'text-halo-color': '#202932', 'text-halo-width': 1.25 },
    });
  }
  if (map.getLayer(DISCOVERY_POIS)) map.setLayoutProperty(DISCOVERY_POIS, 'visibility', enabled ? 'visible' : 'none');
}

export function TravelMapBoard({
  places,
  center,
  selectedPlaceId,
  selectedPlaceIds,
  draftPosition,
  onMarkerClick,
  onMarkerLongPress,
  onMapPick,
  onPoiPick,
  picking,
  regionPicking,
  onRegionPick,
  onRegionViewportChange,
  regionGeometry,
  regionPlaces,
  regionSelectedPlaceId,
  onRegionPlacePick,
  boundaries,
  airportLayer,
  onAirportError,
  markerMode,
  alternative,
  focusZoom,
  readBoundsRef,
  navigationRef,
}: TravelMapBoardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const initialCenterRef = useRef(center);
  const mapRef = useRef<MapLibreMap | null>(null);
  const locationRef = useRef<GeolocateControl | null>(null);
  const latestLocationRef = useRef<FloatingPanelAnchor | null>(null);
  useImperativeHandle(readBoundsRef, () => () => mapRef.current ? regionViewport(mapRef.current).bounds : undefined, []);
  useImperativeHandle(navigationRef, () => ({
    zoom(direction) { if (direction === 1) mapRef.current?.zoomIn(); else mapRef.current?.zoomOut(); },
    locate() {
      const map = mapRef.current;
      const geolocateControl = locationRef.current;
      if (!map || !geolocateControl) return;
      if (!isCompactMap()) {
        geolocateControl.options.fitBoundsOptions = { maxZoom: 16 };
        geolocateControl.trigger();
        return;
      }

      geolocateControl.options.fitBoundsOptions = {
        ...geolocateControl.options.fitBoundsOptions,
        zoom: MOBILE_NEIGHBORHOOD_ZOOM,
        maxZoom: MOBILE_NEIGHBORHOOD_ZOOM,
        linear: true,
        duration: 180,
      };
      const latestLocation = latestLocationRef.current;
      if (latestLocation) {
        map.easeTo({
          center: [latestLocation.longitude, latestLocation.latitude],
          zoom: MOBILE_NEIGHBORHOOD_ZOOM,
          duration: 180,
        });
      } else if (!geolocationTriggeredRef.current && geolocateControl.trigger()) {
        geolocationTriggeredRef.current = true;
      }
    },
    north() { mapRef.current?.resetNorth(); },
  }), []);
  const airportOverlayRef = useRef<ReturnType<typeof createAirportOverlay> | null>(null);
  const regionOverlayRef = useRef<ReturnType<typeof createMapRegionOverlay> | null>(null);
  const onAirportErrorRef = useRef(onAirportError);
  const markersRef = useRef<Map<string, Marker>>(new Map());
  const draftMarkerRef = useRef<Marker | null>(null);
  const onMapPickRef = useRef(onMapPick);
  const onPoiPickRef = useRef(onPoiPick);
  const onRegionPickRef = useRef(onRegionPick);
  const onRegionViewportChangeRef = useRef(onRegionViewportChange);
  const regionViewportChangeActiveRef = useRef(Boolean(onRegionViewportChange));
  const regionViewportBaselineRef = useRef<RegionViewport | null>(null);
  const regionViewportTimerRef = useRef<number | null>(null);
  const regionViewportGenerationRef = useRef(0);
  const regionClickTimerRef = useRef<number | null>(null);
  const queuedRegionClickRef = useRef<(() => void) | null>(null);
  const onRegionPlacePickRef = useRef(onRegionPlacePick);
  const discoveryEnabled = Boolean(onPoiPick);
  const discoveryEnabledRef = useRef(discoveryEnabled);
  const onMarkerClickRef = useRef(onMarkerClick);
  const onMarkerLongPressRef = useRef(onMarkerLongPress);
  const pickingRef = useRef(picking);
  const regionPickingRef = useRef(regionPicking);
  const regionPickConsumedRef = useRef(false);
  const recentRegionActionRef = useRef<{ at: number; latitude: number; longitude: number } | null>(null);
  const suppressClickRef = useRef(false);
  const boundariesRef = useRef(boundaries);
  const styleRef = useRef(alternative);
  const geolocationTriggeredRef = useRef(false);
  const [mapReady, setMapReady] = useState(false);

  const clearQueuedRegionClick = useCallback(() => {
    if (regionClickTimerRef.current !== null) {
      window.clearTimeout(regionClickTimerRef.current);
      regionClickTimerRef.current = null;
    }
    queuedRegionClickRef.current = null;
  }, []);

  const flushQueuedRegionClick = useCallback(() => {
    const queuedClick = queuedRegionClickRef.current;
    if (!queuedClick) return;
    if (regionClickTimerRef.current !== null) {
      window.clearTimeout(regionClickTimerRef.current);
      regionClickTimerRef.current = null;
    }
    queuedClick();
  }, []);

  const clearQueuedRegionViewportChange = useCallback(() => {
    regionViewportGenerationRef.current += 1;
    if (regionViewportTimerRef.current !== null) {
      window.clearTimeout(regionViewportTimerRef.current);
      regionViewportTimerRef.current = null;
    }
  }, []);

  const resetRegionViewportTracking = useCallback((map = mapRef.current) => {
    clearQueuedRegionClick();
    clearQueuedRegionViewportChange();
    regionViewportBaselineRef.current = map && regionViewportChangeActiveRef.current
      ? regionViewport(map)
      : null;
  }, [clearQueuedRegionClick, clearQueuedRegionViewportChange]);

  const queueRegionViewportChange = useCallback((map: MapLibreMap) => {
    clearQueuedRegionViewportChange();
    const baseline = regionViewportBaselineRef.current;
    const current = regionViewport(map);
    if (!onRegionViewportChangeRef.current || !baseline) {
      regionViewportBaselineRef.current = current;
      return;
    }
    if (!hasMaterialViewportChange(map, baseline, current)) return;

    const generation = regionViewportGenerationRef.current;
    regionViewportTimerRef.current = window.setTimeout(() => {
      regionViewportTimerRef.current = null;
      if (generation !== regionViewportGenerationRef.current
        || mapRef.current !== map
        || map.isMoving()) return;
      const callback = onRegionViewportChangeRef.current;
      const latest = regionViewport(map);
      if (!callback || regionViewportBaselineRef.current !== baseline
        || !hasMaterialViewportChange(map, baseline, latest)) return;
      regionViewportBaselineRef.current = latest;
      callback(latest.coords, latest.zoom, latest.bounds);
    }, REGION_VIEWPORT_DEBOUNCE_MS);
  }, [clearQueuedRegionViewportChange]);

  const regionActionRef = useRef((
    event: MouseEvent,
    coords: FloatingPanelAnchor,
    allowExplicit = true,
  ) => {
    const modified = event.metaKey || event.ctrlKey;
    const explicit = allowExplicit && regionPickingRef.current && !regionPickConsumedRef.current;
    if (!modified && !explicit) return false;
    const recent = recentRegionActionRef.current;
    const now = window.performance.now();
    if (modified && recent && now - recent.at < 100
      && recent.latitude === coords.latitude && recent.longitude === coords.longitude) return true;
    recentRegionActionRef.current = { at: now, ...coords };
    if (explicit) regionPickConsumedRef.current = true;
    airportOverlayRef.current?.closePopup();
    const map = mapRef.current;
    if (!map) return true;
    const viewport = regionViewport(map);
    resetRegionViewportTracking(map);
    onRegionPickRef.current(coords, viewport.zoom, viewport.bounds, 'discover');
    return true;
  });

  const queueRegionClick = useCallback((
    map: MapLibreMap,
    coords: FloatingPanelAnchor,
    mode: RegionSelectionMode,
  ) => {
    clearQueuedRegionClick();
    if (map.isMoving()) return;
    const commitRegionClick = () => {
      if (queuedRegionClickRef.current !== commitRegionClick) return;
      queuedRegionClickRef.current = null;
      regionClickTimerRef.current = null;
      if (mapRef.current !== map || map.isMoving() || suppressClickRef.current) return;
      if (mode === 'discover') {
        if (!regionPickingRef.current || regionPickConsumedRef.current) return;
        regionPickConsumedRef.current = true;
      } else if (regionPickingRef.current || pickingRef.current) {
        return;
      }
      airportOverlayRef.current?.closePopup();
      const viewport = regionViewport(map);
      resetRegionViewportTracking(map);
      onRegionPickRef.current(coords, viewport.zoom, viewport.bounds, mode);
    };
    queuedRegionClickRef.current = commitRegionClick;
    regionClickTimerRef.current = window.setTimeout(commitRegionClick, REGION_CLICK_DELAY_MS);
  }, [clearQueuedRegionClick, resetRegionViewportTracking]);

  useEffect(() => {
    onMapPickRef.current = onMapPick;
    onPoiPickRef.current = onPoiPick;
    onRegionPickRef.current = onRegionPick;
    onRegionPlacePickRef.current = onRegionPlacePick;
    onMarkerClickRef.current = onMarkerClick;
    onMarkerLongPressRef.current = onMarkerLongPress;
  }, [onMapPick, onPoiPick, onRegionPick, onRegionPlacePick, onMarkerClick, onMarkerLongPress]);

  useEffect(() => {
    const wasActive = regionViewportChangeActiveRef.current;
    onRegionViewportChangeRef.current = onRegionViewportChange;
    regionViewportChangeActiveRef.current = Boolean(onRegionViewportChange);
    if (!onRegionViewportChange) {
      resetRegionViewportTracking(null);
    } else if (!wasActive) {
      resetRegionViewportTracking();
    }
  }, [onRegionViewportChange, resetRegionViewportTracking]);

  useEffect(() => {
    clearQueuedRegionClick();
    pickingRef.current = picking;
    if (picking) {
      resetRegionViewportTracking();
      airportOverlayRef.current?.closePopup();
    }
  }, [clearQueuedRegionClick, picking, resetRegionViewportTracking]);

  useEffect(() => {
    clearQueuedRegionClick();
    const wasPicking = regionPickingRef.current;
    regionPickingRef.current = regionPicking;
    if (!regionPicking || !wasPicking) regionPickConsumedRef.current = false;
    if (regionPicking) {
      resetRegionViewportTracking();
      airportOverlayRef.current?.closePopup();
    }
  }, [clearQueuedRegionClick, regionPicking, resetRegionViewportTracking]);

  useEffect(() => {
    onAirportErrorRef.current = onAirportError;
  }, [onAirportError]);

  useEffect(() => {
    boundariesRef.current = boundaries;
    if (mapRef.current) {
      showBoundaries(mapRef.current, boundaries);
      setKoreanAreaLabels(mapRef.current, boundaries);
    }
  }, [boundaries]);

  useEffect(() => {
    discoveryEnabledRef.current = discoveryEnabled;
    if (mapRef.current) showDiscoveryPlaces(mapRef.current, discoveryEnabled);
  }, [discoveryEnabled]);

  useEffect(() => {
    if (styleRef.current === alternative) return;
    styleRef.current = alternative;
    const map = mapRef.current;
    if (!map) return;
    resetRegionViewportTracking(map);
    map.setStyle(alternative ? MAP_STYLES.alternative : MAP_STYLES.standard, { diff: false });
  }, [alternative, resetRegionViewportTracking]);

  useEffect(() => {
    const markers = markersRef.current;
    if (!containerRef.current || mapRef.current) {
      return;
    }

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: styleRef.current ? MAP_STYLES.alternative : MAP_STYLES.standard,
      center: [
        initialCenterRef.current.longitude,
        initialCenterRef.current.latitude,
      ],
      zoom: isCompactMap() ? MOBILE_NEIGHBORHOOD_ZOOM : 13,
      maxZoom: MAP_MAX_ZOOM,
      pitch: 0,
      // MapLibre still clamps to the WebGL drawing buffer limit on smaller GPUs.
      maxCanvasSize: [8192, 8192],
      renderWorldCopies: true,
      attributionControl: { compact: true },
    });
    const geolocateControl = new GeolocateControl({
      positionOptions: { enableHighAccuracy: true },
      fitBoundsOptions: isCompactMap()
        ? { zoom: MOBILE_NEIGHBORHOOD_ZOOM, maxZoom: MOBILE_NEIGHBORHOOD_ZOOM, linear: true, duration: 180 }
        : { maxZoom: 16 },
      trackUserLocation: true,
      showAccuracyCircle: true,
      showUserLocation: true,
    });
    map.addControl(geolocateControl, 'bottom-right');
    const preserveCompactLocationZoom = () => {
      if (!isCompactMap()) return;
      const zoom = map.getZoom();
      // A GPS sample can arrive between two frames of a pinch. Don't reuse
      // the zoom from the start of the gesture or animate toward an older fix.
      Object.assign(geolocateControl.options.fitBoundsOptions ??= {}, {
        zoom, maxZoom: zoom, linear: true, duration: 0,
      });
    };
    const rememberLocation = (position: GeolocationPosition) => {
      latestLocationRef.current = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      };
    };
    geolocateControl.on('geolocate', rememberLocation);
    const allowLocationRetry = (error: GeolocationPositionError) => {
      if (error.code === 1) {
        // The browser stopped this watch. A later explicit locate can ask again.
        latestLocationRef.current = null;
        geolocationTriggeredRef.current = false;
      }
    };
    geolocateControl.on('error', allowLocationRetry);
    map.on('zoom', preserveCompactLocationZoom);
    locationRef.current = geolocateControl;
    mapRef.current = map;
    const canvas = map.getCanvas();
    const airportOverlay = createAirportOverlay(map, () => onAirportErrorRef.current());
    airportOverlayRef.current = airportOverlay;
    const regionOverlay = createMapRegionOverlay(map, (place, event) => {
      if (suppressClickRef.current) return;
      if (regionActionRef.current(event, { latitude: place.latitude, longitude: place.longitude })) return;
      airportOverlay.closePopup();
      resetRegionViewportTracking(map);
      onRegionPlacePickRef.current(place);
    });
    regionOverlayRef.current = regionOverlay;

    let resizeFrame: number | null = null;
    const resizeObserver = new ResizeObserver(() => {
      if (resizeFrame !== null) {
        window.cancelAnimationFrame(resizeFrame);
      }
      resizeFrame = window.requestAnimationFrame(() => {
        clearQueuedRegionViewportChange();
        map.resize();
        resetRegionViewportTracking(map);
        resizeFrame = null;
      });
    });
    resizeObserver.observe(containerRef.current);

    map.on('style.load', () => {
      if (!styleRef.current) applyNightPalette(map);
      localizeAreaLabels(map);
      showBoundaries(map, boundariesRef.current);
      setKoreanAreaLabels(map, boundariesRef.current);
      showDiscoveryPlaces(map, discoveryEnabledRef.current);
      resetRegionViewportTracking(map);
    });
    let locationTimer: number | undefined;
    let locationAttempts = 0;
    const startLocationWatch = () => {
      if (geolocationTriggeredRef.current) return;
      if (geolocateControl.trigger()) {
        geolocationTriggeredRef.current = true;
        return;
      }
      if (++locationAttempts < 20) locationTimer = window.setTimeout(startLocationWatch, 50);
    };
    let dragResetTimer: number | undefined;
    const isMapTarget = (target: EventTarget | null) =>
      target instanceof Node && map.getContainer().contains(target);
    const handleSupersedingInput = (event: Event) => {
      if (isMapTarget(event.target)) clearQueuedRegionClick();
      else flushQueuedRegionClick();
    };
    const handleCanvasKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || !regionPickingRef.current || regionPickConsumedRef.current) return;
      event.preventDefault();
      regionPickConsumedRef.current = true;
      airportOverlay.closePopup();
      const point = map.getCenter().wrap();
      const viewport = regionViewport(map);
      resetRegionViewportTracking(map);
      onRegionPickRef.current(
        { latitude: point.lat, longitude: point.lng },
        viewport.zoom,
        viewport.bounds,
        'discover',
      );
    };
    const handleCanvasContextMenu = (event: MouseEvent) => {
      if ((!event.metaKey && !event.ctrlKey) || suppressClickRef.current) return;
      event.preventDefault();
      const bounds = canvas.getBoundingClientRect();
      const point = map.unproject([event.clientX - bounds.left, event.clientY - bounds.top]).wrap();
      regionActionRef.current(event, { latitude: point.lat, longitude: point.lng });
    };
    window.addEventListener('pointerdown', handleSupersedingInput, true);
    window.addEventListener('keydown', handleSupersedingInput, true);
    canvas.addEventListener('keydown', handleCanvasKeyDown);
    canvas.addEventListener('contextmenu', handleCanvasContextMenu);
    map.on('load', () => {
      setMapReady(true);
      resetRegionViewportTracking(map);
      locationTimer = window.setTimeout(() => {
        resetRegionViewportTracking(map);
        startLocationWatch();
      }, 0);
    });
    map.on('click', (event: MapMouseEvent) => {
      if (suppressClickRef.current) return;
      const point = event.lngLat.wrap();
      if (regionActionRef.current(
        event.originalEvent,
        { latitude: point.lat, longitude: point.lng },
        false,
      )) return;
      if (regionPickingRef.current && !regionPickConsumedRef.current) {
        if (event.originalEvent.detail > 1) {
          clearQueuedRegionClick();
          return;
        }
        queueRegionClick(map, { latitude: point.lat, longitude: point.lng }, 'discover');
        return;
      }
      if (airportOverlay.handleClick(event)) {
        resetRegionViewportTracking(map);
        return;
      }
      airportOverlay.closePopup();
      if (pickingRef.current) {
        resetRegionViewportTracking(map);
        onMapPickRef.current({ latitude: point.lat, longitude: point.lng });
        return;
      }
      if (onPoiPickRef.current) {
        const poiLayers = map.getStyle()?.layers.filter((layer) =>
          layer.type === 'symbol' && ['poi', 'pois'].includes(layer['source-layer'] ?? ''),
        ).map((layer) => layer.id) ?? [];
        const poi = poiLayers.length > 0
          ? map.queryRenderedFeatures(event.point, { layers: poiLayers }).find((feature) =>
            feature.geometry.type === 'Point' && typeof feature.properties.name === 'string',
          )
          : undefined;
        if (poi?.geometry.type === 'Point') {
          const [longitude, latitude] = poi.geometry.coordinates;
          resetRegionViewportTracking(map);
          onPoiPickRef.current({
            longitude, latitude, name: poi.properties.name,
            primaryType: poi.properties.subclass || poi.properties.kind || poi.properties.class,
          });
          return;
        }
      }
      if (event.originalEvent.detail > 1) {
        clearQueuedRegionClick();
        return;
      }
      queueRegionClick(map, { latitude: point.lat, longitude: point.lng }, 'saved');
    });
    map.on('dblclick', clearQueuedRegionClick);
    map.on('dragstart', () => {
      clearQueuedRegionClick();
      window.clearTimeout(dragResetTimer);
      suppressClickRef.current = true;
    });
    map.on('dragend', () => {
      dragResetTimer = window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    });
    map.on('movestart', () => {
      clearQueuedRegionClick();
      clearQueuedRegionViewportChange();
    });
    map.on('moveend', (event) => {
      if (!event.originalEvent) {
        resetRegionViewportTracking(map);
        return;
      }
      queueRegionViewportChange(map);
    });

    return () => {
      window.clearTimeout(locationTimer);
      window.clearTimeout(dragResetTimer);
      clearQueuedRegionClick();
      clearQueuedRegionViewportChange();
      window.removeEventListener('pointerdown', handleSupersedingInput, true);
      window.removeEventListener('keydown', handleSupersedingInput, true);
      canvas.removeEventListener('keydown', handleCanvasKeyDown);
      canvas.removeEventListener('contextmenu', handleCanvasContextMenu);
      geolocateControl.off('geolocate', rememberLocation);
      geolocateControl.off('error', allowLocationRetry);
      map.off('zoom', preserveCompactLocationZoom);
      resizeObserver.disconnect();
      if (resizeFrame !== null) {
        window.cancelAnimationFrame(resizeFrame);
      }
      draftMarkerRef.current?.remove();
      markers.forEach((marker) => marker.remove());
      markers.clear();
      regionOverlay.dispose();
      regionOverlayRef.current = null;
      airportOverlay.dispose();
      airportOverlayRef.current = null;
      map.remove();
      latestLocationRef.current = null;
      locationRef.current = null;
      mapRef.current = null;
    };
  }, [
    clearQueuedRegionClick,
    clearQueuedRegionViewportChange,
    flushQueuedRegionClick,
    queueRegionClick,
    queueRegionViewportChange,
    resetRegionViewportTracking,
  ]);

  useEffect(() => {
    airportOverlayRef.current?.setEnabled(airportLayer);
  }, [airportLayer]);

  useEffect(() => {
    if (!mapReady) return;
    regionOverlayRef.current?.setData(regionGeometry, regionPlaces, markerMode, regionSelectedPlaceId);
  }, [mapReady, markerMode, regionGeometry, regionPlaces, regionSelectedPlaceId]);

  useEffect(() => {
    if (!mapReady || !regionPicking) return;
    mapRef.current?.getCanvas().focus({ preventScroll: true });
  }, [mapReady, regionPicking]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    resetRegionViewportTracking(map);
    const drawer = map.getContainer().closest('.travel-workspace')?.querySelector('.travel-editor');
    const drawerWidth = isCompactMap() ? 0 : drawer?.getBoundingClientRect().width ?? 0;
    map.easeTo({
      center: [center.longitude, center.latitude] as LngLatLike,
      offset: [-drawerWidth / 2, 0],
      duration: 700,
      zoom: focusZoom === undefined || isCompactMap() ? undefined : Math.max(map.getZoom(), focusZoom),
    });
  }, [center.latitude, center.longitude, focusZoom, resetRegionViewportTracking]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) {
      return;
    }

    const activeIds = new Set(places.map((place) => place.id));
    const markerOffsets = buildMarkerOffsets(places);
    markersRef.current.forEach((marker, placeId) => {
      if (!activeIds.has(placeId)) {
        marker.remove();
        markersRef.current.delete(placeId);
      }
    });

    places.forEach((place) => {
      const existingMarker = markersRef.current.get(place.id);
      const offset = markerOffsets.get(place.id) ?? [0, 0];
      const category = TRAVEL_PLACE_CATEGORIES.find((item) => item.value === place.category)?.label;
      const visit = place.reviewCount > 0 ? `후기 ${place.reviewCount.toLocaleString()}개` : '미방문';
      const element = createPlaceMarkerElement({
        name: place.name,
        category: place.category,
        mode: markerMode,
        offset,
        imageUrl: place.coverImageUrl || place.photoUrls[0] || null,
        context: category,
        detail: [place.address, visit].filter(Boolean).join(' · '),
        bookmarked: place.expectation === 'confident',
        active: selectedPlaceId === place.id,
        multi: selectedPlaceIds.includes(place.id),
      });

      let holdTimer: number | undefined;
      let longPressed = false;

      const startHold = (event: Event) => {
        if (regionPickingRef.current || (event instanceof MouseEvent && (event.metaKey || event.ctrlKey))) return;
        if (holdTimer) {
          window.clearTimeout(holdTimer);
        }
        longPressed = false;
        holdTimer = window.setTimeout(() => {
          longPressed = true;
          resetRegionViewportTracking();
          onMarkerLongPressRef.current(place.id);
        }, 550);
      };

      const stopHold = () => {
        if (holdTimer) {
          window.clearTimeout(holdTimer);
          holdTimer = undefined;
        }
      };

      const raiseMarker = () => {
        element.style.zIndex = '1000';
      };

      const lowerMarker = () => {
        element.style.zIndex = selectedPlaceId === place.id ? '20' : '';
        stopHold();
      };

      element.addEventListener('mousedown', startHold);
      element.addEventListener('mouseup', stopHold);
      element.addEventListener('mouseenter', raiseMarker);
      element.addEventListener('mouseleave', lowerMarker);
      element.addEventListener('touchstart', startHold, { passive: true });
      element.addEventListener('touchend', stopHold);
      element.addEventListener('touchcancel', stopHold);
      element.addEventListener('contextmenu', (event) => {
        const mouseEvent = event as MouseEvent;
        event.preventDefault();
        stopHold();
        if (regionPickingRef.current || mouseEvent.metaKey || mouseEvent.ctrlKey) {
          event.stopPropagation();
          if (!suppressClickRef.current) {
            regionActionRef.current(mouseEvent, { latitude: place.latitude, longitude: place.longitude });
          }
          return;
        }
        resetRegionViewportTracking();
        onMarkerLongPressRef.current(place.id);
      });
      element.addEventListener('click', (event) => {
        const mouseEvent = event as MouseEvent;
        event.stopPropagation();
        if (suppressClickRef.current) return;
        if (regionActionRef.current(mouseEvent, { latitude: place.latitude, longitude: place.longitude })) {
          longPressed = false;
          stopHold();
          return;
        }
        if (longPressed) {
          longPressed = false;
          return;
        }
        airportOverlayRef.current?.closePopup();
        resetRegionViewportTracking();
        onMarkerClickRef.current(place.id);
      });

      if (existingMarker) {
        existingMarker.remove();
        markersRef.current.delete(place.id);
      }

      const marker = new Marker({
        element,
        anchor: 'bottom',
        offset,
      })
        .setLngLat([place.longitude, place.latitude])
        .addTo(map);

      markersRef.current.set(place.id, marker);
    });
  }, [
    places,
    mapReady,
    markerMode,
    resetRegionViewportTracking,
    selectedPlaceId,
    selectedPlaceIds,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) {
      return;
    }

    if (!draftPosition) {
      draftMarkerRef.current?.remove();
      draftMarkerRef.current = null;
      return;
    }

    const element = createPlaceMarkerElement({
      name: '새 장소',
      category: 'other',
      active: false,
      multi: false,
      draft: true,
    });

    if (draftMarkerRef.current) {
      draftMarkerRef.current.remove();
      draftMarkerRef.current = null;
    }

    draftMarkerRef.current = new Marker({
      element,
      anchor: 'bottom',
    })
      .setLngLat([draftPosition.longitude, draftPosition.latitude])
      .addTo(map);
  }, [draftPosition, mapReady]);

  return (
    <div
      ref={containerRef}
      className={`travel-map${picking ? ' travel-map-picking' : ''}${regionPicking ? ' travel-map-region-picking' : ''}`}
    />
  );
}
