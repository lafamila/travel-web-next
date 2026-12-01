#!/usr/bin/env node

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input.url;
  if (!url.startsWith('/maps/')) return nativeFetch(input, init);
  const data = await readFile(resolve(root, 'public', url.slice(1)));
  return new Response(data, { status: 200, headers: { 'content-type': 'application/json' } });
};

const { buildRegionRecommendationQuery, containsAdminPoint, getRegionSearchPoints, regionMemoTarget, resolveAdminSelection } = await import('../src/lib/mapAdminSelection.ts');

const selectionFor = (geometry, radiusKm = 40) => ({
  name: 'Test region',
  level: 'region',
  adminLevel: 1,
  geometry,
  searchAnchor: { longitude: geometry.coordinates[0][0][0], latitude: geometry.coordinates[0][0][1] },
  radiusKm,
  attribution: 'test',
  license: { name: 'test', url: 'https://example.com' },
  source: 'geoBoundaries',
});

const distanceKm = (left, right) => {
  const radians = (degrees) => degrees * Math.PI / 180;
  const longitudeDelta = ((right.longitude - left.longitude + 540) % 360) - 180;
  const latitudeDelta = radians(right.latitude - left.latitude);
  const longitudeRadians = radians(longitudeDelta);
  const value = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(left.latitude)) * Math.cos(radians(right.latitude))
      * Math.sin(longitudeRadians / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(value));
};

const inViewport = (point, viewport) => {
  if (point.latitude < viewport.swLat || point.latitude > viewport.neLat) return false;
  const longitude = ((point.longitude + 180) % 360 + 360) % 360 - 180;
  const west = ((viewport.swLng + 180) % 360 + 360) % 360 - 180;
  const east = ((viewport.neLng + 180) % 360 + 360) % 360 - 180;
  return west <= east
    ? longitude >= west && longitude <= east
    : longitude >= west || longitude <= east;
};

