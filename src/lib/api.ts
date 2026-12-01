import { TRAVEL_API_BASE_URL } from "./constants";
import type {
  DiscoveryProvider,
  TravelMapLinkResolutionInterface,
  TravelDiscoveredPlace,
  TravelAccountInterface,
  TravelCourseExportRequestInterface,
  TravelCourseExportResponseInterface,
  TravelCourseImportPayloadInterface,
  TravelCourseInterface,
  TravelFriendInterface,
  TravelFriendRequestInterface,
  TravelImportAssetInterface,
  TravelImportAssetPatchInterface,
  TravelImportBatchInterface,
  TravelImportBatchSummaryInterface,
  TravelImportClusterInterface,
  TravelImportClusterCreateRequestInterface,
  TravelImportClusterPatchInterface,
  TravelImportCreateRequestInterface,
  TravelImportManifestInterface,
  TravelImportReviewDraftInterface,
  TravelImportReviewDraftRequestInterface,
  TravelImportValidationInterface,
  TravelServiceApplicationInterface,
  TravelPlaceInterface,
  TravelPlaceRequestInterface,
  TravelReviewInterface,
  TravelReviewRequestInterface,
  TravelUploadedFileInterface,
  TravelUserInterface,
} from "./types";

interface ApiErrorShape {
  detail?: unknown;
  message?: string;
  error?: string;
  error_description?: string;
}

export class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: string) {
    super(message);
    this.name = "ApiError";
  }
}

async function parseError(response: Response, fallback: string): Promise<ApiError> {
  const data = (await response.json().catch(() => null)) as ApiErrorShape | null;
  return new ApiError(
    formatApiErrorDetail(data?.detail) || data?.error_description || data?.message || fallback,
    response.status,
    data?.error,
  );
}

function formatApiErrorDetail(detail: unknown): string | null {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map(validationMessage).join("\n");
  if (detail && typeof detail === "object") {
    const structured = detail as { errors?: unknown[]; warnings?: unknown[]; message?: string };
    const messages = [...(structured.errors || []), ...(structured.warnings || [])].map(validationMessage);
    if (messages.length) return messages.join("\n");
    if (structured.message) return structured.message;
    return validationMessage(detail);
  }
  return null;
}

