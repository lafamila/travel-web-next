import type { TravelPlaceInterface, TravelPlaceSource } from './types';

type IdentityInput = {
  id?: string;
  provider?: TravelPlaceSource;
  sourceProvider?: TravelPlaceSource | null;
  sourcePlaceId?: string | null;
};
type Candidate = IdentityInput & { name: string; latitude: number; longitude: number };
type Identity = { sourceProvider: TravelPlaceSource; sourcePlaceId: string };

export function placeIdentity(value: IdentityInput): Identity | undefined {
  const source = value.sourceProvider || value.provider;
  const id = value.sourcePlaceId?.trim();
  if (source && id) return { sourceProvider: source, sourcePlaceId: id };
  // A Photon result hash is derived from the name and coordinates, not a provider-issued POI ID.
  const discoveryId = /^(nol):(.+)$|^(photon):((?:n|w|r|node|way|relation):\d+)$/i.exec(value.id ?? '');
  if (discoveryId) return discoveryId[1]
    ? { sourceProvider: 'nol', sourcePlaceId: discoveryId[2] }
    : { sourceProvider: 'photon', sourcePlaceId: discoveryId[4] };
  return undefined;
}

const normalizedName = (name: string) => name.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('ko');

function distanceMeters(a: Candidate, b: Candidate) {
  const radians = Math.PI / 180;
  const dy = (a.latitude - b.latitude) * radians;
  const dx = (a.longitude - b.longitude) * radians;
  const h = Math.sin(dy / 2) ** 2 + Math.cos(a.latitude * radians) *
    Math.cos(b.latitude * radians) * Math.sin(dx / 2) ** 2;
  return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function findOwnPlace(places: TravelPlaceInterface[], candidate: Candidate, accountId: string) {
  const owned = places.filter(p => p.ownerAccountId === accountId && !p.deletedAt);
  const incoming = placeIdentity(candidate);
  if (incoming) {
    const exact = owned.find(p => p.sourceProvider === incoming.sourceProvider && p.sourcePlaceId === incoming.sourcePlaceId);
    if (exact) return exact;
  }
  const name = normalizedName(candidate.name);
  if (!name) return undefined;
  const legacy = owned.filter(p => !(incoming && placeIdentity(p))
    && normalizedName(p.name) === name && distanceMeters(p, candidate) <= 50);
  return legacy.length === 1 ? legacy[0] : undefined;
}