const polygonWithHole = {
  type: 'Polygon',
  coordinates: [
    [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
    [[3, 3], [7, 3], [7, 7], [3, 7], [3, 3]],
  ],
};
assert.equal(containsAdminPoint(polygonWithHole, 2, 2), true);
assert.equal(containsAdminPoint(polygonWithHole, 5, 5), false);
assert.equal(containsAdminPoint(polygonWithHole, 3, 5), true, 'hole boundary belongs to the polygon boundary');
assert.equal(containsAdminPoint(polygonWithHole, 12, 5), false);

const multiPolygon = {
  type: 'MultiPolygon',
  coordinates: [
    [[[20, 20], [22, 20], [22, 22], [20, 22], [20, 20]]],
    [[[30, 30], [32, 30], [32, 32], [30, 32], [30, 30]]],
  ],
};
assert.equal(containsAdminPoint(multiPolygon, 31, 31), true);
assert.equal(containsAdminPoint(multiPolygon, 25, 25), false);

const datelinePolygon = {
  type: 'Polygon',
  coordinates: [[[179, -1], [-179, -1], [-179, 1], [179, 1], [179, -1]]],
};
assert.equal(containsAdminPoint(datelinePolygon, 180, 0), true);
assert.equal(containsAdminPoint(datelinePolygon, 0, 0), false);

const holePoints = getRegionSearchPoints(
  selectionFor(polygonWithHole),
  { latitude: 2, longitude: 2 },
  { swLat: 1, swLng: 1, neLat: 2.5, neLng: 2.5 },
);
assert.equal(holePoints.length >= 2 && holePoints.length <= 5, true);
assert.equal(holePoints.every((point) => containsAdminPoint(polygonWithHole, point.longitude, point.latitude)), true);
assert.equal(
  holePoints.some((point) => !inViewport(point, { swLat: 1, swLng: 1, neLat: 2.5, neLng: 2.5 })),
  true,
  'an initial moderate-region sample should cover the region instead of being viewport-only',
);

const componentPoints = getRegionSearchPoints(
  selectionFor(multiPolygon),
  { latitude: 21, longitude: 21 },
);
assert.equal(componentPoints.some((point) => point.longitude < 25), true);
assert.equal(componentPoints.some((point) => point.longitude > 25), true, 'distinct components should receive anchors');

const sliver = {
  type: 'Polygon',
  coordinates: [[[0, 0], [20, 0], [20, 0.05], [0, 0.05], [0, 0]]],
};
const sliverPoints = getRegionSearchPoints(selectionFor(sliver), { latitude: 0.025, longitude: 10 });
assert.equal(Math.max(...sliverPoints.map((point) => point.longitude)) - Math.min(...sliverPoints.map((point) => point.longitude)) > 10, true);
assert.equal(sliverPoints.every((point) => containsAdminPoint(sliver, point.longitude, point.latitude)), true);

const tiny = {
  type: 'Polygon',
  coordinates: [[[0, 0], [0.001, 0], [0.001, 0.001], [0, 0.001], [0, 0]]],
};
const tinyPoints = getRegionSearchPoints(selectionFor(tiny, 0.1), { latitude: 0.0005, longitude: 0.0005 });
for (let left = 0; left < tinyPoints.length; left += 1) {
  for (let right = left + 1; right < tinyPoints.length; right += 1) {
    assert.equal(distanceKm(tinyPoints[left], tinyPoints[right]) >= 0.049, true, 'tiny anchors must not be near duplicates');
  }
}

const datelinePoints = getRegionSearchPoints(
  selectionFor(datelinePolygon),
  { latitude: 0, longitude: 180 },
);
assert.equal(datelinePoints.every((point) => containsAdminPoint(datelinePolygon, point.longitude, point.latitude)), true);
assert.equal(Math.max(...datelinePoints.map((point) => distanceKm(datelinePoints[0], point))) > 100, true);

const broadRegion = {
  type: 'Polygon',
  coordinates: [[[0, 0], [20, 0], [20, 10], [0, 10], [0, 0]]],
};
const initialBroadPoints = getRegionSearchPoints(
  selectionFor(broadRegion),
  { latitude: 5, longitude: 10 },
);
assert.deepEqual(initialBroadPoints[0], { latitude: 5, longitude: 10 }, 'initial moderate sampling includes the click/center');
assert.equal(
  initialBroadPoints.some((point) => distanceKm(point, initialBroadPoints[0]) > 500),
  true,
  'initial moderate sampling also spreads toward region edges',
);

const westViewport = { swLat: 2, swLng: 1, neLat: 8, neLng: 4 };
const eastViewport = { swLat: 2, swLng: 16, neLat: 8, neLng: 19 };
const queryAt = (area, bounds, follow = false) => buildRegionRecommendationQuery(area, {
  latitude: (bounds.swLat + bounds.neLat) / 2,
  longitude: (bounds.swLng + bounds.neLng) / 2,
  bounds,
}, follow);
const closeViewport = { ...westViewport, swLng: westViewport.swLng + 0.01, neLng: westViewport.neLng + 0.015 };
const regionalQuery = queryAt(selectionFor(broadRegion), westViewport);
assert.deepEqual(regionalQuery, queryAt(selectionFor(broadRegion), eastViewport), 'reselecting a moderate region uses the same whole-region snapshot');
const focusedQuery = queryAt(selectionFor(broadRegion, 400), westViewport, true);
assert.deepEqual(focusedQuery, queryAt(selectionFor(broadRegion, 400), closeViewport, true), 'sub-pixel and viewport-size drift should reuse a focused snapshot');
assert.notEqual(focusedQuery.key, queryAt(selectionFor(broadRegion, 400), eastViewport, true).key, 'different parts of a large region must have independent snapshots');
assert.ok(focusedQuery.points.every(p => containsAdminPoint(broadRegion, p.longitude, p.latitude)));
assert.equal(focusedQuery.areaName, undefined);
assert.equal(regionalQuery.areaName, 'Test region');
const crossing = { swLat: -0.15, neLat: 0.15, swLng: 179.8, neLng: -179.8 };
const unwrapped = { ...crossing, neLng: 180.2 };
const dateLineArea = { ...selectionFor(datelinePolygon, 150), searchAnchor: { latitude: 0, longitude: 179.97 } };
assert.deepEqual(queryAt(dateLineArea, crossing, true), queryAt(dateLineArea, unwrapped, true),
  'wrapped and unwrapped view bounds should produce the same DB query');
const westPanPoints = getRegionSearchPoints(
  selectionFor(broadRegion),
  { latitude: 5, longitude: 2.5 },
  westViewport,
  true,
);
const eastPanPoints = getRegionSearchPoints(
  selectionFor(broadRegion),
  { latitude: 5, longitude: 17.5 },
  eastViewport,
  true,
);
assert.deepEqual(westPanPoints[0], { latitude: 5, longitude: 2.5 }, 'pan refresh starts at the viewport center click');
assert.deepEqual(eastPanPoints[0], { latitude: 5, longitude: 17.5 });
assert.equal(westPanPoints.every((point) => inViewport(point, westViewport)), true);
assert.equal(eastPanPoints.every((point) => inViewport(point, eastViewport)), true);
assert.notDeepEqual(westPanPoints, eastPanPoints, 'substantial pans within one region must produce different anchors');

const narrowViewport = { swLat: 4.999, swLng: 9.999, neLat: 5.001, neLng: 10.001 };
const narrowPoints = getRegionSearchPoints(
  selectionFor(broadRegion),
  { latitude: 5, longitude: 10 },
  narrowViewport,
  true,
);
assert.deepEqual(narrowPoints[0], { latitude: 5, longitude: 10 });
assert.equal(narrowPoints.every((point) => inViewport(point, narrowViewport)), true);

const cityRegion = {
  type: 'Polygon',
  coordinates: [[[126.7, 37.3], [127.3, 37.3], [127.3, 37.7], [126.7, 37.7], [126.7, 37.3]]],
};
const cityViewport = { swLat: 37.49, swLng: 126.99, neLat: 37.505, neLng: 127.01 };
const cityPanPoints = getRegionSearchPoints(
  selectionFor(cityRegion, 30),
  { latitude: 37.4975, longitude: 127 },
  cityViewport,
  true,
);
assert.equal(cityPanPoints.length >= 3, true, 'a 1-2 km viewport should retain several useful anchors');
assert.equal(cityPanPoints.every((point) => inViewport(point, cityViewport)), true, 'focused anchors must stay inside the viewport');
assert.equal(cityPanPoints.every((point) => containsAdminPoint(cityRegion, point.longitude, point.latitude)), true);

const datelineViewport = { swLat: -0.5, swLng: 179.5, neLat: 0.5, neLng: -179.5 };
const datelinePanPoints = getRegionSearchPoints(
  selectionFor(datelinePolygon),
  { latitude: 0, longitude: -179.75 },
  datelineViewport,
  true,
);
assert.deepEqual(datelinePanPoints[0], { latitude: 0, longitude: -179.75 });
assert.equal(datelinePanPoints.every((point) => inViewport(point, datelineViewport)), true);
assert.equal(datelinePanPoints.every((point) => containsAdminPoint(datelinePolygon, point.longitude, point.latitude)), true);
assert.deepEqual(
  getRegionSearchPoints(selectionFor(datelinePolygon), { latitude: 0, longitude: -179.75 }, datelineViewport, true),
  datelinePanPoints,
  'sampling must be deterministic',
);

const largeViewport = { swLat: 2, swLng: 16, neLat: 8, neLng: 19 };
const largeRegionPoints = getRegionSearchPoints(
  selectionFor(broadRegion, 500),
  { latitude: 5, longitude: 17.5 },
  largeViewport,
);
assert.equal(largeRegionPoints.every((point) => inViewport(point, largeViewport)), true, 'large initial selections prioritize visible geometry');

const korea = await resolveAdminSelection(37.5665, 126.978, 3);
assert.equal(korea?.name, '대한민국');
assert.equal(korea?.adminLevel, 0);
assert.equal(korea?.source, 'mapcn-kr');
assert.equal(Number.isFinite(korea?.radiusKm) && korea.radiusKm > 0, true);
assert.equal(containsAdminPoint(korea.geometry, korea.searchAnchor.longitude, korea.searchAnchor.latitude), true);

const seoul = await resolveAdminSelection(37.5665, 126.978, 5);
assert.equal(seoul?.name, '서울특별시');
assert.equal(seoul?.adminLevel, 1);
assert.equal(seoul?.source, 'mapcn-kr');
assert.equal(Number.isFinite(seoul?.radiusKm) && seoul.radiusKm > 0, true);
assert.deepEqual(seoul?.searchAnchor, { longitude: 126.9915, latitude: 37.5514 });
assert.equal(containsAdminPoint(seoul.geometry, seoul.searchAnchor.longitude, seoul.searchAnchor.latitude), true);

const jungGu = await resolveAdminSelection(37.5665, 126.978, 9);
assert.equal(jungGu?.name, '중구');
assert.equal(jungGu?.adminLevel, 2);
assert.equal(Number.isFinite(jungGu?.radiusKm) && jungGu.radiusKm > 0, true);
assert.equal(containsAdminPoint(jungGu.geometry, jungGu.searchAnchor.longitude, jungGu.searchAnchor.latitude), true);
assert.deepEqual(regionMemoTarget(korea), { key: 'KOR:ADM0:KOR', name: '대한민국' });
assert.notEqual(regionMemoTarget(seoul).key, regionMemoTarget(jungGu).key);
const busanJungGu = await resolveAdminSelection(35.103, 129.0316, 12);
assert.equal(busanJungGu?.name, jungGu.name);
assert.notEqual(regionMemoTarget(busanJungGu).key, regionMemoTarget(jungGu).key);
const seoulCityHall = await resolveAdminSelection(37.565, 126.977, 13);
assert.equal(regionMemoTarget(seoulCityHall).key, regionMemoTarget(jungGu).key);
const seoulBounds = { swLat: 37.54, swLng: 126.95, neLat: 37.59, neLng: 127.02 };
assert.equal(
  buildRegionRecommendationQuery(jungGu, { latitude: 37.5665, longitude: 126.978, bounds: seoulBounds }).key,
  buildRegionRecommendationQuery(seoulCityHall, { latitude: 37.565, longitude: 126.977, bounds: seoulBounds }).key,
  'independent district selections must hit the same persistent recommendation list',
);
assert.equal(regionMemoTarget({ ...jungGu, code: undefined }), null, 'never bind by name or click as a fallback');
assert.equal(regionMemoTarget({ ...jungGu, code: '../bad' }), null);

if (process.env.ADMIN_SELECTION_TEST_NETWORK === '1') {
  const unitedStates = await resolveAdminSelection(38.9072, -77.0369, 3);
  assert.equal(unitedStates?.countryCode, 'USA');
  assert.equal(unitedStates?.adminLevel, 0);
  assert.equal(Number.isFinite(unitedStates?.radiusKm) && unitedStates.radiusKm > 0, true);
  assert.equal(containsAdminPoint(unitedStates.geometry, -77.0369, 38.9072), true);

  const districtOfColumbia = await resolveAdminSelection(38.9072, -77.0369, 5);
  assert.equal(districtOfColumbia?.name, 'District of Columbia');
  assert.equal(districtOfColumbia?.adminLevel, 1);
  assert.equal(Number.isFinite(districtOfColumbia?.radiusKm) && districtOfColumbia.radiusKm > 0, true);
  assert.equal(containsAdminPoint(districtOfColumbia.geometry, -77.0369, 38.9072), true);

  const dcDistrict = await resolveAdminSelection(38.9072, -77.0369, 8);
  assert.equal(dcDistrict?.countryCode, 'USA');
  assert.equal(dcDistrict?.adminLevel, 2);
  assert.equal(containsAdminPoint(dcDistrict.geometry, -77.0369, 38.9072), true);

  const ileDeFrance = await resolveAdminSelection(48.8566, 2.3522, 5);
  assert.equal(ileDeFrance?.countryCode, 'FRA');
  assert.equal(ileDeFrance?.adminLevel, 1);
  assert.equal(containsAdminPoint(ileDeFrance.geometry, 2.3522, 48.8566), true);

  assert.equal(await resolveAdminSelection(12.5211, -69.9683, 5), null, 'missing ADM1 must not fall back');
}

console.log('mapAdminSelection tests passed');
