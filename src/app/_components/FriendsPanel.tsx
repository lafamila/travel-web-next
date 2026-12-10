"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Check, MapPinned, Search, UserMinus, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import {
  acceptFriendRequest,
  getFriends,
  getIncomingFriendRequests,
  getOutgoingFriendRequests,
  rejectFriendRequest,
  removeFriend,
  searchFriendCandidates,
  sendFriendRequest,
} from "@/lib/api";
import type {
  TravelAccountInterface,
  TravelFriendInterface,
  TravelFriendRequestInterface,
} from "@/lib/types";
import styles from "./FriendsPanel.module.css";

interface FriendsPanelProps {
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
  onViewPlaces: (account: TravelAccountInterface) => void;
}

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function nameOf(account?: TravelAccountInterface) {
  return account?.displayName || account?.name || account?.loginId || account?.username || "알 수 없는 사용자";
}

function friendAccount(friend: TravelFriendInterface): TravelAccountInterface {
  return friend.friend;
}

export function FriendsPanel({ open, onClose, onChanged, onViewPlaces }: FriendsPanelProps) {
  const [friends, setFriends] = useState<TravelFriendInterface[]>([]);
  const [incoming, setIncoming] = useState<TravelFriendRequestInterface[]>([]);
  const [outgoing, setOutgoing] = useState<TravelFriendRequestInterface[]>([]);
  const [results, setResults] = useState<TravelAccountInterface[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();
  const searchInputId = useId();

  const load = useCallback(async () => {
    setError("");
    try {
      const [friendList, received, sent] = await Promise.all([
        getFriends(),
        getIncomingFriendRequests(),
        getOutgoingFriendRequests(),
      ]);
      setFriends(friendList);
      setIncoming(received);
      setOutgoing(sent);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "친구 정보를 불러오지 못했습니다.");
    }
  }, []);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    // Refresh relationship state each time the dialog opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (open) void load();
  }, [open, load]);

  useEffect(() => {
    if (!open) return;

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusFrame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;

      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((element) => element.getClientRects().length > 0);
      if (!focusable.length) {
        event.preventDefault();
        dialogRef.current.focus();
        return;
      }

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

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [open]);

  if (!open) return null;

  const run = async (action: () => Promise<unknown>, refreshPlaces = false) => {
    setBusy(true);
    setError("");
    try {
      await action();
      await load();
      if (refreshPlaces) onChanged();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "요청을 처리하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const search = async (event: FormEvent) => {
    event.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    setError("");
    try {
      setResults(await searchFriendCandidates(query.trim()));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "검색에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={styles.backdrop}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={busy}
        tabIndex={-1}
      >
        <header className={styles.header}>
          <h2 id={titleId} className="text-lg font-semibold text-white">친구 관리</h2>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-md border border-[#344550] text-slate-400 transition hover:border-[#526875] hover:text-white"
            aria-label="친구 관리 닫기"
          >
            <X size={17} />
          </button>
        </header>

        <div className={styles.body}>
          {error && (
            <p role="alert" className="mb-4 rounded-md border border-rose-400/25 bg-rose-400/10 px-3 py-2 text-sm text-rose-100">
              {error}
            </p>
          )}

          <section aria-labelledby={`${titleId}-search`}>
            <h3 id={`${titleId}-search`} className="text-sm font-semibold text-slate-200">사용자 검색</h3>
            <form onSubmit={(event) => void search(event)} className="mt-2 flex gap-2">
              <label htmlFor={searchInputId} className="sr-only">아이디, 이름 또는 이메일로 사용자 검색</label>
              <input
                id={searchInputId}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="아이디, 이름 또는 이메일"
                autoComplete="off"
                className="min-w-0 flex-1 rounded-md border border-[#344550] bg-[#17232d] px-3 py-2 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-[#62d6bd]/70"
              />
              <Button
                type="submit"
                size="sm"
                disabled={busy || !query.trim()}
                className="grid w-9 place-items-center rounded-md bg-[#62d6bd] px-0 text-[#111a22] hover:bg-[#7be0ca]"
              >
                <Search size={16} />
                <span className="sr-only">검색</span>
              </Button>
            </form>
            <div className="mt-2 space-y-1.5" aria-live="polite">
              {results.map((account) => (
                <AccountRow
                  key={account.accountId}
                  account={account}
                  action={(
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#263640] text-xs text-slate-100 hover:bg-[#30444f]"
                      onClick={() => void run(() => sendFriendRequest(account))}
                    >
                      <UserPlus size={14} /> 요청
                    </Button>
                  )}
                />
              ))}
            </div>
          </section>

          <div className={styles.columns}>
            <FriendSection title="받은 요청" count={incoming.length} accent>
              {incoming.length ? incoming.map((request) => (
                <AccountRow
                  key={request.id}
                  account={request.requester}
                  action={(
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        disabled={busy}
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#62d6bd] text-xs text-[#111a22] hover:bg-[#7be0ca]"
                        onClick={() => void run(() => acceptFriendRequest(request.id), true)}
                      >
                        <Check size={14} /> 수락
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        className="grid w-8 place-items-center rounded-md px-0 text-slate-400 hover:bg-[#263640] hover:text-white"
                        onClick={() => void run(() => rejectFriendRequest(request.id))}
                      >
                        <X size={14} />
                        <span className="sr-only">{nameOf(request.requester)}의 요청 거절</span>
                      </Button>
                    </div>
                  )}
                />
              )) : <Empty text="받은 요청이 없습니다." />}
            </FriendSection>

            <FriendSection title="친구" count={friends.length} accent>
              {friends.length ? friends.map((friend) => {
                const account = friendAccount(friend);
                return (
                  <AccountRow
                    key={account.accountId}
                    account={account}
                    action={(
                      <div className="flex gap-1">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          className="inline-flex items-center gap-1.5 rounded-md bg-[#263640] text-xs text-slate-100 hover:bg-[#30444f]"
                          onClick={() => onViewPlaces(account)}
                        >
                          <MapPinned size={14} />
                          <span className="sr-only">{nameOf(account)}의 </span>장소
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          className="grid w-8 place-items-center rounded-md px-0 text-slate-500 hover:bg-rose-400/10 hover:text-rose-300"
                          onClick={() => void run(() => removeFriend(account.accountId), true)}
                        >
                          <UserMinus size={14} />
                          <span className="sr-only">{nameOf(account)} 친구 삭제</span>
                        </Button>
                      </div>
                    )}
                  />
                );
              }) : <Empty text="아직 친구가 없습니다." />}
            </FriendSection>

            <div className={styles.fullWidth}>
              <FriendSection title="보낸 요청" count={outgoing.length}>
                {outgoing.length ? outgoing.map((request) => (
                  <AccountRow
                    key={request.id}
                    account={request.addressee}
                    action={<span className="text-xs text-amber-200/70">승인 대기</span>}
                  />
                )) : <Empty text="대기 중인 요청이 없습니다." />}
              </FriendSection>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function FriendSection({
  title,
  count,
  accent = false,
  children,
}: {
  title: string;
  count: number;
  accent?: boolean;
  children: ReactNode;
}) {
  return (
    <section>
      <h3 className="text-sm font-semibold text-slate-200">
        {title}
        <span className={`ml-1 ${accent ? "text-[#62d6bd]" : "text-slate-500"}`}>{count}</span>
      </h3>
      <div className="mt-2 space-y-1.5">{children}</div>
    </section>
  );
}

function AccountRow({ account, action }: { account?: TravelAccountInterface; action: ReactNode }) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-3 rounded-md border border-[#2a3944] bg-[#17232d] px-3 py-2">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-white">{nameOf(account)}</p>
        <p className="truncate text-xs text-slate-500">@{account?.loginId || account?.username || account?.accountId}</p>
      </div>
      <div className="shrink-0">{action}</div>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="rounded-md border border-dashed border-[#344550] px-3 py-3 text-center text-xs text-slate-500">{text}</p>;
}
