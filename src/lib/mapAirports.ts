import {
  Popup,
  type GeoJSONSource,
  type Map as MapLibreMap,
  type MapMouseEvent,
} from 'maplibre-gl';

type AirportGroup = 'scheduled' | 'other';
type AirportRow = [longitude: number, latitude: number, name: string, iata: string, icao: string];
type AirportProperties = { name: string; iata?: string; icao?: string };
type AirportCollection = GeoJSON.FeatureCollection<GeoJSON.Point, AirportProperties>;

const ATTRIBUTION = 'Airport data: <a href="https://ourairports.com/data/">OurAirports</a>';
const OTHER_MIN_ZOOM = 8;
const SOURCE_PREFIX = 'travel-airports';
const CLUSTERS = `${SOURCE_PREFIX}-clusters`;
const CLUSTER_COUNT = `${CLUSTERS}-count`;
const GROUPS = ['scheduled', 'other'] as const;
const dataCache: Partial<Record<AirportGroup, Promise<AirportCollection>>> = {};

function loadAirports(group: AirportGroup): Promise<AirportCollection> {
  return dataCache[group] ??= fetch(`/maps/airports-${group}.json`)
    .then(async (response): Promise<AirportCollection> => {
      if (!response.ok) throw new Error(`Airport data returned ${response.status}`);
      const rows: AirportRow[] = await response.json();
      const features: AirportCollection['features'] = rows.map(([longitude, latitude, name, iata, icao]) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [longitude, latitude] },
        properties: { name, iata: iata || undefined, icao: icao || undefined },
      }));
      return { type: 'FeatureCollection', features };
    })
    .catch((error: unknown) => {
      delete dataCache[group];
      throw error;
    });
}

function sourceId(group: AirportGroup) {
  return `${SOURCE_PREFIX}-${group}`;
}

function addAirportLayers(map: MapLibreMap, group: AirportGroup) {
  const id = sourceId(group);
  const scheduled = group === 'scheduled';
  const font = map.getSource('openmaptiles') ? 'Noto Sans Regular' : 'noto_sans_regular';
  map.addSource(id, {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
    attribution: ATTRIBUTION,
    cluster: scheduled,
    clusterRadius: 42,
    clusterMaxZoom: 6,
  });
  if (scheduled) {
    map.addLayer({
      id: CLUSTERS, type: 'circle', source: id, filter: ['has', 'point_count'],
      paint: {
        'circle-color': '#235887',
        'circle-radius': ['step', ['get', 'point_count'], 13, 20, 16, 100, 20],
        'circle-stroke-color': '#f5faff',
        'circle-stroke-width': 1.5,
      },
    });
    map.addLayer({
      id: CLUSTER_COUNT, type: 'symbol', source: id, filter: ['has', 'point_count'],
      layout: {
        'text-field': ['to-string', ['get', 'point_count_abbreviated']],
        'text-font': [font],
        'text-size': 11,
        'text-allow-overlap': true,
      },
      paint: { 'text-color': '#ffffff' },
    });
  }
  map.addLayer({
    id: `${id}-point`, type: 'circle', source: id,
    minzoom: scheduled ? 0 : OTHER_MIN_ZOOM,
    filter: ['!', ['has', 'point_count']],
    paint: {
      'circle-color': scheduled ? '#17598e' : '#557081',
      'circle-radius': scheduled ? 5 : 3.5,
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 1.5,
    },
  });
  map.addLayer({
    id: `${id}-label`, type: 'symbol', source: id,
    minzoom: scheduled ? 6 : 11,
    filter: ['!', ['has', 'point_count']],
    layout: {
      'text-field': ['step', ['zoom'], ['coalesce', ['get', 'iata'], ['get', 'icao'], ['get', 'name']], 9, ['get', 'name']],
      'text-font': [font],
      'text-size': scheduled ? 12 : 11,
      'text-anchor': 'top',
      'text-offset': [0, 0.65],
      'text-max-width': 12,
    },
    paint: { 'text-color': '#17394e', 'text-halo-color': '#f7fafb', 'text-halo-width': 1.5 },
  });
}

export function createAirportOverlay(map: MapLibreMap, onError: () => void) {
  let enabled = false;
  let disposed = false;
  let popup: Popup | undefined;
  const requested = new WeakSet<GeoJSONSource>();

  function update() {
    if (disposed || !map.getStyle()?.layers.length) return;
    for (const group of GROUPS) {
      const id = sourceId(group);
      const visible = enabled && (group === 'scheduled' || map.getZoom() >= OTHER_MIN_ZOOM);
      if (!map.getSource(id)) {
        if (!visible) continue;
        addAirportLayers(map, group);
      }
      const source = map.getSource<GeoJSONSource>(id);
      if (!source) continue;

      const layers = [`${id}-point`, `${id}-label`, ...(group === 'scheduled' ? [CLUSTERS, CLUSTER_COUNT] : [])];
      for (const layer of layers) map.setLayoutProperty(layer, 'visibility', visible ? 'visible' : 'none');

      if (!visible || requested.has(source)) continue;
      requested.add(source);
      void loadAirports(group).then((data) => {
        if (!disposed && map.getSource(id) === source) source.setData(data);
      }).catch(() => {
        requested.delete(source);
        if (enabled && !disposed && map.getSource(id) === source) onError();
      });
    }
  }

  function closePopup() {
    popup?.remove();
    popup = undefined;
  }

  function refreshStyle() {
    closePopup();
    update();
  }

  map.on('style.load', refreshStyle);
  map.on('zoomend', update);

  return {
    setEnabled(value: boolean) {
      enabled = value;
      if (!enabled) closePopup();
      update();
    },
    handleClick(event: MapMouseEvent) {
      if (!enabled) return false;
      const layers = [
        ...GROUPS.flatMap((group) => [`${sourceId(group)}-point`, `${sourceId(group)}-label`]),
        CLUSTERS, CLUSTER_COUNT,
      ].filter((id) => map.getLayer(id));
      if (!layers.length) return false;
      const { x, y } = event.point;
      const airport = map.queryRenderedFeatures([[x - 6, y - 6], [x + 6, y + 6]], { layers })[0];
      if (airport?.geometry.type !== 'Point') return false;

      const [longitude, latitude] = airport.geometry.coordinates;
      const wrappedLongitude = longitude + 360 * Math.round((event.lngLat.lng - longitude) / 360);
      const coordinates: [number, number] = [wrappedLongitude, latitude];
      closePopup();

      if (airport.properties.cluster) {
        const source = map.getSource<GeoJSONSource>(sourceId('scheduled'));
        void source?.getClusterExpansionZoom(airport.properties.cluster_id).then((zoom) => {
          if (enabled && !disposed && source === map.getSource(sourceId('scheduled'))) {
            map.easeTo({ center: coordinates, zoom });
          }
        }).catch(() => undefined);
        return true;
      }

      const content = document.createElement('div');
      content.className = 'travel-airport-detail';
      const name = document.createElement('strong');
      name.textContent = airport.properties.name;
      content.append(name);
      const codes = [airport.properties.iata, airport.properties.icao].filter(Boolean);
      if (codes.length) {
        const code = document.createElement('span');
        code.textContent = codes.join(' · ');
        content.append(code);
      }
      popup = new Popup({ offset: 9, closeOnClick: false, className: 'travel-airport-popup' })
        .setLngLat(coordinates).setDOMContent(content).addTo(map);
      popup.once('close', () => { popup = undefined; });
      return true;
    },
    closePopup,
    dispose() {
      disposed = true;
      closePopup();
      map.off('style.load', refreshStyle);
      map.off('zoomend', update);
    },
  };
}
