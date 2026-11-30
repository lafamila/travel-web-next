import type { TravelPlaceCategory } from './types';
import { MAP_PIN_HEIGHT, MAP_PIN_SHAPE, MAP_PIN_TIP_X, MAP_PIN_TIP_Y, MAP_PIN_WIDTH } from './mapPin';

export type PlaceMarkerMode = 'thumbnail' | 'category';
export type MarkerOffset = [number, number];

interface MarkerPlace {
  id: string;
  latitude: number;
  longitude: number;
}

interface PlaceMarkerOptions {
  name: string;
  category: TravelPlaceCategory;
  imageUrl?: string | null;
  mode?: PlaceMarkerMode;
  offset?: MarkerOffset;
  active?: boolean;
  multi?: boolean;
  draft?: boolean;
  rank?: number;
  rootClassName?: string;
}

const MARKER_SIZE = 32;

const PRIMARY_TYPE_TO_CATEGORY: Record<string, TravelPlaceCategory> = {
  coffee: 'coffee', culture: 'culture', nature: 'nature', shopping: 'shopping', stay: 'stay', other: 'other',
  restaurant: 'food', meal_delivery: 'food', meal_takeaway: 'food', bakery: 'food', food: 'food',
  cafe: 'coffee', coffee_shop: 'coffee',
  bar: 'bar', night_club: 'bar', pub: 'bar',
  museum: 'culture', art_gallery: 'culture', library: 'culture', movie_theater: 'culture',
  tourist_attraction: 'culture',
  park: 'nature', campground: 'nature', beach: 'nature',
  shopping_mall: 'shopping', store: 'shopping', clothing_store: 'shopping', supermarket: 'shopping',
  hotel: 'stay', motel: 'stay', lodging: 'stay', hostel: 'stay', resort_hotel: 'stay',
  '음식점': 'food', '한식': 'food', '중식': 'food', '일식': 'food', '양식': 'food',
  '카페': 'coffee', '베이커리': 'coffee', '술집': 'bar',
  '복합문화공간': 'culture', '관광명소': 'culture', '미술관': 'culture', '박물관': 'culture',
  '호텔': 'stay', '펜션': 'stay', '게스트하우스': 'stay',
};

export function mapPlaceCategory(primaryType: string | null | undefined): TravelPlaceCategory {
  if (!primaryType) return 'other';
  const normalized = primaryType.toLocaleLowerCase('ko-KR').replace(/[\s-]/g, '_');
  return PRIMARY_TYPE_TO_CATEGORY[normalized] ?? 'other';
}

export function buildMarkerOffsets<T extends MarkerPlace>(places: T[]) {
  const coordinateGroups = new Map<string, T[]>();
  places.forEach((place) => {
    const key = `${place.latitude}:${place.longitude}`;
    const group = coordinateGroups.get(key) ?? [];
    group.push(place);
    coordinateGroups.set(key, group);
  });

  const offsets = new Map<string, MarkerOffset>();
  coordinateGroups.forEach((group) => {
    const sorted = [...group].sort((left, right) => left.id.localeCompare(right.id));
    if (sorted.length === 1) {
      offsets.set(sorted[0].id, [0, 0]);
      return;
    }
    if (sorted.length === 2) {
      offsets.set(sorted[0].id, [-MARKER_SIZE / 2 - 2, 0]);
      offsets.set(sorted[1].id, [MARKER_SIZE / 2 + 2, 0]);
      return;
    }

    const radius = Math.max(26, sorted.length * 7);
    sorted.forEach((place, index) => {
      const angle = (index / sorted.length) * Math.PI * 2 - Math.PI / 2;
      offsets.set(place.id, [
        Math.round(Math.cos(angle) * radius),
        Math.round(Math.sin(angle) * radius),
      ]);
    });
  });
  return offsets;
}

