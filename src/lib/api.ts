import { TRAVEL_API_BASE_URL } from "./constants";
import type {
  GoogleMapsLinkResolutionInterface,
  TravelAccountInterface,
  TravelCourseExportRequestInterface,
  TravelCourseExportResponseInterface,
  TravelCourseImportPayloadInterface,
  TravelCourseInterface,
  TravelFriendInterface,
  TravelFriendRequestInterface,
  TravelPlaceInterface,
  TravelPlaceRequestInterface,
  TravelReviewInterface,
  TravelReviewRequestInterface,
  TravelUploadedFileInterface,
  TravelUserInterface,
} from "./types";

interface ApiErrorShape {
  detail?: string;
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
    data?.detail || data?.error_description || data?.message || fallback,
    response.status,
    data?.error,
  );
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
export const requestTravelAccess = (message: string) => fetchVoid(
  "/session/service-application",
  { method: "POST", body: JSON.stringify({ message }) },
  "사용 신청에 실패했습니다.",
);

export async function getTravelPlaces(bbox?: { swLat: number; swLng: number; neLat: number; neLng: number }) {
  const query = bbox ? `?${new URLSearchParams({
    sw_lat: String(bbox.swLat), sw_lng: String(bbox.swLng),
    ne_lat: String(bbox.neLat), ne_lng: String(bbox.neLng),
  })}` : "";
  return fetchJson<TravelPlaceInterface[]>(`/places${query}`, undefined, "장소를 불러오지 못했습니다.");
}

export const getTravelPlace = (id: string) => fetchJson<TravelPlaceInterface>(`/places/${id}`, undefined, "장소를 불러오지 못했습니다.");
export const createTravelPlace = (data: TravelPlaceRequestInterface) => fetchJson<TravelPlaceInterface>("/places", { method: "POST", body: JSON.stringify(data) }, "장소를 등록하지 못했습니다.");
export const updateTravelPlace = (id: string, data: Partial<TravelPlaceRequestInterface>) => fetchJson<TravelPlaceInterface>(`/places/${id}`, { method: "PUT", body: JSON.stringify(data) }, "장소를 수정하지 못했습니다.");
export const deleteTravelPlace = (id: string) => fetchVoid(`/places/${id}`, { method: "DELETE" }, "장소를 삭제하지 못했습니다.");
export const createTravelReview = (id: string, data: TravelReviewRequestInterface) => fetchJson<TravelReviewInterface>(`/places/${id}/reviews`, { method: "POST", body: JSON.stringify(data) }, "후기를 저장하지 못했습니다.");
export const resolveTravelGoogleMapsLink = (url: string) => fetchJson<GoogleMapsLinkResolutionInterface>("/places/resolve-google-link", { method: "POST", body: JSON.stringify({ url }) }, "Google Maps 링크를 처리하지 못했습니다.");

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
