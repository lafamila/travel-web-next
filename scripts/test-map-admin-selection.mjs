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

const { containsAdminPoint, resolveAdminSelection } = await import('../src/lib/mapAdminSelection.ts');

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
