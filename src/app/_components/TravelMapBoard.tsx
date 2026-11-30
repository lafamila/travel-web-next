'use client';

import { useEffect, useRef, useState } from 'react';
import maplibregl, {
  GeolocateControl,
  Marker,
  NavigationControl,
  type LngLatLike,
  type ExpressionSpecification,
  type FilterSpecification,
  type MapMouseEvent,
  type Map as MapLibreMap,
} from 'maplibre-gl';
import type { TravelDiscoveredPlace, TravelPlaceInterface } from '@/lib/types';
import { createAirportOverlay } from '@/lib/mapAirports';
import { localizeAreaLabels, setKoreanAreaLabels } from '@/lib/mapAreaLabels';
import {
  buildMarkerOffsets,
  createPlaceMarkerElement,
  type PlaceMarkerMode,
} from '@/lib/mapPlaceMarker';
import { createMapRegionOverlay } from '@/lib/mapRegionOverlay';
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

export type { PlaceMarkerMode } from '@/lib/mapPlaceMarker';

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
  onRegionPick: (coords: { latitude: number; longitude: number }, zoom: number) => void;
  regionGeometry: GeoJSON.Polygon | GeoJSON.MultiPolygon | null;
  regionPlaces: TravelDiscoveredPlace[];
  onRegionPlacePick: (place: TravelDiscoveredPlace) => void;
  boundaries: boolean;
  airportLayer: boolean;
  onAirportError: () => void;
  markerMode: PlaceMarkerMode;
  alternative: boolean;
  focusZoom?: number;
  onBoundsChange?: (bounds: MapBounds) => void;
}

