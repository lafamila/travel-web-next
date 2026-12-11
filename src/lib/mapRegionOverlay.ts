import {
  Marker,
  type GeoJSONSource,
  type Map as MapLibreMap,
} from 'maplibre-gl';
import {
  buildMarkerOffsets,
  createPlaceMarkerElement,
  mapPlaceCategory,
  type PlaceMarkerMode,
} from './mapPlaceMarker';
import { TRAVEL_PLACE_CATEGORIES } from './travelOptions';
import type { TravelDiscoveredPlace } from './types';

const SOURCE_ID = 'travel-region-selection';
const FILL_LAYER_ID = `${SOURCE_ID}-fill`;
const OUTLINE_LAYER_ID = `${SOURCE_ID}-outline`;

type RegionGeometry = GeoJSON.Polygon | GeoJSON.MultiPolygon;
type CandidateClickHandler = (place: TravelDiscoveredPlace, event: MouseEvent) => void;

function feature(geometry: RegionGeometry): GeoJSON.Feature<RegionGeometry> {
  return { type: 'Feature', properties: {}, geometry };
}

function firstLabelLayer(map: MapLibreMap) {
  return map.getStyle().layers.find((layer) => layer.type === 'symbol')?.id;
}

function addRegionLayers(map: MapLibreMap, geometry: RegionGeometry) {
  if (!map.getSource(SOURCE_ID)) {
    map.addSource(SOURCE_ID, {
      type: 'geojson',
      data: feature(geometry),
    });
  } else {
    map.getSource<GeoJSONSource>(SOURCE_ID)?.setData(feature(geometry));
  }

  const beforeId = firstLabelLayer(map);
  if (!map.getLayer(FILL_LAYER_ID)) {
    map.addLayer({
      id: FILL_LAYER_ID,
      type: 'fill',
      source: SOURCE_ID,
      paint: {
        'fill-color': '#2f8876',
        'fill-opacity': 0.18,
      },
    }, beforeId);
  }
  if (!map.getLayer(OUTLINE_LAYER_ID)) {
    map.addLayer({
      id: OUTLINE_LAYER_ID,
      type: 'line',
      source: SOURCE_ID,
      paint: {
        'line-color': '#176e60',
        'line-opacity': 0.95,
        'line-width': 2.5,
      },
    }, beforeId);
  }
}

function removeRegionLayers(map: MapLibreMap) {
  if (!map.getStyle()?.layers.length) return;
  if (map.getLayer(OUTLINE_LAYER_ID)) map.removeLayer(OUTLINE_LAYER_ID);
  if (map.getLayer(FILL_LAYER_ID)) map.removeLayer(FILL_LAYER_ID);
  if (map.getSource(SOURCE_ID)) map.removeSource(SOURCE_ID);
}

function candidateElement(
  place: TravelDiscoveredPlace,
  index: number,
  mode: PlaceMarkerMode,
  offset: [number, number],
  active: boolean,
  onClick: CandidateClickHandler,
) {
  const category = mapPlaceCategory(place.primaryType);
  const categoryLabel = TRAVEL_PLACE_CATEGORIES.find((option) => option.value === category)?.label ?? '추천 장소';
  const rating = place.rating && place.reviewCount
    ? `★ ${place.rating.toFixed(1)} (${place.reviewCount.toLocaleString()})`
    : null;
  const element = createPlaceMarkerElement({
    name: place.name,
    category,
    imageUrl: place.thumbnailUrl || place.coverImageUrl,
    context: categoryLabel,
    detail: [place.address || place.areaName, rating].filter(Boolean).join(' · '),
    mode,
    offset,
    active,
    rank: index + 1,
    rootClassName: 'travel-region-marker',
  });
  element.dataset.regionPlaceId = place.id;
  const selectCandidate = (event: MouseEvent) => {
    event.stopPropagation();
    onClick(place, event);
  };
  element.addEventListener('click', selectCandidate);
  element.addEventListener('contextmenu', (event) => {
    if (!event.metaKey && !event.ctrlKey) return;
    event.preventDefault();
    selectCandidate(event);
  });
  return element;
}

export function createMapRegionOverlay(map: MapLibreMap, onCandidateClick: CandidateClickHandler) {
  let geometry: RegionGeometry | null = null;
  let places: TravelDiscoveredPlace[] = [];
  let markerMode: PlaceMarkerMode = 'thumbnail';
  let selectedPlaceId: string | null = null;
  let markers: Marker[] = [];
  let disposed = false;

  function removeMarkers() {
    markers.forEach((marker) => marker.remove());
    markers = [];
  }

  function renderMarkers() {
    removeMarkers();
    if (!geometry || disposed) return;
    const offsets = buildMarkerOffsets(places);
    markers = places.map((place, index) => new Marker({
      element: candidateElement(
        place,
        index,
        markerMode,
        offsets.get(place.id) ?? [0, 0],
        selectedPlaceId === place.id,
        onCandidateClick,
      ),
      anchor: 'bottom',
      offset: offsets.get(place.id) ?? [0, 0],
    })
      .setLngLat([place.longitude, place.latitude])
      .addTo(map));
  }

  function refreshStyle() {
    if (disposed || !geometry || !map.getStyle()?.layers.length) return;
    addRegionLayers(map, geometry);
  }

  map.on('style.load', refreshStyle);

  return {
    setData(
      nextGeometry: RegionGeometry | null,
      nextPlaces: TravelDiscoveredPlace[],
      nextMarkerMode: PlaceMarkerMode = 'thumbnail',
      nextSelectedPlaceId: string | null = null,
    ) {
      geometry = nextGeometry;
      places = nextPlaces;
      markerMode = nextMarkerMode;
      selectedPlaceId = nextSelectedPlaceId;
      if (!geometry) {
        removeMarkers();
        removeRegionLayers(map);
        return;
      }
      refreshStyle();
      renderMarkers();
    },
    dispose() {
      disposed = true;
      map.off('style.load', refreshStyle);
      removeMarkers();
      removeRegionLayers(map);
      geometry = null;
      places = [];
      selectedPlaceId = null;
    },
  };
}
