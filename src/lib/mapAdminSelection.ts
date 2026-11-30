export type AdminGeometry = GeoJSON.Polygon | GeoJSON.MultiPolygon;

export interface AdminSelection {
  name: string;
  level: 'country' | 'region' | 'district';
  adminLevel: 0 | 1 | 2;
  geometry: AdminGeometry;
  countryCode?: string;
  code?: string;
  searchAnchor: { longitude: number; latitude: number };
  radiusKm: number;
  attribution: string;
  license: { name: string; url: string };
  source: 'mapcn-kr' | 'geoBoundaries';
}

type Properties = Record<string, unknown>;
type AdminFeature = GeoJSON.Feature<AdminGeometry, Properties>;
type AdminCollection = GeoJSON.FeatureCollection<AdminGeometry, Properties>;
type LabelCollection = GeoJSON.FeatureCollection<GeoJSON.Point, { name: string; level: string }>;

interface WorldLevel {
  url: string;
  licenseName: string;
  licenseUrl: string;
  source: string;
  year: string;
}

interface WorldCountry {
  countryName: string;
  bounds: [number, number, number, number];
  levels: Partial<Record<'0' | '1' | '2', WorldLevel>>;
}

interface WorldIndex {
  version: 1;
  tileSize: number;
  countries: Record<string, WorldCountry>;
  tiles: Record<string, string[]>;
}

type Position = [number, number];
type RingRelation = 'outside' | 'inside' | 'boundary';

const KOREA_MAX_SIDO_ZOOM = 7;
const KOREA_MIN_SIDO_ZOOM = 4;
const KOREA_CANDIDATE_BOUNDS = [124.5, 33, 131, 38.7] as const;
const WORLD_ADM1_ZOOM = 4;
const WORLD_ADM2_ZOOM = 7;
const EARTH_RADIUS_KM = 6371.0088;
const WORLD_INDEX_URL = '/maps/admin-world-index.json';
const KOREA_ATTRIBUTION = '© 통계청 SGIS · vuski/admdongkor · mapcn-kr';
const KOREA_LICENSE_URL = 'https://creativecommons.org/licenses/by/4.0/';
const jsonCache = new Map<string, unknown>();

