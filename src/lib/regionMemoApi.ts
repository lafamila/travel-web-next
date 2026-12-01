import type { LinkedMemoAdapter, LinkedMemoDocument } from "@lafamila/todo-memo-editor";

export interface RegionMemoBinding {
  connected: boolean;
  linkId?: string;
}

export type RegionMemoConnectionState = "healthy" | "revoked" | "session-expired" | "stale";

interface ApiErrorPayload {
  code?: unknown;
  message?: unknown;
  detail?: unknown;
}

export class RegionMemoRequestError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(
    message: string,
    status: number,
    code?: string,
  ) {
    super(message);
    this.name = "RegionMemoRequestError";
    this.status = status;
    this.code = code;
  }
}

function regionMemoBase(regionKey: string): string {
  return `/api/regions/${encodeURIComponent(regionKey)}/todo-memo`;
}

function errorCode(payload: ApiErrorPayload | null): string | undefined {
  const detail = payload?.detail;
  if (detail && typeof detail === "object") {
    const record = detail as { code?: unknown; message?: unknown };
    return typeof record.code === "string" ? record.code : undefined;
  }
  return typeof payload?.code === "string" ? payload.code : undefined;
}

function requestMessage(status: number, code: string | undefined, action: "binding" | "connect" | "detach" | "load" | "save") {
  if (action === "connect") {
    if (code === "external_link_key_expired") return "등록 키가 만료되었습니다. Todo에서 새 키를 발급해 주세요.";
    if (code === "external_link_key_used") return "이미 사용된 등록 키입니다. Todo에서 새 키를 발급해 주세요.";
    if (code === "external_link_source_moved") return "메모가 다른 프로젝트로 이동해 이 키를 사용할 수 없습니다.";
    if (status === 404) return "등록 키가 유효하지 않거나 이미 철회되었습니다.";
    if (status === 409) return "이 지역에는 이미 연결이 있거나 등록 키를 사용할 수 없습니다.";
  }
  if (
    (action === "load" || action === "save")
    && code === "todo_memo_request_failed"
    && [401, 403, 404].includes(status)
  ) {
    return "Todo 연결이 철회되었거나 이 메모에 대한 접근 권한이 없습니다.";
  }
  if ((action === "load" || action === "save") && status === 401) {
    return "Travel 로그인이 만료되었습니다. 다시 로그인한 뒤 메모를 열어 주세요.";
  }
  if (
    status === 409
    && (code === "todo_memo_binding_conflict" || code === "todo_memo_binding_changed")
  ) {
    return "다른 창에서 이 지역의 Todo 연결이 변경되었습니다. 연결 상태를 새로고침해 주세요.";
  }
  if (action === "save" && status === 409) {
    return code === "external_memo_reservation_lost"
      ? "저장 순서가 변경되었습니다. 입력은 보존되었으며 Todo의 최신 내용을 확인해야 합니다."
      : "Todo 원본이 변경되었습니다. 입력은 보존되었으며 서버 버전을 확인해야 합니다.";
  }
  if (action === "save" && status === 423) return "Todo 또는 다른 창에서 이 메모를 편집 중입니다. 입력은 그대로 보존됩니다.";
  if (status === 429) return "Todo가 다른 저장 요청을 처리 중입니다. 잠시 후 다시 시도해 주세요.";
  if (status >= 500) return "Todo 메모 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.";
  if (action === "binding") return "이 지역의 Todo 연결 상태를 불러오지 못했습니다.";
  if (action === "detach") return "Travel의 Todo 연결을 해제하지 못했습니다.";
  if (action === "connect") return "Todo 메모를 연결하지 못했습니다.";
  if (action === "load") return "Todo 메모를 불러오지 못했습니다.";
  return "Todo 메모를 저장하지 못했습니다. 입력은 그대로 보존됩니다.";
}

async function request<T>(
  url: string,
  action: "binding" | "connect" | "detach" | "load" | "save",
  init: RequestInit,
): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    cache: "no-store",
    ...init,
    headers: {
      Accept: "application/json",
      ...init.headers,
    },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as ApiErrorPayload | null;
    const code = errorCode(payload);
    throw new RegionMemoRequestError(requestMessage(response.status, code, action), response.status, code);
  }
  return response.json() as Promise<T>;
}

export function getRegionMemoBinding(regionKey: string, signal: AbortSignal): Promise<RegionMemoBinding> {
  return request(`${regionMemoBase(regionKey)}/binding`, "binding", { method: "GET", signal });
}

export function connectRegionMemo(regionKey: string, key: string, signal: AbortSignal): Promise<RegionMemoBinding> {
  return request(`${regionMemoBase(regionKey)}/binding`, "connect", {
    method: "POST",
    signal,
    headers: {
      "Content-Type": "application/json",
      "X-Travel-Memo": "1",
    },
    body: JSON.stringify({ key }),
  });
}

export async function detachRegionMemo(regionKey: string, linkId: string, signal: AbortSignal): Promise<void> {
  const path = `${regionMemoBase(regionKey)}/binding`;
  const response = await fetch(`${path}?linkId=${encodeURIComponent(linkId)}`, {
    method: "DELETE",
    signal,
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      "X-Travel-Memo": "1",
    },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as ApiErrorPayload | null;
    const code = errorCode(payload);
    throw new RegionMemoRequestError(requestMessage(response.status, code, "detach"), response.status, code);
  }
}

export function createRegionMemoAdapter(
  regionKey: string,
  linkId: string,
  onConnectionState?: (state: RegionMemoConnectionState) => void,
): LinkedMemoAdapter {
  const base = `${regionMemoBase(regionKey)}?linkId=${encodeURIComponent(linkId)}`;

  async function memoRequest<T>(action: "load" | "save", init: RequestInit): Promise<T> {
    try {
      const result = await request<T>(base, action, init);
      onConnectionState?.("healthy");
      return result;
    } catch (error) {
      if (
        error instanceof RegionMemoRequestError
        && error.code === "todo_memo_request_failed"
        && [401, 403, 404].includes(error.status)
      ) {
        onConnectionState?.("revoked");
      } else if (error instanceof RegionMemoRequestError && error.status === 401) {
        onConnectionState?.("session-expired");
      } else if (
        error instanceof RegionMemoRequestError
        && error.status === 409
        && (error.code === "todo_memo_binding_conflict" || error.code === "todo_memo_binding_changed")
      ) {
        onConnectionState?.("stale");
      }
      throw error;
    }
  }

  return {
    load: (signal) => memoRequest<LinkedMemoDocument>("load", { method: "GET", signal }),
    save: (input, signal) => memoRequest<LinkedMemoDocument>("save", {
      method: "PUT",
      signal,
      headers: {
        "Content-Type": "application/json",
        "X-Travel-Memo": "1",
      },
      body: JSON.stringify(input),
    }),
  };
}

export function getRegionMemoImageUrl(regionKey: string, attachmentId: string, linkId: string): string {
  const imagePath = `${regionMemoBase(regionKey)}/images/${encodeURIComponent(attachmentId)}`;
  return `${imagePath}?linkId=${encodeURIComponent(linkId)}`;
}
