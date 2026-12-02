"use client";

import dynamic from "next/dynamic";
import {
  AlertTriangle,
  CheckCircle2,
  Link2,
  LoaderCircle,
  NotebookPen,
  RefreshCw,
  Unlink,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  connectRegionMemo,
  createRegionMemoAdapter,
  detachRegionMemo,
  getRegionMemoBinding,
  getRegionMemoImageUrl,
  RegionMemoRequestError,
  type RegionMemoBinding,
  type RegionMemoConnectionState,
} from "@/lib/regionMemoApi";
import styles from "./RegionMemoControl.module.css";

const LinkedMemoView = dynamic(
  () => import("@lafamila/todo-memo-editor").then((module) => module.LinkedMemoView),
  {
    ssr: false,
    loading: () => (
      <div className={styles.editorLoading} role="status">
        <LoaderCircle size={18} aria-hidden="true" /> 편집기 불러오는 중...
      </div>
    ),
  },
);

interface RegionMemoControlProps {
  region: { key: string; name: string } | null;
  accountSub: string;
  triggerContainer?: HTMLElement | null;
}

interface PinnedRegion {
  key: string;
  name: string;
}

type BindingState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; binding: RegionMemoBinding };

function messageOf(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function confirmDraftDiscard(message: string) {
  return globalThis.confirm?.(message) ?? false;
}

export function RegionMemoControl({ region, accountSub, triggerContainer }: RegionMemoControlProps) {
  const [pinnedRegion, setPinnedRegion] = useState<PinnedRegion | null>(null);
  const closeModal = useCallback(() => setPinnedRegion(null), []);

  const trigger = region ? (
    <button
      type="button"
      className={styles.control}
      aria-label={`${region.name} Todo 메모 열기`}
      title={`${region.name} Todo 메모`}
      onClick={() => setPinnedRegion({ key: region.key, name: region.name })}
    >
      <NotebookPen size={16} aria-hidden="true" />
      <span>Todo 메모</span>
    </button>
  ) : null;

  return (
    <>
      {triggerContainer ? createPortal(trigger, triggerContainer) : trigger}
      {pinnedRegion ? (
        <RegionMemoModal
          accountSub={accountSub}
          region={pinnedRegion}
          onClose={closeModal}
        />
      ) : null}
    </>
  );
}

function RegionMemoModal({
  accountSub,
  region,
  onClose,
}: {
  accountSub: string;
  region: PinnedRegion;
  onClose: () => void;
}) {
  const [bindingState, setBindingState] = useState<BindingState>({ status: "loading" });
  const [registrationKey, setRegistrationKey] = useState("");
  const [operation, setOperation] = useState<"connect" | "detach" | null>(null);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [bindingRefreshSuggested, setBindingRefreshSuggested] = useState(false);
  const [connectionState, setConnectionState] = useState<RegionMemoConnectionState>("healthy");
  const [dirty, setDirty] = useState(false);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const bindingAbortRef = useRef<AbortController | null>(null);
  const operationAbortRef = useRef<AbortController | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  const requestClose = useCallback(() => {
    if (operation) return;
    if (dirty && !confirmDraftDiscard("저장하지 않은 메모 변경을 버리고 닫을까요?")) return;
    onClose();
  }, [dirty, onClose, operation]);

  const loadBinding = useCallback(async () => {
    bindingAbortRef.current?.abort();
    const controller = new AbortController();
    bindingAbortRef.current = controller;
    setBindingState({ status: "loading" });
    setOperationError(null);
    setBindingRefreshSuggested(false);
    try {
      const binding = await getRegionMemoBinding(region.key, controller.signal);
      if (!controller.signal.aborted) setBindingState({ status: "ready", binding });
    } catch (error) {
      if (!controller.signal.aborted) {
        setBindingState({
          status: "error",
          message: messageOf(error, "Todo 연결 상태를 불러오지 못했습니다."),
        });
      }
    }
  }, [region.key]);

  useEffect(() => {
    const controller = new AbortController();
    bindingAbortRef.current = controller;
    getRegionMemoBinding(region.key, controller.signal)
      .then((binding) => {
        if (!controller.signal.aborted) setBindingState({ status: "ready", binding });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setBindingState({
            status: "error",
            message: messageOf(error, "Todo 연결 상태를 불러오지 못했습니다."),
          });
        }
      });
    return () => controller.abort();
  }, [region.key]);

  useEffect(() => () => {
    bindingAbortRef.current?.abort();
    operationAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();

    const trapFocus = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = Array.from(panelRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      )).filter((element) => !element.hidden);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", trapFocus);
    return () => {
      window.removeEventListener("keydown", trapFocus);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, []);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      requestClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [requestClose]);

  const binding = bindingState.status === "ready" ? bindingState.binding : null;
  const connected = binding?.connected === true;
  const linkId = binding?.linkId ?? "";
  const showRegistration = !connected;
  const adapter = useMemo(
    () => createRegionMemoAdapter(region.key, linkId, setConnectionState),
    [linkId, region.key],
  );
  const targetKey = JSON.stringify([
    accountSub,
    region.key,
    binding?.linkId ?? "connected",
    editorEpoch,
  ]);

  const connect = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const key = registrationKey.trim();
    if (!key || operation) return;
    if (dirty && !confirmDraftDiscard("새 Todo 연결로 바꾸면 저장하지 않은 변경을 버립니다. 계속할까요?")) return;

    setRegistrationKey("");
    setOperation("connect");
    setOperationError(null);
    operationAbortRef.current?.abort();
    const controller = new AbortController();
    operationAbortRef.current = controller;
    try {
      const nextBinding = await connectRegionMemo(region.key, key, controller.signal);
      if (controller.signal.aborted) return;
      setBindingState({ status: "ready", binding: nextBinding });
      setConnectionState("healthy");
      setBindingRefreshSuggested(false);
      setDirty(false);
      setEditorEpoch((value) => value + 1);
    } catch (error) {
      if (!controller.signal.aborted) {
        setOperationError(messageOf(error, "Todo 메모를 연결하지 못했습니다."));
        setBindingRefreshSuggested(error instanceof RegionMemoRequestError && error.status === 409);
      }
    } finally {
      if (!controller.signal.aborted) setOperation(null);
    }
  };

  const detach = async () => {
    if (!connected || operation) return;
    const warning = dirty
      ? "저장하지 않은 변경을 버리고 Travel의 Todo 연결을 해제할까요? Todo 원본 메모는 삭제되지 않습니다."
      : "Travel의 Todo 연결을 해제할까요? Todo 원본 메모는 삭제되지 않습니다.";
    if (!confirmDraftDiscard(warning)) return;

    setOperation("detach");
    setOperationError(null);
    operationAbortRef.current?.abort();
    const controller = new AbortController();
    operationAbortRef.current = controller;
    try {
      await detachRegionMemo(region.key, linkId, controller.signal);
      if (controller.signal.aborted) return;
      setBindingState({ status: "ready", binding: { connected: false } });
      setConnectionState("healthy");
      setBindingRefreshSuggested(false);
      setDirty(false);
      setEditorEpoch((value) => value + 1);
    } catch (error) {
      if (!controller.signal.aborted) {
        setOperationError(messageOf(error, "Travel의 Todo 연결을 해제하지 못했습니다."));
      }
    } finally {
      if (!controller.signal.aborted) setOperation(null);
    }
  };

  return createPortal(
    <div
      className={styles.backdrop}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <section
        ref={panelRef}
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="region-memo-title"
      >
        <header className={styles.header}>
          <div className={styles.heading}>
            <NotebookPen size={19} aria-hidden="true" />
            <div>
              <h2 id="region-memo-title">{region.name} Todo 메모</h2>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            className={styles.iconButton}
            onClick={requestClose}
            disabled={Boolean(operation)}
            aria-label="Todo 메모 닫기"
            title="닫기"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className={styles.body}>
          {bindingState.status === "loading" ? (
            <div className={styles.centerState} role="status">
              <LoaderCircle size={18} aria-hidden="true" /> 연결 상태 확인 중...
            </div>
          ) : null}

          {bindingState.status === "error" ? (
            <div className={styles.centerState} role="alert">
              <AlertTriangle size={19} aria-hidden="true" />
              <p>{bindingState.message}</p>
              <button type="button" className={styles.secondaryButton} onClick={() => void loadBinding()}>
                <RefreshCw size={15} aria-hidden="true" /> 다시 시도
              </button>
            </div>
          ) : null}

          {bindingState.status === "ready" ? (
            <>
              <div className={styles.bindingBar} data-connected={connected}>
                <span className={styles.bindingStatus}>
                  {connected ? <CheckCircle2 size={16} aria-hidden="true" /> : <Unlink size={16} aria-hidden="true" />}
                  {connected
                    ? "내 메모 연결됨"
                    : "연결된 메모 없음"}
                </span>
                {connected && connectionState !== "session-expired" ? (
                  <button
                    type="button"
                    className={styles.detachButton}
                    onClick={() => void detach()}
                    disabled={Boolean(operation)}
                  >
                    {operation === "detach"
                      ? <LoaderCircle size={14} aria-hidden="true" />
                      : <Unlink size={14} aria-hidden="true" />}
                    연결 해제
                  </button>
                ) : null}
              </div>

              {connectionState === "revoked" ? (
                <div className={styles.revokedNotice} role="alert">
                  <AlertTriangle size={17} aria-hidden="true" />
                  <p>
                    Todo에서 연결이 철회되었거나 편집 권한이 없어졌습니다.
                    Travel 연결을 해제하면 새 등록 키로 다시 연결할 수 있습니다.
                  </p>
                </div>
              ) : null}

              {connectionState === "session-expired" ? (
                <div className={styles.sessionNotice} role="alert">
                  <AlertTriangle size={17} aria-hidden="true" />
                  <p>Travel 로그인이 만료되었습니다. 현재 연결은 그대로 두고 다시 로그인해 주세요.</p>
                  <a className={styles.secondaryButton} href="/login">다시 로그인</a>
                </div>
              ) : null}

              {connectionState === "stale" ? (
                <div className={styles.revokedNotice} role="alert">
                  <AlertTriangle size={17} aria-hidden="true" />
                  <p>다른 창에서 이 지역의 연결이 변경되었습니다. 아래 새로고침으로 현재 연결을 확인하세요.</p>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    onClick={async () => {
                      if (dirty && !confirmDraftDiscard("현재 연결을 확인하면 저장하지 않은 변경을 버립니다. 계속할까요?")) return;
                      await loadBinding();
                      setDirty(false);
                      setConnectionState("healthy");
                      setEditorEpoch((value) => value + 1);
                    }}
                  >
                    <RefreshCw size={14} aria-hidden="true" /> 연결 새로고침
                  </button>
                </div>
              ) : null}

              {showRegistration ? (
                <form className={styles.registration} onSubmit={(event) => void connect(event)}>
                  <div className={styles.serviceKeyRow}>
                    <span>Todo 서비스 키</span>
                    <code>travel</code>
                  </div>
                  <label htmlFor="region-memo-registration-key">
                    {connected ? "새 등록 키" : "등록 키"}
                  </label>
                  <div className={styles.registrationRow}>
                    <input
                      id="region-memo-registration-key"
                      type="password"
                      value={registrationKey}
                      onChange={(event) => setRegistrationKey(event.target.value)}
                      placeholder="tmlk_..."
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      disabled={Boolean(operation)}
                    />
                    <button
                      type="submit"
                      className={styles.primaryButton}
                      disabled={!registrationKey.trim() || Boolean(operation)}
                    >
                      {operation === "connect"
                        ? <LoaderCircle size={15} aria-hidden="true" />
                        : <Link2 size={15} aria-hidden="true" />}
                      {connected ? "다시 연결" : "연결"}
                    </button>
                  </div>
                  <p>Todo에서 메모의 외부 서비스 연결 키를 발급한 뒤 여기에 한 번만 입력합니다.</p>
                </form>
              ) : null}

              {operationError ? (
                <div className={styles.operationError} role="alert">
                  <p>{operationError}</p>
                  {bindingRefreshSuggested ? (
                    <button type="button" className={styles.secondaryButton} onClick={() => void loadBinding()}>
                      <RefreshCw size={14} aria-hidden="true" /> 연결 상태 새로고침
                    </button>
                  ) : null}
                </div>
              ) : null}

              {connected ? (
                <div className={styles.editorShell}>
                  <LinkedMemoView
                    key={targetKey}
                    targetKey={targetKey}
                    adapter={adapter}
                    confirmDiscard={() => confirmDraftDiscard("저장하지 않은 변경을 버리고 Todo 원본을 다시 불러올까요?")}
                    onDirtyChange={setDirty}
                    resolveAttachmentImageUrl={(attachmentId) => getRegionMemoImageUrl(region.key, attachmentId, linkId)}
                  />
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </section>
    </div>,
    document.body,
  );
}