function buildCategoryPin(category: TravelPlaceCategory, [offsetX, offsetY]: MarkerOffset) {
  const namespace = 'http://www.w3.org/2000/svg';
  const pin = document.createElementNS(namespace, 'svg');
  pin.setAttribute('class', 'travel-marker__pin');
  pin.setAttribute('viewBox', `0 0 ${MAP_PIN_WIDTH} ${MAP_PIN_HEIGHT}`);
  pin.setAttribute('aria-hidden', 'true');

  if (offsetX || offsetY) {
    const locationX = String(MAP_PIN_TIP_X - offsetX);
    const locationY = String(MAP_PIN_TIP_Y - offsetY);
    const leader = document.createElementNS(namespace, 'line');
    leader.setAttribute('class', 'travel-marker__leader');
    leader.setAttribute('x1', String(MAP_PIN_TIP_X));
    leader.setAttribute('y1', String(MAP_PIN_TIP_Y));
    leader.setAttribute('x2', locationX);
    leader.setAttribute('y2', locationY);
    const location = document.createElementNS(namespace, 'circle');
    location.setAttribute('class', 'travel-marker__location');
    location.setAttribute('cx', locationX);
    location.setAttribute('cy', locationY);
    location.setAttribute('r', '2');
    pin.append(leader, location);
  }

  const shape = document.createElementNS(namespace, 'path');
  shape.setAttribute('class', 'travel-marker__shape');
  shape.setAttribute('d', MAP_PIN_SHAPE);
  const icon = document.createElementNS(namespace, 'use');
  icon.setAttribute('class', 'travel-marker__icon');
  icon.setAttribute('href', `/maps/place-category-icons.svg#${category}`);
  icon.setAttribute('x', '7');
  icon.setAttribute('y', '6');
  icon.setAttribute('width', '18');
  icon.setAttribute('height', '18');
  pin.append(shape, icon);
  return pin;
}

export function createPlaceMarkerElement(options: PlaceMarkerOptions & { draft: true }): HTMLDivElement;
export function createPlaceMarkerElement(options: PlaceMarkerOptions & { draft?: false }): HTMLButtonElement;
export function createPlaceMarkerElement(options: PlaceMarkerOptions): HTMLButtonElement | HTMLDivElement {
  const thumbnail = options.mode !== 'category' && options.imageUrl;
  const showCategory = !options.draft && !thumbnail;
  const root = document.createElement(options.draft ? 'div' : 'button');
  root.className = ['travel-marker-shell', options.rootClassName].filter(Boolean).join(' ');
  root.setAttribute('aria-label', options.rank ? `${options.rank}. ${options.name}` : options.name);
  if (root instanceof HTMLButtonElement) {
    root.type = 'button';
    root.setAttribute('aria-pressed', String(Boolean(options.active || options.multi)));
  }

  const card = document.createElement('span');
  card.className = [
    'travel-marker',
    `travel-marker--${options.category}`,
    showCategory ? 'travel-marker--category' : '',
    options.active ? 'travel-marker--active' : '',
    options.multi ? 'travel-marker--multi' : '',
    options.draft ? 'travel-marker--draft' : '',
  ].filter(Boolean).join(' ');

  const categoryPin = () => buildCategoryPin(options.category, options.offset ?? [0, 0]);
  if (showCategory) {
    card.append(categoryPin());
  } else {
    const image = document.createElement('span');
    image.className = `travel-marker__image${thumbnail ? ' travel-marker__image--thumbnail' : ''}`;
    if (thumbnail) {
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => {
        card.classList.add('travel-marker--category');
        image.replaceWith(categoryPin());
      }, { once: true });
      img.src = thumbnail;
      image.append(img);
    }
    card.append(image);
  }

  if (options.rank) {
    const rank = document.createElement('span');
    rank.className = 'travel-region-marker__rank';
    rank.setAttribute('aria-hidden', 'true');
    rank.textContent = String(options.rank);
    card.append(rank);
  }

  const label = document.createElement('span');
  label.className = 'travel-marker__label';
  label.textContent = options.name;
  card.append(label);
  root.append(card);
  return root;
}
