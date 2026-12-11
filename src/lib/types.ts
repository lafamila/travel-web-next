export type TravelPermission = "visitor" | "user" | "admin" | "superadmin";
export type TravelVisibility = "public" | "private";
export type TravelPlaceExpectation = "ordinary" | "confident";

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
  serviceApplication?: TravelServiceApplicationInterface | null;
}

export type TravelServiceApplicationStatus = "none" | "pending" | "rejected" | "approved";

export interface TravelServiceApplicationInterface {
  status: TravelServiceApplicationStatus;
  currentPermission?: TravelPermission | null;
  requestedPermissionKey?: TravelPermission | null;
  reason?: string | null;
  updatedAt?: string | null;
  application?: {
    id: string;
    status: Exclude<TravelServiceApplicationStatus, "none">;
    message?: string | null;
    reason?: string | null;
    requestedPermission?: { id?: string; key: TravelPermission; label?: string } | null;
    createdAt?: string | null;
    reviewedAt?: string | null;
  } | null;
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
  photoMediaIds: string[];
  photoUrls: string[];
  externalPhotoUrls: string[];
  author?: TravelAccountInterface | null;
  authorAccountId?: string | null;
  authorLoginId?: string | null;
  authorName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TravelPlaceInterface {
  id: string;
  sourceProvider?: TravelPlaceSource | null;
  sourcePlaceId?: string | null;
  category: TravelPlaceCategory;
  expectation: TravelPlaceExpectation;
  name: string;
  latitude: number;
  longitude: number;
  address?: string | null;
  description?: string | null;
  openingHours?: string | null;
  specialNotes?: string | null;
  coverMediaId?: string | null;
  photoMediaIds: string[];
  coverImageUrl?: string | null;
  photoUrls: string[];
  externalCoverImageUrl?: string | null;
  externalPhotoUrls: string[];
  tags: string[];
  visibility: TravelVisibility;
  owner?: TravelAccountInterface | null;
  ownerAccountId?: string | null;
  ownerLoginId?: string | null;
  ownerName?: string | null;
  isOwner?: boolean;
  canEdit?: boolean;
  reviews: TravelReviewInterface[];
  reviewCount: number;
  deletedAt: string | null;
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
  sourceProvider?: TravelPlaceSource | null;
  sourcePlaceId?: string | null;
  name: string;
  category: TravelPlaceCategory;
  expectation: TravelPlaceExpectation;
  latitude: number;
  longitude: number;
  address?: string;
  description?: string;
  openingHours?: string;
  specialNotes?: string;
  coverMediaId?: string | null;
  photoMediaIds: string[];
  coverImageUrl?: string | null;
  photoUrls: string[];
  tags?: string[];
  visibility: TravelVisibility;
}

export interface TravelReviewRequestInterface {
  rating: number;
  headline?: string;
  body: string;
  visitedAt?: string;
  photoMediaIds: string[];
}

export interface TravelUploadedFileInterface {
  id: string;
  key: string;
  url: string;
  contentType: string;
  filename: string;
  expiresAt?: string | null;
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

export type TravelMapProvider = "google" | "kakao" | "naver";
export type TravelPlaceSource = TravelMapProvider | "nol" | "photon";
export type DiscoveryProvider = "nol" | "photon";

export interface TravelDiscoveredPlace {
  id: string;
  name: string;
  address?: string | null;
  latitude: number;
  longitude: number;
  primaryType?: string | null;
  areaName?: string | null;
  thumbnailUrl?: string | null;
  coverImageUrl?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
}

export interface TravelMapLinkResolutionInterface {
  provider: TravelMapProvider;
  resolvedUrl: string;
  sourcePlaceId?: string | null;
  name: string;
  address?: string | null;
  latitude: number;
  longitude: number;
  openingHours?: string | null;
  primaryType?: string | null;
  coverImageUrl?: string | null;
}

export type TravelImportSourceType = "local" | "upload";
export type TravelImportStatus = "draft" | "queued" | "processing" | "ready" | "publishing" | "published" | "failed";
export type TravelImportAssetRole = "cover" | "gallery" | "review" | "excluded";
export type TravelImportExclusionReason = "raw" | "video" | "missing_gps" | "screenshot" | "duplicate" | "unsupported" | "other";
export type TravelImportClusterDecision = "create" | "merge" | "skip";

export interface TravelImportReviewDraftInterface {
  id: string;
  batchId: string;
  clusterId: string;
  rating: number | null;
  headline: string | null;
  body: string | null;
  visitedAt: string | null;
  assetIds: string[];
  publishedReviewId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TravelImportReviewDraftRequestInterface {
  rating: number | null;
  headline: string | null;
  body: string | null;
  visitedAt: string | null;
  assetIds: string[];
}

export interface TravelImportAssetInterface {
  id: string;
  batchId: string;
  filename: string;
  originalName: string;
  contentType?: string | null;
  mediaType?: string | null;
  byteSize?: number | null;
  previewUrl?: string | null;
  thumbnailUrl?: string | null;
  capturedAt?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  role: TravelImportAssetRole;
  exclusionReason?: TravelImportExclusionReason | null;
  clusterId?: string | null;
  isScreenshot?: boolean;
  classification?: string | null;
  classificationReason?: string | null;
  excluded?: boolean;
  duplicateOfAssetId?: string | null;
  organizedPath?: string | null;
  previewAvailable?: boolean;
  thumbnailAvailable?: boolean;
  metadata?: Record<string, unknown> | null;
  warnings?: string[];
  updatedAt?: string;
}

export interface TravelImportClusterInterface {
  id: string;
  batchId: string;
  name?: string | null;
  address?: string | null;
  category: TravelPlaceCategory;
  visibility: TravelVisibility;
  latitude: number;
  longitude: number;
  radiusMeters?: number;
  assetIds: string[];
  representativeAssetId?: string | null;
  decision: TravelImportClusterDecision;
  publishAction: TravelImportClusterDecision;
  existingPlaceId?: string | null;
  publishedPlaceId?: string | null;
  mapLink?: string | null;
  suggestedName?: string | null;
  countryCode?: string | null;
  country?: string | null;
  city?: string | null;
  draft: {
    name?: string | null;
    category?: TravelPlaceCategory | null;
    address?: string | null;
    description?: string | null;
    openingHours?: string | null;
    specialNotes?: string | null;
    tags?: string[];
    visibility?: TravelVisibility | null;
  };
  geocodingStatus?: "idle" | "pending" | "resolved" | "failed" | null;
  warnings?: string[];
  updatedAt?: string;
}

export interface TravelImportValidationInterface {
  valid: boolean;
  errors: string[];
  warnings: string[];
  incompleteReviewDraftIds?: string[];
  validatedAt?: string | null;
}

export interface TravelImportCountsInterface {
  total: number;
  processed: number;
  cover: number;
  gallery: number;
  review: number;
  excluded: number;
}

export interface TravelImportProgressInterface {
  current: number;
  total: number;
}

export interface TravelImportBatchInterface {
  id: string;
  name: string;
  title?: string | null;
  status: TravelImportStatus;
  sourceType: TravelImportSourceType;
  localRelativePath?: string | null;
  sourceLabel?: string | null;
  oldestCapturedAt?: string | null;
  counts: TravelImportCountsInterface;
  progress: TravelImportProgressInterface;
  progressPercent?: number;
  publishEnabled: boolean;
  assets: TravelImportAssetInterface[];
  clusters: TravelImportClusterInterface[];
  reviewDrafts: TravelImportReviewDraftInterface[];
  validation?: TravelImportValidationInterface | null;
  manifest?: Record<string, unknown> | null;
  jobs?: Array<{ id: string; type: string; status: string; progress: TravelImportProgressInterface; attempts?: number; error?: string | null; createdAt?: string; completedAt?: string | null }>;
  error?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TravelImportBatchSummaryInterface {
  id: string;
  name: string;
  title?: string | null;
  status: TravelImportStatus;
  sourceType: TravelImportSourceType;
  localRelativePath?: string | null;
  oldestCapturedAt?: string | null;
  counts: TravelImportCountsInterface;
  progress: TravelImportProgressInterface;
  progressPercent?: number;
  publishEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TravelImportCreateRequestInterface {
  name: string;
  sourceType: TravelImportSourceType;
  localRelativePath?: string;
}

export type TravelImportAssetPatchInterface = Partial<Pick<TravelImportAssetInterface,
  "role" | "exclusionReason" | "clusterId"
>> & {
  deleteEmptyClusters?: boolean;
};

export type TravelImportClusterPatchInterface = Partial<Pick<TravelImportClusterInterface,
  "name" | "address" | "category" | "visibility" | "existingPlaceId" | "latitude" | "longitude" | "representativeAssetId" | "decision" | "mapLink"
>> & {
  description?: string | null;
  openingHours?: string | null;
  specialNotes?: string | null;
  tags?: string[];
  publishAction?: TravelImportClusterDecision;
};

export interface TravelImportClusterCreateRequestInterface {
  assetIds: string[];
  name: string;
  category: TravelPlaceCategory;
  address?: string | null;
  description?: string | null;
  openingHours?: string | null;
  specialNotes?: string | null;
  tags?: string[];
  visibility: TravelVisibility;
  latitude?: number | null;
  longitude?: number | null;
  mapLink?: string | null;
  publishAction: TravelImportClusterDecision;
  existingPlaceId?: string | null;
  representativeAssetId?: string | null;
}

export interface TravelImportManifestInterface {
  version: string;
  batch: { id: string; [key: string]: unknown };
  assets?: unknown[];
  clusters?: unknown[];
  reviewDrafts?: TravelImportReviewDraftInterface[];
  [key: string]: unknown;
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
