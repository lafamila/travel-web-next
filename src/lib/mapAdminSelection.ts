export type AdminGeometry = GeoJSON.Polygon | GeoJSON.MultiPolygon;
export type RegionSelectionMode = 'saved' | 'discover';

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

// Names, click coordinates and search anchors can change without changing the region.
export function regionMemoTarget(region: AdminSelection | null) {
  if (!region || !region.countryCode || !/^[A-Z]{3}$/.test(region.countryCode)) return null;
  const code = region.adminLevel === 0 ? region.countryCode : region.code;
  if (!code || !/^[A-Za-z0-9._-]+$/.test(code)) return null;
  const key = `${region.countryCode}:ADM${region.adminLevel}:${code}`;
  return `region:${key}`.length <= 255 ? { key, name: region.name } : null;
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

// Boundary data is immutable. Reuse the unwrapped ring for every candidate
// point and scanline while its polygon remains in use.
const ringCache = new WeakMap<GeoJSON.Position[], { coordinates: Position[]; meanLongitude: number }>();
function preparedRing(ring: GeoJSON.Position[]) {
  const existing = ringCache.get(ring);
  if (existing) return existing;
  const coordinates = unwrapRing(ring);
  const meanLongitude = coordinates.reduce((sum, point) => sum + point[0], 0) / (coordinates.length || 1);
  const prepared = { coordinates, meanLongitude };
  ringCache.set(ring, prepared);
  return prepared;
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
  const { coordinates, meanLongitude } = preparedRing(ring);
  if (coordinates.length < 3) return 'outside';
  const point: Position = [longitude + 360 * Math.round((meanLongitude - longitude) / 360), latitude];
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
  const { coordinates, meanLongitude } = preparedRing(ring);
  if (!coordinates.length) return [];
  const shift = 360 * Math.round((reference - meanLongitude) / 360);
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

interface SearchPolygon {
  rings: GeoJSON.Position[][];
  minLongitude: number;
  maxLongitude: number;
  minLatitude: number;
  maxLatitude: number;
  reference: number;
  areaScore: number;
}

interface SearchCandidate {
  point: Position;
  component: number;
  chordKm: number;
  areaScore: number;
  inViewport: boolean;
  clickDistanceKm: number;
}

function viewportLongitudeIntervals(
  viewport: { swLng: number; neLng: number },
  reference: number,
): Array<[number, number]> {
  const rawSpan = viewport.neLng - viewport.swLng;
  if (Math.abs(rawSpan) >= 359.999999) return [[reference - 180, reference + 180]];
  const span = ((rawSpan % 360) + 360) % 360;
  if (span === 0) return [];
  const start = normalizeLongitude(viewport.swLng);
  const alignedStart = start + 360 * Math.round((reference - start - span / 2) / 360);
  return [-360, 0, 360].map((shift) => [alignedStart + shift, alignedStart + shift + span]);
}

export function viewportContains(
  viewport: { swLat: number; swLng: number; neLat: number; neLng: number } | null | undefined,
  point: Position,
) {
  if (!viewport || point[1] < viewport.swLat || point[1] > viewport.neLat) return false;
  const rawSpan = viewport.neLng - viewport.swLng;
  if (Math.abs(rawSpan) >= 359.999999) return true;
  const span = ((rawSpan % 360) + 360) % 360;
  const offset = ((normalizeLongitude(point[0]) - normalizeLongitude(viewport.swLng)) % 360 + 360) % 360;
  return offset <= span;
}

function searchPolygons(geometry: AdminGeometry): SearchPolygon[] {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.flatMap((rings) => {
    if (!rings[0] || rings[0].length < 3) return [];
    const exterior = unwrapRing(rings[0]);
    let minLongitude = exterior[0][0];
    let maxLongitude = exterior[0][0];
    let minLatitude = exterior[0][1];
    let maxLatitude = exterior[0][1];
    for (const [longitude, latitude] of exterior) {
      minLongitude = Math.min(minLongitude, longitude);
      maxLongitude = Math.max(maxLongitude, longitude);
      minLatitude = Math.min(minLatitude, latitude);
      maxLatitude = Math.max(maxLatitude, latitude);
    }
    const reference = (minLongitude + maxLongitude) / 2;
    const longitudeKm = (maxLongitude - minLongitude)
      * 111.32 * Math.max(0.01, Math.cos(((minLatitude + maxLatitude) / 2) * Math.PI / 180));
    const latitudeKm = (maxLatitude - minLatitude) * 110.574;
    return [{
      rings,
      minLongitude,
      maxLongitude,
      minLatitude,
      maxLatitude,
      reference,
      areaScore: longitudeKm * latitudeKm,
    }];
  });
}

function polygonIntersectsViewport(
  polygon: SearchPolygon,
  viewport: { swLat: number; swLng: number; neLat: number; neLng: number } | null | undefined,
) {
  if (!viewport || polygon.maxLatitude < viewport.swLat || polygon.minLatitude > viewport.neLat) return false;
  return viewportLongitudeIntervals(viewport, polygon.reference)
    .some(([start, end]) => end >= polygon.minLongitude && start <= polygon.maxLongitude);
}

function uniqueLatitudes(values: number[]) {
  const result: number[] = [];
  for (const value of values) {
    if (Number.isFinite(value) && !result.some((existing) => Math.abs(existing - value) < 1e-10)) {
      result.push(value);
    }
  }
  return result;
}

function candidateSegments(
  polygon: SearchPolygon,
  latitude: number,
  viewport: { swLng: number; neLng: number } | null,
) {
  const intersections = polygon.rings
    .flatMap((ring) => scanlineIntersections(ring, latitude, polygon.reference))
    .sort((left, right) => left - right);
  const segments: Array<[number, number]> = [];
  for (let index = 0; index + 1 < intersections.length; index += 2) {
    const start = intersections[index];
    const end = intersections[index + 1];
    if (end - start <= 1e-12) continue;
    if (!viewport) {
      segments.push([start, end]);
      continue;
    }
    for (const [viewportStart, viewportEnd] of viewportLongitudeIntervals(viewport, polygon.reference)) {
      const clippedStart = Math.max(start, viewportStart);
      const clippedEnd = Math.min(end, viewportEnd);
      if (clippedEnd - clippedStart > 1e-12) segments.push([clippedStart, clippedEnd]);
    }
  }
  return segments.sort((left, right) => (right[1] - right[0]) - (left[1] - left[0])).slice(0, 6);
}

function polygonCandidates(
  polygon: SearchPolygon,
  component: number,
  click: Position,
  viewport: { swLat: number; swLng: number; neLat: number; neLng: number } | null,
  viewportOnly: boolean,
) {
  const latitudeSpan = polygon.maxLatitude - polygon.minLatitude;
  if (latitudeSpan <= 0) return [];
  const fractions = [0.5, 0.25, 0.75, 0.125, 0.875, 0.375, 0.625];
  const fullLatitudes = fractions.map((fraction) => polygon.minLatitude + latitudeSpan * fraction);
  const viewportMin = viewport ? Math.max(polygon.minLatitude, viewport.swLat) : 0;
  const viewportMax = viewport ? Math.min(polygon.maxLatitude, viewport.neLat) : -1;
  const viewportSpan = viewportMax - viewportMin;
  const visibleLatitudes = viewportSpan > 0
    ? uniqueLatitudes([
      Math.max(viewportMin + viewportSpan * 1e-6, Math.min(viewportMax - viewportSpan * 1e-6, click[1])),
      viewportMin + viewportSpan * 0.5,
      viewportMin + viewportSpan * 0.25,
      viewportMin + viewportSpan * 0.75,
    ])
    : [];
  const candidates: SearchCandidate[] = [];

  const append = (latitude: number, clipToViewport: boolean) => {
    const segments = candidateSegments(polygon, latitude, clipToViewport && viewport ? viewport : null);
    for (const [start, end] of segments) {
      const chordKm = haversineDistance([start, latitude], [end, latitude]);
      for (const fraction of [0.5, 0.15, 0.85]) {
        const longitude = start + (end - start) * fraction;
        const point: Position = [normalizeLongitude(longitude), latitude];
        candidates.push({
          point,
          component,
          chordKm,
          areaScore: polygon.areaScore,
          inViewport: viewportContains(viewport, point),
          clickDistanceKm: haversineDistance(click, point),
        });
      }
    }
  };
  for (const latitude of visibleLatitudes) append(latitude, true);
  if (!viewportOnly) {
    for (const latitude of fullLatitudes) append(latitude, false);
  }
  return candidates;
}

/**
 * Returns a small set of deterministic, well-separated interior search anchors.
 * Initial small/moderate-region searches start at the valid click and then
 * spread toward the region's edges. Large regions use representative interior
 * chords in the visible intersection. Pan refreshes start at the valid viewport
 * center click and spread within the clipped viewport intersection.
 */
export function getRegionSearchPoints(
  area: AdminSelection,
  click: { latitude: number; longitude: number },
  viewport?: { swLat: number; swLng: number; neLat: number; neLng: number } | null,
  prioritizeViewport = false,
): { latitude: number; longitude: number }[] {
  const clickPoint: Position = [normalizeLongitude(click.longitude), click.latitude];
  const visibleViewport = viewport
    && Number.isFinite(viewport.swLat) && Number.isFinite(viewport.swLng)
    && Number.isFinite(viewport.neLat) && Number.isFinite(viewport.neLng)
    && viewport.swLat <= viewport.neLat
    ? viewport
    : null;
  const largeRegion = area.radiusKm > 50;
  const viewportFocused = Boolean(visibleViewport && (largeRegion || prioritizeViewport));
  const polygons = searchPolygons(area.geometry);
  const componentOrder = polygons
    .map((polygon, component) => ({
      component,
      visible: polygonIntersectsViewport(polygon, visibleViewport),
      areaScore: polygon.areaScore,
    }))
    .sort((left, right) => (
      (viewportFocused ? Number(right.visible) - Number(left.visible) : 0)
      || right.areaScore - left.areaScore
      || left.component - right.component
    ))
    .slice(0, 8);

  let candidates = componentOrder.flatMap(({ component }) => (
    polygonCandidates(
      polygons[component],
      component,
      clickPoint,
      visibleViewport,
      Boolean(prioritizeViewport && visibleViewport),
    )
  ));
  if (prioritizeViewport && visibleViewport) {
    candidates = candidates.filter((candidate) => candidate.inViewport);
  }
  // Capping the pool keeps pathological coastlines and hole-heavy data predictable.
  candidates = candidates
    .sort((left, right) => (
      (viewportFocused ? Number(right.inViewport) - Number(left.inViewport) : 0)
      || right.areaScore - left.areaScore
      || right.chordKm - left.chordKm
      || left.clickDistanceKm - right.clickDistanceKm
      || left.component - right.component
      || left.point[1] - right.point[1]
      || left.point[0] - right.point[0]
    ))
    .slice(0, 600);

  const validCandidate = (candidate: SearchCandidate) => {
    const polygon = polygons[candidate.component];
    return Boolean(polygon && polygonContains(
      polygon.rings,
      candidate.point[0],
      candidate.point[1],
    ));
  };
  const selected: SearchCandidate[] = [];
  const viewportDiagonalKm = visibleViewport
    ? haversineDistance(
      [visibleViewport.swLng, visibleViewport.swLat],
      [visibleViewport.neLng, visibleViewport.neLat],
    )
    : 0;
  const clippedCandidateRadiusKm = viewportFocused
    ? candidates.reduce((maximum, candidate) => (
      candidate.inViewport ? Math.max(maximum, candidate.clickDistanceKm) : maximum
    ), 0)
    : 0;
  const separationScaleKm = viewportFocused
    ? Math.min(viewportDiagonalKm, clippedCandidateRadiusKm * 2 || viewportDiagonalKm)
    : Math.max(0, area.radiusKm);
  const minimumSeparationKm = Math.max(0.03, Math.min(5, separationScaleKm * 0.12));

  const clickComponent = polygons.findIndex((polygon) => (
    polygonContains(polygon.rings, clickPoint[0], clickPoint[1])
  ));
  const includeClickFirst = prioritizeViewport || (!largeRegion && !viewportFocused);
  if (includeClickFirst) {
    if (clickComponent >= 0 && (!visibleViewport || viewportContains(visibleViewport, clickPoint))) {
      selected.push({
        point: clickPoint,
        component: clickComponent,
        chordKm: 0,
        areaScore: polygons[clickComponent].areaScore,
        inViewport: viewportContains(visibleViewport, clickPoint),
        clickDistanceKm: 0,
      });
    }
  }

  while (selected.length < 5) {
    const seenComponents = new Set(selected.map((candidate) => candidate.component));
    let best: SearchCandidate | null = null;
    let bestScore = -Infinity;
    for (const candidate of candidates) {
      const separation = selected.length
        ? Math.min(...selected.map((existing) => haversineDistance(existing.point, candidate.point)))
        : Infinity;
      if (selected.length && separation < minimumSeparationKm) continue;
      let score: number;
      if (!selected.length) {
        const representativeSize = Math.sqrt(Math.max(0, candidate.areaScore));
        score = candidate.chordKm + representativeSize * 0.25;
        if (viewportFocused) {
          score += candidate.inViewport ? 1_000_000 : 0;
          score -= candidate.clickDistanceKm * 0.2;
        }
      } else {
        score = separation + candidate.chordKm * 0.02;
        if (!seenComponents.has(candidate.component)) score += Math.max(10, area.radiusKm * 0.5);
        if (viewportFocused && candidate.inViewport) score += 1_000_000;
      }
      if (score > bestScore) {
        best = candidate;
        bestScore = score;
      }
    }
    if (!best || !validCandidate(best)) {
      if (best) candidates = candidates.filter((candidate) => candidate !== best);
      else break;
      continue;
    }
    selected.push(best);
    candidates = candidates.filter((candidate) => candidate !== best);
  }

  if (!selected.length) {
    const fallbacks: Position[] = [
      [normalizeLongitude(area.searchAnchor.longitude), area.searchAnchor.latitude],
      clickPoint,
    ];
    const fallback = fallbacks.find((point) => containsAdminPoint(area.geometry, point[0], point[1]));
    if (fallback) {
      return [{ longitude: fallback[0], latitude: fallback[1] }];
    }
  }
  return selected.map(({ point }) => ({ longitude: point[0], latitude: point[1] }));
}

type RecommendationBounds = { swLat: number; swLng: number; neLat: number; neLng: number };
type RecommendationPoint = { latitude: number; longitude: number };

// Nearby views sample the same geographic window instead of generating new DB keys
// from fractional zoom, device pixels or tiny changes in a pointer's position.
function samplingAxis(center: number, span: number, maximum: number) {
  const level = Math.max(0, Math.min(22, Math.round(Math.log2(maximum / Math.max(span, 0.00001)))));
  const size = maximum / (2 ** level);
  const step = size / 2;
  return { center: Math.round(center / step) * step, size };
}

export function buildRegionRecommendationQuery(
  area: AdminSelection,
  location: RecommendationPoint & { bounds: RecommendationBounds },
  followViewport = false,
) {
  const { bounds } = location;
  const rawWidth = bounds.neLng - bounds.swLng;
  const width = Math.abs(rawWidth) >= 360 ? 360 : ((rawWidth % 360) + 360) % 360;
  const height = Math.max(0, bounds.neLat - bounds.swLat);
  const x = samplingAxis(normalizeLongitude(bounds.swLng + width / 2), width, 360);
  const y = samplingAxis((bounds.neLat + bounds.swLat) / 2, height, 180);
  const center = { latitude: y.center, longitude: normalizeLongitude(x.center) };
  const window = {
    swLat: Math.max(-90, y.center - y.size / 2), neLat: Math.min(90, y.center + y.size / 2),
    swLng: center.longitude - x.size / 2, neLng: center.longitude + x.size / 2,
  };
  const scaleX = 111.32 * Math.cos(y.center * Math.PI / 180);
  const widthKm = x.size * scaleX;
  const heightKm = (window.neLat - window.swLat) * 111.32;
  const wholeRegion = area.radiusKm <= 50 && (!followViewport || 2 * area.radiusKm <= Math.min(widthKm, heightKm));
  const radius = wholeRegion ? area.radiusKm : Math.min(area.radiusKm, Math.hypot(widthKm, heightKm) / 2);
  const radiusKm = Math.max(0.25, Math.min(50, Math.ceil(radius * 10) / 10));
  let points = wholeRegion
    ? getRegionSearchPoints(area, area.searchAnchor)
    : getRegionSearchPoints({ ...area, radiusKm }, center, window, true)
      .filter(({ latitude, longitude }) => viewportContains(window, [longitude, latitude]));
  // For a thin sliver at the very edge of a view the snapped window can miss
  // the entire polygon. Never substitute the (possibly distant) city centroid.
  if (!points.length) points = [{ latitude: location.latitude, longitude: normalizeLongitude(location.longitude) }];
  const name = area.name.trim().slice(0, 80);
  const areaName = (wholeRegion || !followViewport) && name.length >= 2 ? name : undefined;
  const key = JSON.stringify([radiusKm, areaName, points.map(({ latitude, longitude }) => [latitude.toFixed(5), longitude.toFixed(5)])]);
  return { points, radiusKm, areaName, key };
}

export function selectionAdminLevel(zoom: number): 0 | 1 | 2 {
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
  const code = sido ? feature.properties.sido : feature.properties.sgg;
  return {
    name: nameValue,
    level: sido ? 'region' : 'district',
    adminLevel: sido ? 1 : 2,
    geometry: feature.geometry,
    countryCode: 'KOR',
    code: typeof code === 'string' || typeof code === 'number' ? String(code) : undefined,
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

  const adminLevel = selectionAdminLevel(zoom);
  const levelMetadata = country.levels[String(adminLevel) as '0' | '1' | '2'];
  if (!levelMetadata) return null;
  const feature = adminLevel === 0
    ? countryFeature
    : containingFeature(await loadJson<AdminCollection>(levelMetadata.url, signal), longitude, latitude);
  if (!feature) return null;
  const name = worldFeatureName(feature, country, adminLevel);
  if (!name) return null;
  const anchor = geometryAnchor(feature.geometry, [longitude, latitude]);
  // shapeISO can describe a parent rather than a unique district; shapeID identifies the feature.
  const shapeCode = feature.properties.shapeID;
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
