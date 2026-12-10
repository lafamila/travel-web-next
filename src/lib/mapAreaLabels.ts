import type { ExpressionSpecification, Map as MapLibreMap } from 'maplibre-gl';

const AREA_LABEL_LAYERS = new Set(['place', 'place_labels', 'boundary_labels']);
const KOREA_AREA_SOURCE = 'travel-korean-administrative-labels';
const KOREA_AREA_LABELS = [
  { level: 'province', minzoom: 5, maxzoom: 10, size: 14, padding: 7 },
  { level: 'district', minzoom: 8, maxzoom: 16, size: 12, padding: 5 },
];
const KOREA_AREA_ATTRIBUTION =
  '© <a href="https://sgis.mods.go.kr/">통계청 SGIS</a> · ' +
  '<a href="https://github.com/vuski/admdongkor">admdongkor</a> · ' +
  '<a href="https://github.com/DevMinGeonPark/mapcn-kr">mapcn-kr</a> · ' +
  '<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>';

export function localizeAreaLabels(map: MapLibreMap) {
  for (const layer of map.getStyle().layers) {
    if (layer.type !== 'symbol' || !AREA_LABEL_LAYERS.has(layer['source-layer'] ?? '')) continue;
    const original = layer.layout?.['text-field'];
    if (!original) continue;
    const koreanName: ExpressionSpecification = [
      'coalesce',
      ['get', 'name:ko'],
      ['get', 'name_ko'],
      '',
    ];
    map.setLayoutProperty(layer.id, 'text-field', [
      'case', ['!=', koreanName, ''], koreanName, original,
    ]);
  }
}

export function setKoreanAreaLabels(map: MapLibreMap, enabled: boolean) {
  const style = map.getStyle();
  if (!style?.layers.length) return;
  if (!map.getSource(KOREA_AREA_SOURCE)) {
    if (!enabled) return;
    map.addSource(KOREA_AREA_SOURCE, {
      type: 'geojson',
      data: '/maps/korea-admin-labels.geojson',
      attribution: KOREA_AREA_ATTRIBUTION,
    });
  }

  const night = Boolean(map.getSource('openmaptiles'));
  const font = night ? 'Noto Sans Bold' : 'noto_sans_bold';
  for (const { level, minzoom, maxzoom, size, padding } of KOREA_AREA_LABELS) {
    const id = `travel-korean-area-${level}`;
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, 'visibility', enabled ? 'visible' : 'none');
      continue;
    }
    map.addLayer({
      id, type: 'symbol', source: KOREA_AREA_SOURCE, minzoom, maxzoom,
      filter: ['==', ['get', 'level'], level],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': [font],
        'text-size': size,
        'text-padding': padding,
        visibility: enabled ? 'visible' : 'none',
      },
      paint: {
        'text-color': night ? '#e1e2df' : '#304a56',
        'text-halo-color': night ? '#202932' : '#f8fbf8',
        'text-halo-width': 1.4,
      },
    });
  }
}