const MAP_STYLES = {
  standard: 'https://tiles.openfreemap.org/styles/positron',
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
      paint: { 'text-color': '#275e53', 'text-halo-color': '#ffffff', 'text-halo-width': 1.25 },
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
  regionGeometry,
  regionPlaces,
  onRegionPlacePick,
  boundaries,
  airportLayer,
  onAirportError,
  markerMode,
  alternative,
  focusZoom,
  onBoundsChange,
}: TravelMapBoardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const initialCenterRef = useRef(center);
  const mapRef = useRef<MapLibreMap | null>(null);
  const airportOverlayRef = useRef<ReturnType<typeof createAirportOverlay> | null>(null);
  const regionOverlayRef = useRef<ReturnType<typeof createMapRegionOverlay> | null>(null);
  const onAirportErrorRef = useRef(onAirportError);
  const markersRef = useRef<Map<string, Marker>>(new Map());
  const draftMarkerRef = useRef<Marker | null>(null);
  const onMapPickRef = useRef(onMapPick);
  const onPoiPickRef = useRef(onPoiPick);
  const onRegionPickRef = useRef(onRegionPick);
  const onRegionPlacePickRef = useRef(onRegionPlacePick);
  const discoveryEnabled = Boolean(onPoiPick);
  const discoveryEnabledRef = useRef(discoveryEnabled);
  const onMarkerClickRef = useRef(onMarkerClick);
  const onMarkerLongPressRef = useRef(onMarkerLongPress);
  const onBoundsChangeRef = useRef(onBoundsChange);
  const pickingRef = useRef(picking);
  const regionPickingRef = useRef(regionPicking);
  const regionPickConsumedRef = useRef(false);
  const recentRegionActionRef = useRef<{ at: number; latitude: number; longitude: number } | null>(null);
  const suppressClickRef = useRef(false);
  const boundariesRef = useRef(boundaries);
  const styleRef = useRef(alternative);
  const geolocationTriggeredRef = useRef(false);
  const [mapReady, setMapReady] = useState(false);
  const regionActionRef = useRef((event: MouseEvent, coords: FloatingPanelAnchor) => {
    const modified = event.metaKey || event.ctrlKey;
    const explicit = regionPickingRef.current && !regionPickConsumedRef.current;
    if (!modified && !explicit) return false;
    const recent = recentRegionActionRef.current;
    const now = window.performance.now();
    if (modified && recent && now - recent.at < 100
      && recent.latitude === coords.latitude && recent.longitude === coords.longitude) return true;
    recentRegionActionRef.current = { at: now, ...coords };
    if (explicit) regionPickConsumedRef.current = true;
    airportOverlayRef.current?.closePopup();
    onRegionPickRef.current(coords, mapRef.current?.getZoom() ?? 0);
    return true;
  });

  useEffect(() => {
    onMapPickRef.current = onMapPick;
    onPoiPickRef.current = onPoiPick;
    onRegionPickRef.current = onRegionPick;
    onRegionPlacePickRef.current = onRegionPlacePick;
    onMarkerClickRef.current = onMarkerClick;
    onMarkerLongPressRef.current = onMarkerLongPress;
    onBoundsChangeRef.current = onBoundsChange;
  }, [onMapPick, onPoiPick, onRegionPick, onRegionPlacePick, onMarkerClick, onMarkerLongPress, onBoundsChange]);

  useEffect(() => {
    pickingRef.current = picking;
    if (picking) airportOverlayRef.current?.closePopup();
  }, [picking]);

  useEffect(() => {
    const wasPicking = regionPickingRef.current;
    regionPickingRef.current = regionPicking;
    if (!regionPicking || !wasPicking) regionPickConsumedRef.current = false;
    if (regionPicking) airportOverlayRef.current?.closePopup();
  }, [regionPicking]);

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
    mapRef.current?.setStyle(alternative ? MAP_STYLES.alternative : MAP_STYLES.standard, { diff: false });
  }, [alternative]);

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
      zoom: 13,
      pitch: 0,
      // MapLibre still clamps to the WebGL drawing buffer limit on smaller GPUs.
      maxCanvasSize: [8192, 8192],
      renderWorldCopies: true,
      attributionControl: { compact: true },
    });
    map.addControl(new NavigationControl(), 'bottom-right');
    const geolocateControl = new GeolocateControl({
      positionOptions: { enableHighAccuracy: true },
      fitBoundsOptions: { maxZoom: 16 },
      trackUserLocation: true,
      showAccuracyCircle: true,
      showUserLocation: true,
    });
    map.addControl(geolocateControl, 'bottom-right');
    mapRef.current = map;
    const canvas = map.getCanvas();
    const airportOverlay = createAirportOverlay(map, () => onAirportErrorRef.current());
    airportOverlayRef.current = airportOverlay;
    const regionOverlay = createMapRegionOverlay(map, (place, event) => {
      if (suppressClickRef.current) return;
      if (regionActionRef.current(event, { latitude: place.latitude, longitude: place.longitude })) return;
      airportOverlay.closePopup();
      onRegionPlacePickRef.current(place);
    });
    regionOverlayRef.current = regionOverlay;

    let resizeFrame: number | null = null;
    const resizeObserver = new ResizeObserver(() => {
      if (resizeFrame !== null) {
        window.cancelAnimationFrame(resizeFrame);
      }
      resizeFrame = window.requestAnimationFrame(() => {
        map.resize();
        resizeFrame = null;
      });
    });
    resizeObserver.observe(containerRef.current);

    map.on('style.load', () => {
      localizeAreaLabels(map);
      showBoundaries(map, boundariesRef.current);
      setKoreanAreaLabels(map, boundariesRef.current);
      showDiscoveryPlaces(map, discoveryEnabledRef.current);
    });
    let locationTimer: number | undefined;
    let dragResetTimer: number | undefined;
    const handleCanvasKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || !regionPickingRef.current || regionPickConsumedRef.current) return;
      event.preventDefault();
      regionPickConsumedRef.current = true;
      airportOverlay.closePopup();
      const point = map.getCenter().wrap();
      onRegionPickRef.current({ latitude: point.lat, longitude: point.lng }, map.getZoom());
    };
    const handleCanvasContextMenu = (event: MouseEvent) => {
      if ((!event.metaKey && !event.ctrlKey) || suppressClickRef.current) return;
      event.preventDefault();
      const bounds = canvas.getBoundingClientRect();
      const point = map.unproject([event.clientX - bounds.left, event.clientY - bounds.top]).wrap();
      regionActionRef.current(event, { latitude: point.lat, longitude: point.lng });
    };
    canvas.addEventListener('keydown', handleCanvasKeyDown);
    canvas.addEventListener('contextmenu', handleCanvasContextMenu);
    map.on('load', () => {
      setMapReady(true);
      // Emit initial bounds
      const b = map.getBounds();
      onBoundsChangeRef.current?.({
        swLat: b.getSouth(),
        swLng: b.getWest(),
        neLat: b.getNorth(),
        neLng: b.getEast(),
      });
      if (!geolocationTriggeredRef.current) {
        geolocationTriggeredRef.current = true;
        locationTimer = window.setTimeout(() => geolocateControl.trigger(), 0);
      }
    });
    map.on('click', (event: MapMouseEvent) => {
      if (suppressClickRef.current) return;
      const point = event.lngLat.wrap();
      if (regionActionRef.current(event.originalEvent, { latitude: point.lat, longitude: point.lng })) return;
      if (airportOverlay.handleClick(event)) return;
      airportOverlay.closePopup();
      if (pickingRef.current) {
        onMapPickRef.current({ latitude: point.lat, longitude: point.lng });
        return;
      }
      if (onPoiPickRef.current) {
        const poiLayers = map.getStyle()?.layers.filter((layer) =>
          layer.type === 'symbol' && ['poi', 'pois'].includes(layer['source-layer'] ?? ''),
        ).map((layer) => layer.id) ?? [];
        if (!poiLayers.length) return;
        const poi = map.queryRenderedFeatures(event.point, { layers: poiLayers }).find((feature) =>
          feature.geometry.type === 'Point' && typeof feature.properties.name === 'string',
        );
        if (poi?.geometry.type !== 'Point') return;
        const [longitude, latitude] = poi.geometry.coordinates;
        onPoiPickRef.current({
          longitude, latitude, name: poi.properties.name,
          primaryType: poi.properties.subclass || poi.properties.kind || poi.properties.class,
        });
      }
    });
    map.on('dragstart', () => {
      window.clearTimeout(dragResetTimer);
      suppressClickRef.current = true;
    });
    map.on('dragend', () => {
      dragResetTimer = window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    });
    map.on('moveend', () => {
      const b = map.getBounds();
      onBoundsChangeRef.current?.({
        swLat: b.getSouth(),
        swLng: b.getWest(),
        neLat: b.getNorth(),
        neLng: b.getEast(),
      });
    });

    return () => {
      window.clearTimeout(locationTimer);
      window.clearTimeout(dragResetTimer);
      canvas.removeEventListener('keydown', handleCanvasKeyDown);
      canvas.removeEventListener('contextmenu', handleCanvasContextMenu);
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
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    airportOverlayRef.current?.setEnabled(airportLayer);
  }, [airportLayer]);

  useEffect(() => {
    if (!mapReady) return;
    regionOverlayRef.current?.setData(regionGeometry, regionPlaces, markerMode);
  }, [mapReady, markerMode, regionGeometry, regionPlaces]);

  useEffect(() => {
    if (!mapReady || !regionPicking) return;
    mapRef.current?.getCanvas().focus({ preventScroll: true });
  }, [mapReady, regionPicking]);

  useEffect(() => {
    if (!mapRef.current) {
      return;
    }
    mapRef.current.easeTo({
      center: [center.longitude, center.latitude] as LngLatLike,
      duration: 700,
      zoom: focusZoom === undefined ? undefined : Math.max(mapRef.current.getZoom(), focusZoom),
    });
  }, [center.latitude, center.longitude, focusZoom]);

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
      const element = createPlaceMarkerElement({
        name: place.name,
        category: place.category,
        mode: markerMode,
        offset,
        imageUrl: place.coverImageUrl || place.photoUrls[0] || null,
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