async function fetchJson<T>(path: string, init?: RequestInit, fallback = "요청에 실패했습니다."): Promise<T> {
  const response = await fetch(`${TRAVEL_API_BASE_URL}${path}`, {
    credentials: "include",
    ...init,
    headers: {
      ...(init?.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) throw await parseError(response, fallback);
  return response.json() as Promise<T>;
}

async function fetchVoid(path: string, init?: RequestInit, fallback = "요청에 실패했습니다."): Promise<void> {
  const response = await fetch(`${TRAVEL_API_BASE_URL}${path}`, {
    credentials: "include",
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) throw await parseError(response, fallback);
}

type RawImportAsset = Omit<TravelImportAssetInterface, "batchId" | "filename" | "contentType" | "isScreenshot">;

type RawImportBatch = Omit<TravelImportBatchInterface, "assets" | "clusters" | "reviewDrafts" | "counts" | "publishEnabled" | "progressPercent"> & {
  assets?: RawImportAsset[];
  clusters?: Array<Omit<TravelImportClusterInterface, "batchId" | "name" | "category" | "visibility" | "decision" | "radiusMeters">>;
  reviewDrafts?: TravelImportReviewDraftInterface[];
  counts?: Partial<TravelImportBatchInterface["counts"]>;
  publishEnabled?: boolean;
};

function exclusionReasonFor(asset: RawImportAsset) {
  if (asset.exclusionReason) return asset.exclusionReason;
  const classification = asset.classification?.toLowerCase();
  if (classification === "screenshot") return "screenshot" as const;
  if (classification === "video") return "video" as const;
  if (classification === "raw") return "raw" as const;
  if (classification === "missing_gps" || classification === "missing-gps") return "missing_gps" as const;
  if (classification === "no-gps") return "missing_gps" as const;
  if (asset.duplicateOfAssetId) return "duplicate" as const;
  return asset.excluded ? "other" as const : null;
}

function normalizeImportBatch(raw: RawImportBatch): TravelImportBatchInterface {
  const assets = (raw.assets || []).map((asset) => ({
    ...asset,
    batchId: raw.id,
    filename: asset.originalName,
    contentType: asset.mediaType,
    previewUrl: asset.previewAvailable ? getTravelImportAssetPreviewUrl(raw.id, asset.id) : null,
    thumbnailUrl: asset.thumbnailAvailable ? getTravelImportAssetThumbnailUrl(raw.id, asset.id) : null,
    isScreenshot: asset.classification === "screenshot",
    exclusionReason: exclusionReasonFor(asset),
    warnings: asset.classificationReason ? [asset.classificationReason] : [],
  }));
  const clusters = (raw.clusters || []).map((cluster) => ({
    ...cluster,
    batchId: raw.id,
    name: cluster.draft.name || cluster.suggestedName || "",
    category: cluster.draft.category || "other",
    visibility: cluster.draft.visibility || "public",
    address: cluster.draft.address || cluster.address,
    decision: cluster.publishAction,
    radiusMeters: 100,
  }));
  const assetCounts = assets.reduce((result, asset) => {
    result.total += 1;
    result.processed += asset.classification && asset.classification !== "pending" ? 1 : 0;
    result[asset.role] += 1;
    return result;
  }, { total: 0, processed: 0, cover: 0, gallery: 0, review: 0, excluded: 0 });
  const counts = {
    ...assetCounts,
    ...raw.counts,
    cover: raw.counts?.cover ?? assetCounts.cover,
    gallery: raw.counts?.gallery ?? assetCounts.gallery,
    review: raw.counts?.review ?? assetCounts.review,
  };
  const total = raw.progress?.total || 0;
  return {
    ...raw,
    title: raw.name,
    sourceLabel: raw.localRelativePath,
    assets,
    clusters,
    reviewDrafts: raw.reviewDrafts || [],
    counts,
    progress: raw.progress || { current: 0, total: 0 },
    progressPercent: total ? Math.round((raw.progress.current / total) * 100) : 0,
    publishEnabled: raw.publishEnabled ?? raw.status === "ready",
  };
}

function normalizeImportSummary(raw: RawImportBatch): TravelImportBatchSummaryInterface {
  const normalized = normalizeImportBatch(raw);
  return normalized;
}

function validationMessage(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const issue = value as { code?: string; message?: string; assetId?: string; clusterId?: string; reviewId?: string; reviewDraftId?: string; draftId?: string; missingFields?: string[] };
    const target = issue.assetId || issue.reviewId || issue.reviewDraftId || issue.draftId || issue.clusterId;
    const missing = issue.missingFields?.length ? ` (${issue.missingFields.join(", ")})` : "";
    return `${issue.message || issue.code || "validation-error"}${target ? ` · ${target}` : ""}${missing}`;
  }
  return String(value);
}

export async function startLogin(): Promise<{ authorizeUrl: string }> {
  const data = await fetchJson<{ authorizeUrl?: string; authorize_url?: string }>(
    "/session/oidc/start",
    { method: "POST" },
    "로그인을 시작하지 못했습니다.",
  );
  const authorizeUrl = data.authorizeUrl || data.authorize_url;
  if (!authorizeUrl) throw new ApiError("로그인 시작 응답이 올바르지 않습니다.", 502);
  return { authorizeUrl };
}

export const getMe = () => fetchJson<TravelUserInterface>("/session/me", undefined, "세션을 확인하지 못했습니다.");
export const logout = () => fetchVoid("/session/logout", { method: "POST" }, "로그아웃에 실패했습니다.");
export const requestTravelAccess = (message: string, requestedPermissionKey?: "user" | "admin") => fetchVoid(
  "/session/service-application",
  { method: "POST", body: JSON.stringify({ message, requestedPermissionKey }) },
  "사용 신청에 실패했습니다.",
);
export const requestTravelImportAccess = (message: string) => fetchJson<TravelServiceApplicationInterface>(
  "/session/import-access-application",
  { method: "POST", body: JSON.stringify({ message }) },
  "사진 가져오기 관리자 권한을 요청하지 못했습니다.",
);
export const getTravelImportAccessStatus = () => fetchJson<TravelServiceApplicationInterface>("/session/import-access-application", undefined, "사진 가져오기 권한 상태를 확인하지 못했습니다.");
export const forceRefreshTravelSession = () => fetchJson<TravelUserInterface>(
  "/session/refresh",
  { method: "POST" },
  "승인된 권한으로 세션을 갱신하지 못했습니다.",
);

export async function getTravelPlaces(
  bbox?: { swLat: number; swLng: number; neLat: number; neLng: number },
  query?: string,
) {
  const params = new URLSearchParams();
  if (bbox) {
    params.set("sw_lat", String(bbox.swLat));
    params.set("sw_lng", String(bbox.swLng));
    params.set("ne_lat", String(bbox.neLat));
    params.set("ne_lng", String(bbox.neLng));
  }
  if (query?.trim()) {
    params.set("q", query.trim());
  }
  const suffix = params.size ? `?${params}` : "";
  return fetchJson<TravelPlaceInterface[]>(`/places${suffix}`, undefined, "장소를 불러오지 못했습니다.");
}

export const getTravelPlace = (id: string) => fetchJson<TravelPlaceInterface>(`/places/${id}`, undefined, "장소를 불러오지 못했습니다.");
export const getDeletedTravelPlaces = () => fetchJson<TravelPlaceInterface[]>("/places/deleted", undefined, "삭제된 장소를 불러오지 못했습니다.");
export const createTravelPlace = (data: TravelPlaceRequestInterface) => fetchJson<TravelPlaceInterface>("/places", { method: "POST", body: JSON.stringify(data) }, "장소를 등록하지 못했습니다.");
export const updateTravelPlace = (id: string, data: Partial<TravelPlaceRequestInterface>) => fetchJson<TravelPlaceInterface>(`/places/${id}`, { method: "PUT", body: JSON.stringify(data) }, "장소를 수정하지 못했습니다.");
export const deleteTravelPlace = (id: string) => fetchVoid(`/places/${id}`, { method: "DELETE" }, "장소를 삭제하지 못했습니다.");
export const restoreTravelPlace = (id: string) => fetchJson<TravelPlaceInterface>(`/places/${id}/restore`, { method: "POST" }, "장소를 복원하지 못했습니다.");
export const createTravelReview = (id: string, data: TravelReviewRequestInterface) => fetchJson<TravelReviewInterface>(`/places/${id}/reviews`, { method: "POST", body: JSON.stringify(data) }, "후기를 저장하지 못했습니다.");
export const resolveTravelMapLink = (url: string) => fetchJson<TravelMapLinkResolutionInterface>("/places/resolve-map-link", { method: "POST", body: JSON.stringify({ url }) }, "지도 링크를 처리하지 못했습니다.");

export function discoverTravelPlaces(query: string, options: {
  latitude?: number; longitude?: number; provider?: DiscoveryProvider; offset?: number; signal?: AbortSignal;
} = {}) {
  const params = new URLSearchParams({ q: query, provider: options.provider ?? "photon" });
  if (options.offset) params.set("offset", String(options.offset));
  if (options.latitude !== undefined && options.longitude !== undefined) {
    params.set("lat", String(options.latitude));
    params.set("lng", String(options.longitude));
  }
  return fetchJson<TravelDiscoveredPlace[]>(`/places/discover?${params}`, { signal: options.signal }, "지도에서 장소를 찾지 못했습니다.");
}

export interface RegionRecommendationSnapshot {
  places: TravelDiscoveredPlace[];
  fetchedAt: string;
  stale: boolean;
}

function regionRecommendationParams(points: ReadonlyArray<{ latitude: number; longitude: number }>, radiusKm: number, areaName?: string) {
  const [first, ...others] = points;
  const params = new URLSearchParams({ lat: first.latitude.toFixed(5), lng: first.longitude.toFixed(5), radiusKm: String(radiusKm) });
  for (const point of others) params.append("point", `${point.latitude.toFixed(5)},${point.longitude.toFixed(5)}`);
  if (areaName) params.set("areaName", areaName);
  return params;
}

export function getRegionRecommendationSnapshot(points: ReadonlyArray<{ latitude: number; longitude: number }>, radiusKm: number, signal: AbortSignal, areaName?: string) {
  const params = regionRecommendationParams(points, radiusKm, areaName);
  return fetchJson<RegionRecommendationSnapshot>(
    `/places/region-recommendations/snapshot?${params}`,
    { signal, cache: "no-store" },
    "지역 추천을 불러오지 못했습니다.",
  );
}

export function refreshRegionRecommendations(points: ReadonlyArray<{ latitude: number; longitude: number }>, radiusKm: number, signal: AbortSignal, areaName?: string) {
  const params = regionRecommendationParams(points, radiusKm, areaName);
  return fetchJson<RegionRecommendationSnapshot>(
    `/places/region-recommendations/refresh?${params}`,
    {
      method: "POST",
      signal,
      cache: "no-store",
      headers: { "X-Travel-Recommendations": "1" },
    },
    "지역 추천을 새로고침하지 못했습니다.",
  );
}

export function reverseTravelAddress(latitude: number, longitude: number, signal: AbortSignal) {
  const params = new URLSearchParams({ lat: String(latitude), lng: String(longitude) });
  return fetchJson<{ address: string | null }>(`/places/reverse-address?${params}`, { signal }, "주소를 찾지 못했습니다.");
}

export async function uploadTravelFiles(files: File[], folder: string): Promise<TravelUploadedFileInterface[]> {
  const body = new FormData();
  files.forEach((file) => body.append("files", file));
  body.append("folder", folder);
  return fetchJson<TravelUploadedFileInterface[]>("/uploads", { method: "POST", body }, "파일을 업로드하지 못했습니다.");
}

export const getTravelCourses = () => fetchJson<TravelCourseInterface[]>("/courses", undefined, "코스를 불러오지 못했습니다.");
export const getTravelCourse = (id: string) => fetchJson<TravelCourseInterface>(`/courses/${id}`, undefined, "코스를 불러오지 못했습니다.");
export const deleteTravelCourse = (id: string) => fetchVoid(`/courses/${id}`, { method: "DELETE" }, "코스를 삭제하지 못했습니다.");
export const exportTravelCourse = (data: TravelCourseExportRequestInterface) => fetchJson<TravelCourseExportResponseInterface>("/courses/export", { method: "POST", body: JSON.stringify(data) }, "코스 export를 만들지 못했습니다.");
export const importTravelCourse = (data: TravelCourseImportPayloadInterface) => fetchJson<TravelCourseInterface>("/courses/import", { method: "POST", body: JSON.stringify(data) }, "코스를 import하지 못했습니다.");

export const searchFriendCandidates = (query: string) => fetchJson<TravelAccountInterface[]>(`/friends/search?q=${encodeURIComponent(query)}`, undefined, "사용자를 검색하지 못했습니다.");
export const getFriends = () => fetchJson<TravelFriendInterface[]>("/friends", undefined, "친구 목록을 불러오지 못했습니다.");
export const getIncomingFriendRequests = () => fetchJson<TravelFriendRequestInterface[]>("/friends/requests/incoming", undefined, "받은 요청을 불러오지 못했습니다.");
export const getOutgoingFriendRequests = () => fetchJson<TravelFriendRequestInterface[]>("/friends/requests/outgoing", undefined, "보낸 요청을 불러오지 못했습니다.");
export const sendFriendRequest = (account: TravelAccountInterface) => fetchJson<TravelFriendRequestInterface>("/friends/requests", { method: "POST", body: JSON.stringify({ accountId: account.accountId, loginId: account.loginId }) }, "친구 요청을 보내지 못했습니다.");
export const acceptFriendRequest = (id: string) => fetchJson<TravelFriendInterface>(`/friends/requests/${id}/accept`, { method: "POST" }, "친구 요청을 수락하지 못했습니다.");
export const rejectFriendRequest = (id: string) => fetchJson<TravelFriendRequestInterface>(`/friends/requests/${id}/reject`, { method: "POST" }, "친구 요청을 거절하지 못했습니다.");
export const removeFriend = (accountId: string) => fetchVoid(`/friends/${accountId}`, { method: "DELETE" }, "친구를 삭제하지 못했습니다.");

export async function getTravelImports() {
  const batches = await fetchJson<RawImportBatch[]>("/imports", undefined, "가져오기 배치를 불러오지 못했습니다.");
  return batches.map(normalizeImportSummary);
}
export async function createTravelImport(data: TravelImportCreateRequestInterface) {
  return normalizeImportBatch(await fetchJson<RawImportBatch>("/imports", { method: "POST", body: JSON.stringify(data) }, "가져오기 배치를 만들지 못했습니다."));
}
export async function getTravelImport(id: string) {
  return normalizeImportBatch(await fetchJson<RawImportBatch>(`/imports/${id}`, undefined, "가져오기 배치를 불러오지 못했습니다."));
}
export const deleteTravelImport = (id: string) => fetchVoid(`/imports/${id}`, { method: "DELETE" }, "가져오기 배치를 삭제하지 못했습니다.");

export async function addTravelImportFiles(id: string, files: File[], clientFileIds: string[], signal?: AbortSignal): Promise<void> {
  if (files.length !== clientFileIds.length) throw new Error("파일과 clientFileId 개수가 일치하지 않습니다.");
  const body = new FormData();
  files.forEach((file) => body.append("files", file));
  clientFileIds.forEach((clientFileId) => body.append("clientFileIds", clientFileId));
  await fetchJson<{ batchId: string; files: Array<{ id: string }> }>(
    `/imports/${id}/files`,
    { method: "POST", body, signal },
    "가져올 파일을 추가하지 못했습니다.",
  );
}

export async function processTravelImport(id: string) { await fetchJson(`/imports/${id}/process`, { method: "POST" }, "가져오기 처리를 시작하지 못했습니다."); return getTravelImport(id); }
export async function patchTravelImportAsset(batchId: string, assetId: string, data: TravelImportAssetPatchInterface) { return normalizeImportBatch(await fetchJson<RawImportBatch>(`/imports/${batchId}/assets/${assetId}`, { method: "PATCH", body: JSON.stringify({ role: data.role, exclusionReason: data.exclusionReason, clusterId: data.clusterId, deleteEmptyClusters: data.deleteEmptyClusters }) }, "사진 설정을 저장하지 못했습니다.")); }
export async function patchTravelImportCluster(batchId: string, clusterId: string, data: TravelImportClusterPatchInterface) {
  const body = {
    name: data.name,
    address: data.address,
    category: data.category,
    visibility: data.visibility,
    existingPlaceId: data.existingPlaceId,
    description: data.description,
    openingHours: data.openingHours,
    specialNotes: data.specialNotes,
    tags: data.tags,
    publishAction: data.publishAction || data.decision,
    latitude: data.latitude,
    longitude: data.longitude,
    representativeAssetId: data.representativeAssetId,
    mapLink: data.mapLink,
  };
  return normalizeImportBatch(await fetchJson<RawImportBatch>(`/imports/${batchId}/clusters/${clusterId}`, { method: "PATCH", body: JSON.stringify(body) }, "장소 후보를 저장하지 못했습니다."));
}
export async function mergeTravelImportClusters(batchId: string, clusterIds: string[]) { return normalizeImportBatch(await fetchJson<RawImportBatch>(`/imports/${batchId}/clusters/merge`, { method: "POST", body: JSON.stringify({ clusterIds }) }, "장소 후보를 합치지 못했습니다.")); }
export async function splitTravelImportCluster(batchId: string, clusterId: string, assetIds: string[]) { return normalizeImportBatch(await fetchJson<RawImportBatch>(`/imports/${batchId}/clusters/split`, { method: "POST", body: JSON.stringify({ clusterId, assetIds }) }, "장소 후보를 나누지 못했습니다.")); }
export async function assignTravelImportAssets(batchId: string, clusterId: string, assetIds: string[], deleteEmptyClusters = false) { return normalizeImportBatch(await fetchJson<RawImportBatch>(`/imports/${batchId}/clusters/${clusterId}/assets/assign`, { method: "POST", body: JSON.stringify({ assetIds, deleteEmptyClusters }) }, "사진을 장소 초안에 배정하지 못했습니다.")); }
export async function createTravelImportReassignmentCluster(batchId: string, assetIds: string[], deleteEmptyClusters = false) { return normalizeImportBatch(await fetchJson<RawImportBatch>(`/imports/${batchId}/assets/reassign/new-cluster`, { method: "POST", body: JSON.stringify({ assetIds, deleteEmptyClusters }) }, "선택한 사진으로 새 장소 초안을 만들지 못했습니다.")); }
export async function createTravelImportCluster(batchId: string, data: TravelImportClusterCreateRequestInterface) { return normalizeImportBatch(await fetchJson<RawImportBatch>(`/imports/${batchId}/clusters`, { method: "POST", body: JSON.stringify(data) }, "새 장소 초안을 만들지 못했습니다.")); }
export async function createTravelImportReviewDraft(batchId: string, clusterId: string, data: TravelImportReviewDraftRequestInterface) {
  return normalizeImportBatch(await fetchJson<RawImportBatch>(
    `/imports/${batchId}/clusters/${clusterId}/reviews`,
    { method: "POST", body: JSON.stringify(data) },
    "후기 초안을 만들지 못했습니다.",
  ));
}
export async function updateTravelImportReviewDraft(batchId: string, reviewId: string, data: TravelImportReviewDraftRequestInterface) {
  return normalizeImportBatch(await fetchJson<RawImportBatch>(
    `/imports/${batchId}/reviews/${reviewId}`,
    { method: "PATCH", body: JSON.stringify(data) },
    "후기 초안을 저장하지 못했습니다.",
  ));
}
export async function deleteTravelImportReviewDraft(batchId: string, reviewId: string) {
  return normalizeImportBatch(await fetchJson<RawImportBatch>(
    `/imports/${batchId}/reviews/${reviewId}`,
    { method: "DELETE" },
    "후기 초안을 삭제하지 못했습니다.",
  ));
}
export async function validateTravelImport(id: string): Promise<TravelImportValidationInterface> {
  const result = await fetchJson<{ valid: boolean; errors: unknown[]; warnings?: unknown[] }>(`/imports/${id}/validate`, { method: "POST" }, "가져오기 내용을 검증하지 못했습니다.");
  const warnings = result.warnings || [];
  const incomplete = warnings.filter((item) => {
    if (!item || typeof item !== "object") return false;
    return ["incomplete-review", "incomplete-review-draft"].includes((item as { code?: string }).code || "");
  });
  return {
    valid: result.valid,
    errors: result.errors.map(validationMessage),
    warnings: warnings.map(validationMessage),
    incompleteReviewDraftIds: incomplete.map((item) => {
      const issue = item as { reviewId?: string; reviewDraftId?: string; draftId?: string };
      return String(issue.reviewId || issue.reviewDraftId || issue.draftId || "");
    }).filter(Boolean),
  };
}
export async function publishTravelImport(id: string) { return normalizeImportBatch(await fetchJson<RawImportBatch>(`/imports/${id}/publish`, { method: "POST" }, "가져오기 내용을 게시하지 못했습니다.")); }
export async function getTravelImportManifest(id: string): Promise<TravelImportManifestInterface> { return fetchJson<TravelImportManifestInterface>(`/imports/${id}/manifest`, undefined, "manifest를 만들지 못했습니다."); }
export const getTravelImportAssetPreviewUrl = (batchId: string, assetId: string) => `${TRAVEL_API_BASE_URL}/imports/${batchId}/assets/${assetId}/preview`;
export const getTravelImportAssetThumbnailUrl = (batchId: string, assetId: string) => `${TRAVEL_API_BASE_URL}/imports/${batchId}/assets/${assetId}/thumbnail`;
