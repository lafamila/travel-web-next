export type TravelPermission = "visitor" | "user" | "admin" | "superadmin";
export type TravelVisibility = "public" | "private";

export interface TravelUserInterface {
  id: string;
  accountId?: string;
  loginId?: string;
  username?: string;
  name?: string;
  displayName?: string;
  email?: string | null;
  permission: TravelPermission;
  isAdmin?: boolean;
  isSuperAdmin?: boolean;
}

export interface TravelAccountInterface {
  accountId: string;
  id?: string;
  loginId?: string;
  username?: string;
  name?: string;
  displayName?: string;
  email?: string | null;
}

export type TravelPlaceCategory =
  | "food"
  | "coffee"
  | "bar"
  | "culture"
  | "nature"
  | "shopping"
  | "stay"
  | "other";

export interface TravelReviewInterface {
  id: string;
  placeId: string;
  rating: number;
  headline?: string | null;
  body: string;
  visitedAt?: string | null;
  photoUrls: string[];
  author?: TravelAccountInterface | null;
  authorAccountId?: string | null;
  authorLoginId?: string | null;
  authorName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TravelPlaceInterface {
  id: string;
  category: TravelPlaceCategory;
  name: string;
  latitude: number;
  longitude: number;
  address?: string | null;
  description?: string | null;
  openingHours?: string | null;
  specialNotes?: string | null;
  coverImageUrl?: string | null;
  photoUrls: string[];
  tags: string[];
  visibility: TravelVisibility;
  owner?: TravelAccountInterface | null;
  ownerAccountId?: string | null;
  ownerLoginId?: string | null;
  ownerName?: string | null;
  isOwner?: boolean;
  canEdit?: boolean;
  reviews: TravelReviewInterface[];
  createdAt: string;
  updatedAt: string;
}

export interface TravelCourseStopInterface {
  placeId: string;
  placeName: string;
  order: number;
  scheduledAt?: string | null;
  note?: string | null;
  reasoningText?: string | null;
  transitHint?: string | null;
}

export interface TravelCourseInterface {
  id: string;
  title: string;
  startLocation?: string | null;
  tripStartAt?: string | null;
  tripEndAt?: string | null;
  transportMode?: string | null;
  summary?: string | null;
  promptText?: string | null;
  outputFormatVersion: string;
  stops: TravelCourseStopInterface[];
  ownerAccountId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TravelPlaceRequestInterface {
  name: string;
  category: TravelPlaceCategory;
  latitude: number;
  longitude: number;
  address?: string;
  description?: string;
  openingHours?: string;
  specialNotes?: string;
  coverImageUrl?: string;
  photoUrls?: string[];
  tags?: string[];
  visibility: TravelVisibility;
}

export interface TravelReviewRequestInterface {
  rating: number;
  headline?: string;
  body: string;
  visitedAt?: string;
  photoUrls?: string[];
}

export interface TravelUploadedFileInterface {
  key: string;
  url: string;
  contentType: string;
  filename: string;
}

export interface TravelSelectedPlaceInterface {
  placeId: string;
  name: string;
  latitude: number;
  longitude: number;
  address?: string;
  openingHours?: string;
  specialNotes?: string;
  coverImageUrl?: string;
  reviewSummary?: string[];
}

export interface TravelCourseExportRequestInterface {
  tripWindow: { startAt: string; endAt: string };
  courseStart: { label?: string; latitude?: number; longitude?: number };
  selectedPlaces: TravelSelectedPlaceInterface[];
  selectionContext?: Record<string, string>;
}

export interface TravelCourseExportResponseInterface {
  outputFormatVersion: string;
  payload: Record<string, unknown>;
  promptText: string;
}

export interface TravelCourseImportPayloadInterface {
  outputFormatVersion: string;
  course: {
    title: string;
    startLocation?: string;
    tripWindow?: { startAt?: string; endAt?: string };
    transportMode?: string;
    summary?: string;
    promptText?: string;
    stops: Array<{
      placeId: string;
      placeName: string;
      scheduledAt?: string;
      note?: string;
      reasoningText?: string;
      transitHint?: string;
    }>;
  };
  validation?: Record<string, unknown>;
}

export interface GoogleMapsLinkResolutionInterface {
  resolvedUrl: string;
  googlePlaceId?: string | null;
  googleMapsUri?: string | null;
  name: string;
  address?: string | null;
  latitude: number;
  longitude: number;
  openingHours?: string | null;
  primaryType?: string | null;
}

export interface TravelFriendRequestInterface {
  id: string;
  status: "pending" | "accepted" | "rejected";
  requester: TravelAccountInterface;
  addressee: TravelAccountInterface;
  createdAt: string;
  updatedAt?: string;
}

export interface TravelFriendInterface {
  friend: TravelAccountInterface;
  id?: string;
  loginId?: string;
  username?: string;
  name?: string;
  displayName?: string;
  email?: string | null;
  friendsSince?: string;
  createdAt?: string;
}
