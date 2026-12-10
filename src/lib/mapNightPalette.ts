import type { Map as MapLibreMap } from 'maplibre-gl';

// Keep the provider's zoom expressions, geometries, labels, sprites and attribution.
// Only the default night basemap takes the atlas palette; the alternate style stays native.
export function applyNightPalette(map: MapLibreMap) {
  for (const layer of map.getStyle().layers) {
    if (layer.type === 'background') map.setPaintProperty(layer.id, 'background-color', '#242d39');
    if (layer.type === 'fill') {
      const source = layer['source-layer'];
      const color = source === 'water' ? '#101d30'
        : source === 'building' ? '#353d48'
        : source === 'landcover' || layer.id === 'landuse_park' ? '#2c383d'
        : source === 'landuse' ? '#28313d' : undefined;
      if (color) map.setPaintProperty(layer.id, 'fill-color', color);
    }
    if (layer.type === 'line') {
      const source = layer['source-layer'];
      const color = source === 'waterway' ? '#17263a' : source === 'boundary' ? '#67717e'
        : source === 'transportation' ? (/casing|dashline/.test(layer.id) ? '#343e4c'
          : /major|motorway/.test(layer.id) ? '#626b77' : '#404955') : undefined;
      if (color) map.setPaintProperty(layer.id, 'line-color', color);
    }
    if (layer.type === 'symbol' && layer.layout?.['text-field']) {
      map.setPaintProperty(layer.id, 'text-color', layer['source-layer'] === 'place' ? '#dcddda' : '#abb3ba');
      map.setPaintProperty(layer.id, 'text-halo-color', '#202932');
    }
  }
}