async function loadJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  if (jsonCache.has(url)) return jsonCache.get(url) as T;

  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Administrative boundary data returned ${response.status}: ${url}`);
  const value: T = await response.json();
  if (url.startsWith('/maps/')) jsonCache.set(url, value);
  return value;
}

function normalizeLongitude(longitude: number) {
  const normalized = ((longitude + 180) % 360 + 360) % 360 - 180;
  return normalized === -180 && longitude > 0 ? 180 : normalized;
}

function unwrapRing(ring: GeoJSON.Position[]): Position[] {
  if (!ring.length) return [];
  const unwrapped: Position[] = [[ring[0][0], ring[0][1]]];
  for (let index = 1; index < ring.length; index += 1) {
    const previous = unwrapped[index - 1][0];
    let longitude = ring[index][0];
    while (longitude - previous > 180) longitude -= 360;
    while (longitude - previous < -180) longitude += 360;
    unwrapped.push([longitude, ring[index][1]]);
  }
  return unwrapped;
}

function pointOnSegment(point: Position, start: Position, end: Position) {
  const cross = (point[1] - start[1]) * (end[0] - start[0])
    - (point[0] - start[0]) * (end[1] - start[1]);
  const tolerance = 1e-10 * Math.max(1, Math.abs(end[0] - start[0]), Math.abs(end[1] - start[1]));
  if (Math.abs(cross) > tolerance) return false;
  return point[0] >= Math.min(start[0], end[0]) - tolerance
    && point[0] <= Math.max(start[0], end[0]) + tolerance
    && point[1] >= Math.min(start[1], end[1]) - tolerance
    && point[1] <= Math.max(start[1], end[1]) + tolerance;
}

function ringRelation(ring: GeoJSON.Position[], longitude: number, latitude: number): RingRelation {
  const coordinates = unwrapRing(ring);
  if (coordinates.length < 3) return 'outside';
  const averageLongitude = coordinates.reduce((sum, point) => sum + point[0], 0) / coordinates.length;
  const point: Position = [longitude + 360 * Math.round((averageLongitude - longitude) / 360), latitude];
  let inside = false;

  for (let index = 0, previous = coordinates.length - 1; index < coordinates.length; previous = index, index += 1) {
    const start = coordinates[previous];
    const end = coordinates[index];
    if (pointOnSegment(point, start, end)) return 'boundary';
    if ((start[1] > latitude) !== (end[1] > latitude)) {
      const intersection = start[0]
        + ((latitude - start[1]) * (end[0] - start[0])) / (end[1] - start[1]);
      if (point[0] < intersection) inside = !inside;
    }
  }
  return inside ? 'inside' : 'outside';
}

function polygonContains(rings: GeoJSON.Position[][], longitude: number, latitude: number) {
  if (!rings.length) return false;
  const exterior = ringRelation(rings[0], longitude, latitude);
  if (exterior === 'outside') return false;
  if (exterior === 'boundary') return true;
  for (const hole of rings.slice(1)) {
    const relation = ringRelation(hole, longitude, latitude);
    if (relation === 'boundary') return true;
    if (relation === 'inside') return false;
  }
  return true;
}

export function containsAdminPoint(
  geometry: AdminGeometry,
  longitude: number,
  latitude: number,
): boolean {
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return false;
  const normalizedLongitude = normalizeLongitude(longitude);
  if (geometry.type === 'Polygon') {
    return polygonContains(geometry.coordinates, normalizedLongitude, latitude);
  }
  return geometry.coordinates.some((polygon) => polygonContains(polygon, normalizedLongitude, latitude));
}

function isAdminGeometry(geometry: GeoJSON.Geometry | null): geometry is AdminGeometry {
  return geometry?.type === 'Polygon' || geometry?.type === 'MultiPolygon';
}

function containingFeature(collection: AdminCollection, longitude: number, latitude: number) {
  return collection.features.find((feature) => (
    isAdminGeometry(feature.geometry)
    && containsAdminPoint(feature.geometry, longitude, latitude)
  ));
}

function scanlineIntersections(ring: GeoJSON.Position[], latitude: number, reference: number) {
  const coordinates = unwrapRing(ring);
  if (!coordinates.length) return [];
  const average = coordinates.reduce((sum, point) => sum + point[0], 0) / coordinates.length;
  const shift = 360 * Math.round((reference - average) / 360);
  const intersections: number[] = [];
  for (let index = 0, previous = coordinates.length - 1; index < coordinates.length; previous = index, index += 1) {
    const start = coordinates[previous];
    const end = coordinates[index];
    if ((start[1] > latitude) === (end[1] > latitude)) continue;
    intersections.push(
      start[0] + shift + ((latitude - start[1]) * (end[0] - start[0])) / (end[1] - start[1]),
    );
  }
  return intersections;
}

function polygonAnchor(rings: GeoJSON.Position[][]): { point: Position; width: number } | null {
  if (!rings[0]?.length) return null;
  const exterior = unwrapRing(rings[0]);
  let [minLongitude, minLatitude] = exterior[0];
  let [maxLongitude, maxLatitude] = exterior[0];
  for (const [longitude, latitude] of exterior) {
    minLongitude = Math.min(minLongitude, longitude);
    maxLongitude = Math.max(maxLongitude, longitude);
    minLatitude = Math.min(minLatitude, latitude);
    maxLatitude = Math.max(maxLatitude, latitude);
  }
  const reference = (minLongitude + maxLongitude) / 2;
  let best: { point: Position; width: number } | null = null;

  for (let step = 1; step < 32; step += 1) {
    const latitude = minLatitude + ((maxLatitude - minLatitude) * step) / 32 + 1e-12;
    const intersections = rings
      .flatMap((ring) => scanlineIntersections(ring, latitude, reference))
      .sort((left, right) => left - right);
    for (let index = 0; index + 1 < intersections.length; index += 2) {
      const width = intersections[index + 1] - intersections[index];
      if (width <= (best?.width ?? 0)) continue;
      best = { point: [(intersections[index] + intersections[index + 1]) / 2, latitude], width };
    }
  }
  return best;
}

function geometryAnchor(geometry: AdminGeometry, fallback: Position): Position {
  // Wide areas search around the click; an interior anchor would not be used.
  if (approximateRadiusKm(geometry, fallback) > 100) return fallback;
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const candidates = polygons
    .map(polygonAnchor)
    .filter((candidate): candidate is NonNullable<typeof candidate> => candidate !== null)
    .sort((left, right) => right.width - left.width);
  for (const candidate of candidates) {
    const point: Position = [normalizeLongitude(candidate.point[0]), candidate.point[1]];
    if (containsAdminPoint(geometry, point[0], point[1])) return point;
  }
  return fallback;
}

function haversineDistance(left: Position, right: Position) {
  const toRadians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDelta = toRadians(right[1] - left[1]);
  const longitudeDelta = toRadians(normalizeLongitude(right[0] - left[0]));
  const leftLatitude = toRadians(left[1]);
  const rightLatitude = toRadians(right[1]);
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(leftLatitude) * Math.cos(rightLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

function visitPositions(value: GeoJSON.Position | GeoJSON.Position[] | GeoJSON.Position[][] | GeoJSON.Position[][][], visit: (point: Position) => void) {
  if (typeof value[0] === 'number') {
    visit(value as Position);
    return;
  }
  for (const child of value as GeoJSON.Position[] | GeoJSON.Position[][] | GeoJSON.Position[][][]) {
    visitPositions(child, visit);
  }
}

function approximateRadiusKm(geometry: AdminGeometry, anchor: Position) {
  let radius = 0;
  visitPositions(geometry.coordinates, (point) => {
    radius = Math.max(radius, haversineDistance(anchor, point));
  });
  return Math.round(radius * 10) / 10;
}

function worldAdminLevel(zoom: number): 0 | 1 | 2 {
  if (zoom >= WORLD_ADM2_ZOOM) return 2;
  if (zoom >= WORLD_ADM1_ZOOM) return 1;
  return 0;
}

function worldTileKey(index: WorldIndex, longitude: number, latitude: number) {
  const longitudeTile = Math.max(0, Math.min(35, Math.floor((longitude + 180) / index.tileSize)));
  const latitudeTile = Math.max(0, Math.min(17, Math.floor((latitude + 90) / index.tileSize)));
  return `${latitudeTile},${longitudeTile}`;
}

function boundsArea(country: WorldCountry) {
  const [minLongitude, minLatitude, maxLongitude, maxLatitude] = country.bounds;
  return (maxLongitude - minLongitude) * (maxLatitude - minLatitude);
}

function boundsContain(
  bounds: readonly [number, number, number, number],
  longitude: number,
  latitude: number,
) {
  if (latitude < bounds[1] || latitude > bounds[3]) return false;
  return [longitude, longitude - 360, longitude + 360]
    .some((candidate) => candidate >= bounds[0] && candidate <= bounds[2]);
}

function collectionGeometry(collection: AdminCollection): GeoJSON.MultiPolygon {
  return {
    type: 'MultiPolygon',
    coordinates: collection.features.flatMap((feature) => (
      feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates
    )),
  };
}

async function koreanAnchor(feature: AdminFeature, level: 'province' | 'district', fallback: Position, signal?: AbortSignal) {
  const labels = await loadJson<LabelCollection>('/maps/korea-admin-labels.geojson', signal);
  const name = level === 'province' ? feature.properties.sidonm : feature.properties.sggnm;
  const label = labels.features.find((candidate) => (
    candidate.properties.level === level
    && candidate.properties.name === name
    && containsAdminPoint(feature.geometry, candidate.geometry.coordinates[0], candidate.geometry.coordinates[1])
  ));
  return label ? label.geometry.coordinates as Position : geometryAnchor(feature.geometry, fallback);
}

async function resolveKorea(
  latitude: number,
  longitude: number,
  zoom: number,
  signal?: AbortSignal,
): Promise<AdminSelection | null> {
  const sido = zoom < KOREA_MAX_SIDO_ZOOM;
  const collection = await loadJson<AdminCollection>(`/maps/admin-korea-${sido ? 'sido' : 'sgg'}.geojson`, signal);
  const feature = containingFeature(collection, longitude, latitude);
  if (!feature) return null;
  if (zoom < KOREA_MIN_SIDO_ZOOM) {
    const geometry = collectionGeometry(collection);
    const anchor = geometryAnchor(geometry, [longitude, latitude]);
    return {
      name: '대한민국',
      level: 'country',
      adminLevel: 0,
      geometry,
      countryCode: 'KOR',
      code: 'KOR',
      searchAnchor: { longitude: anchor[0], latitude: anchor[1] },
      radiusKm: approximateRadiusKm(geometry, anchor),
      attribution: KOREA_ATTRIBUTION,
      license: { name: 'CC BY 4.0', url: KOREA_LICENSE_URL },
      source: 'mapcn-kr',
    };
  }
  const nameValue = sido ? feature.properties.sidonm : feature.properties.sggnm;
  if (typeof nameValue !== 'string' || !nameValue) return null;
  const anchor = await koreanAnchor(feature, sido ? 'province' : 'district', [longitude, latitude], signal);
  return {
    name: nameValue,
    level: sido ? 'region' : 'district',
    adminLevel: sido ? 1 : 2,
    geometry: feature.geometry,
    countryCode: 'KOR',
    code: String(sido ? feature.properties.sido : feature.properties.sgg),
    searchAnchor: { longitude: anchor[0], latitude: anchor[1] },
    radiusKm: approximateRadiusKm(feature.geometry, anchor),
    attribution: KOREA_ATTRIBUTION,
    license: { name: 'CC BY 4.0', url: KOREA_LICENSE_URL },
    source: 'mapcn-kr',
  };
}

function worldFeatureName(feature: AdminFeature, country: WorldCountry, level: 0 | 1 | 2) {
  const shapeName = feature.properties.shapeName;
  if (typeof shapeName === 'string' && shapeName) return shapeName;
  return level === 0 ? country.countryName : null;
}

async function resolveWorldCountry(
  index: WorldIndex,
  iso: string,
  latitude: number,
  longitude: number,
  zoom: number,
  signal?: AbortSignal,
): Promise<AdminSelection | null | undefined> {
  const country = index.countries[iso];
  const countryLevel = country?.levels['0'];
  if (!country || !countryLevel) return undefined;
  const countryCollection = await loadJson<AdminCollection>(countryLevel.url, signal);
  const countryFeature = containingFeature(countryCollection, longitude, latitude);
  if (!countryFeature) return undefined;

  const adminLevel = worldAdminLevel(zoom);
  const levelMetadata = country.levels[String(adminLevel) as '0' | '1' | '2'];
  if (!levelMetadata) return null;
  const feature = adminLevel === 0
    ? countryFeature
    : containingFeature(await loadJson<AdminCollection>(levelMetadata.url, signal), longitude, latitude);
  if (!feature) return null;
  const name = worldFeatureName(feature, country, adminLevel);
  if (!name) return null;
  const anchor = geometryAnchor(feature.geometry, [longitude, latitude]);
  const shapeCode = feature.properties.shapeISO || feature.properties.shapeID;
  return {
    name,
    level: adminLevel === 0 ? 'country' : adminLevel === 1 ? 'region' : 'district',
    adminLevel,
    geometry: feature.geometry,
    countryCode: iso,
    code: typeof shapeCode === 'string' && shapeCode ? shapeCode : undefined,
    searchAnchor: { longitude: anchor[0], latitude: anchor[1] },
    radiusKm: approximateRadiusKm(feature.geometry, anchor),
    attribution: `geoBoundaries · ${levelMetadata.source}`,
    license: { name: levelMetadata.licenseName, url: levelMetadata.licenseUrl },
    source: 'geoBoundaries',
  };
}

export async function resolveAdminSelection(
  latitude: number,
  longitude: number,
  zoom: number,
  signal?: AbortSignal,
): Promise<AdminSelection | null> {
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) return null;
  if (!Number.isFinite(longitude) || !Number.isFinite(zoom)) return null;
  signal?.throwIfAborted();
  const normalizedLongitude = normalizeLongitude(longitude);
  if (boundsContain(KOREA_CANDIDATE_BOUNDS, normalizedLongitude, latitude)) {
    const korea = await resolveKorea(latitude, normalizedLongitude, zoom, signal);
    if (korea) return korea;
  }
  const index = await loadJson<WorldIndex>(WORLD_INDEX_URL, signal);
  const candidates = [...(index.tiles[worldTileKey(index, normalizedLongitude, latitude)] ?? [])]
    .filter((iso) => (
      iso !== 'KOR'
      && index.countries[iso]?.bounds
      && boundsContain(index.countries[iso].bounds, normalizedLongitude, latitude)
    ))
    .sort((left, right) => boundsArea(index.countries[left]) - boundsArea(index.countries[right]) || left.localeCompare(right));

  for (const iso of candidates) {
    signal?.throwIfAborted();
    const selection = await resolveWorldCountry(index, iso, latitude, normalizedLongitude, zoom, signal);
    if (selection !== undefined) return selection;
  }
  return null;
}
