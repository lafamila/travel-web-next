'use client';

import { useState } from 'react';
import { ChevronLeft, Clock3, Globe, LoaderCircle, LockKeyhole, MapPin, Plus, Star } from 'lucide-react';
import type { TravelDiscoveredPlace, TravelMapProvider, TravelVisibility } from '@/lib/types';
import { mapPlaceCategory } from '@/lib/mapPlaceMarker';
import { TRAVEL_PLACE_CATEGORIES } from '@/lib/travelOptions';
import { PlacePhotoStrip } from './PlacePhotoStrip';

export type PreviewPlace = Pick<TravelDiscoveredPlace,
  'name' | 'latitude' | 'longitude' | 'address' | 'primaryType' | 'coverImageUrl' |
  'thumbnailUrl' | 'areaName' | 'rating' | 'reviewCount'> & {
    id?: string; provider?: TravelMapProvider; sourcePlaceId?: string | null; openingHours?: string | null;
  };

export function CandidatePreview({ place, saving, saveError, onSave, onBack, onPhoto }: {
  place: PreviewPlace; saving: boolean; saveError: string | null; onSave: (visibility: TravelVisibility) => void;
  onBack: () => void; onPhoto: (images: string[], index: number) => void;
}) {
  const [visibility, setVisibility] = useState<TravelVisibility>('public');
  const photo = place.coverImageUrl || place.thumbnailUrl;
  const category = TRAVEL_PLACE_CATEGORIES.find(item => item.value === mapPlaceCategory(place.primaryType))?.label;
  return <aside className="travel-editor travel-candidate-preview" aria-label="장소 상세">
    <button type="button" disabled={saving} className="candidate-back" aria-label="검색으로 돌아가기" title="뒤로가기" onClick={onBack}>
      <ChevronLeft size={21} />
    </button>
    <div className="candidate-actions">
      <button type="button" disabled={saving} aria-label="장소 저장" onClick={() => onSave(visibility)}>
        {saving ? <LoaderCircle className="animate-spin" size={16} /> : <Plus size={16} />}저장
      </button>
      <button type="button" disabled={saving} aria-label="친구에게 공개" aria-pressed={visibility === 'public'}
        onClick={() => setVisibility(visibility === 'public' ? 'private' : 'public')}>
        {visibility === 'public' ? <Globe size={14} /> : <LockKeyhole size={14} />}
        {visibility === 'public' ? '친구 공개' : '비공개'}
      </button>
    </div>
    <div className="candidate-scroll">
      <PlacePhotoStrip existingUrls={photo ? [photo] : []} placeName={place.name} onOpen={onPhoto} />
      <div className="candidate-info">
        <h2>{place.name}</h2>
        {saveError && <p role="alert">{saveError}</p>}
        <p>{category}{place.rating != null && <><Star size={14} /> {place.rating.toFixed(1)}{place.reviewCount ? ` (${place.reviewCount})` : ''}</>}</p>
        <p><MapPin size={15} />{place.address || place.areaName || `${place.latitude.toFixed(5)}, ${place.longitude.toFixed(5)}`}</p>
        {place.openingHours && <p><Clock3 size={15} />{place.openingHours}</p>}
      </div>
    </div>
  </aside>;
}
