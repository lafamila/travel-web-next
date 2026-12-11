import assert from 'node:assert/strict';
import { findOwnPlace, placeIdentity } from '../src/lib/placeIdentity.ts';

const owner = 'owner';
const hotel = { id: 'saved-hotel', ownerAccountId: owner, name: '렘 가고시마', latitude: 31.5901200, longitude: 130.5531490 };
const hotelLink = { name: hotel.name, latitude: 31.5901196, longitude: 130.5531487, provider: 'google',
  sourcePlaceId: '0x353e675531c95753:0x7df28fcee10a23a1' };
const cafeLink = { name: '코메다커피 카고시마 텐몬칸점', latitude: 31.5906377, longitude: 130.5545533, provider: 'google',
  sourcePlaceId: '0x353e60aaa2e55555:0x7c27368c03dcd76c' };
assert.equal(findOwnPlace([hotel], hotelLink, owner), hotel);
assert.equal(findOwnPlace([hotel], cafeLink, owner), undefined);
assert.equal(findOwnPlace([hotel], { ...cafeLink, latitude: 31.5903737, longitude: 130.5534864 }, owner), undefined);
assert.equal(findOwnPlace([hotel], { ...cafeLink, latitude: hotel.latitude, longitude: hotel.longitude }, owner), undefined);
const identified = { ...hotel, ...placeIdentity(hotelLink) };
assert.equal(findOwnPlace([identified], { ...cafeLink, name: hotel.name, latitude: hotel.latitude, longitude: hotel.longitude }, owner), undefined);
assert.equal(findOwnPlace([hotel, identified], { ...hotelLink, name: 'Hotel renamed', latitude: 32 }, owner), identified);
assert.equal(findOwnPlace([{ ...identified, ownerAccountId: 'friend' }], hotelLink, owner), undefined);
assert.equal(findOwnPlace([{ ...identified, deletedAt: '2026-01-01' }], hotelLink, owner), undefined);
assert.equal(findOwnPlace([hotel, { ...hotel, id: 'second' }], hotelLink, owner), undefined);
assert.deepEqual(placeIdentity({ id: 'nol:aaa' }), { sourceProvider: 'nol', sourcePlaceId: 'aaa' });
assert.deepEqual(placeIdentity({ id: 'photon:n:123' }), { sourceProvider: 'photon', sourcePlaceId: 'n:123' });
assert.equal(placeIdentity({ id: 'photon:result:derived' }), undefined);
console.log('Place identity: supplied links, collocated venues, renamed POI, ownership, ambiguous legacy rows and discovery IDs passed.');
