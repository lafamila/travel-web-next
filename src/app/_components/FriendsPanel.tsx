"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Check, Search, UserMinus, UserPlus, X } from "lucide-react";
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
import type { TravelAccountInterface, TravelFriendInterface, TravelFriendRequestInterface } from "@/lib/types";

interface FriendsPanelProps {
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
  onViewPlaces: (account: TravelAccountInterface) => void;
}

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

  const load = useCallback(async () => {
    setError("");
    try {
      const [friendList, received, sent] = await Promise.all([getFriends(), getIncomingFriendRequests(), getOutgoingFriendRequests()]);
      setFriends(friendList); setIncoming(received); setOutgoing(sent);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "친구 정보를 불러오지 못했습니다.");
    }
  }, []);

  useEffect(() => {
    if (open) {
      // Synchronize the drawer with remote relationship state when opened.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void load();
    }
  }, [open, load]);
  if (!open) return null;

  const run = async (action: () => Promise<unknown>, refreshPlaces = false) => {
    setBusy(true); setError("");
    try { await action(); await load(); if (refreshPlaces) onChanged(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "요청을 처리하지 못했습니다."); }
    finally { setBusy(false); }
  };

  const search = async (event: FormEvent) => {
    event.preventDefault(); if (!query.trim()) return;
    setBusy(true); setError("");
    try { setResults(await searchFriendCandidates(query.trim())); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "검색에 실패했습니다."); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[80] flex justify-end bg-black/55 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="친구 관리">
      <button className="min-w-0 flex-1" onClick={onClose} aria-label="친구 관리 닫기" />
      <aside className="h-full w-full max-w-lg overflow-y-auto border-l border-white/10 bg-[#071019] p-5 shadow-2xl">
        <div className="flex items-center justify-between"><div><p className="text-xs uppercase tracking-[.22em] text-sky-300/70">Sharing</p><h2 className="mt-1 text-2xl font-semibold text-white">친구 관리</h2></div><button onClick={onClose} className="rounded-full border border-white/10 p-2 text-white/60 hover:text-white" aria-label="닫기"><X size={18} /></button></div>
        {error && <p role="alert" className="mt-4 rounded-xl border border-rose-400/25 bg-rose-400/10 px-3 py-2 text-sm text-rose-100">{error}</p>}

        <section className="mt-6"><h3 className="text-sm font-semibold text-white">사용자 검색</h3>
          <form onSubmit={(event) => void search(event)} className="mt-3 flex gap-2"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="login id, 이름 또는 이메일" className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none" /><Button type="submit" size="sm" disabled={busy} className="rounded-xl bg-sky-300 text-slate-950"><Search size={16} /></Button></form>
          <div className="mt-3 space-y-2">{results.map((account) => <AccountRow key={account.accountId} account={account} action={<Button size="sm" variant="secondary" disabled={busy} onClick={() => void run(() => sendFriendRequest(account))}><UserPlus size={14} /> 요청</Button>} />)}</div>
        </section>

        <section className="mt-7"><h3 className="text-sm font-semibold text-white">받은 요청 <span className="text-sky-300">{incoming.length}</span></h3><div className="mt-3 space-y-2">{incoming.length ? incoming.map((request) => <AccountRow key={request.id} account={request.requester} action={<div className="flex gap-1"><Button size="sm" disabled={busy} onClick={() => void run(() => acceptFriendRequest(request.id), true)}><Check size={14} /> 수락</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => rejectFriendRequest(request.id))}>거절</Button></div>} />) : <Empty text="받은 요청이 없습니다." />}</div></section>

        <section className="mt-7"><h3 className="text-sm font-semibold text-white">친구 <span className="text-sky-300">{friends.length}</span></h3><p className="mt-1 text-xs text-white/40">친구가 공개한 장소는 지도와 코스 선택 목록에 함께 표시됩니다.</p><div className="mt-3 space-y-2">{friends.length ? friends.map((friend) => { const account = friendAccount(friend); return <AccountRow key={account.accountId} account={account} action={<div className="flex gap-1"><Button size="sm" variant="secondary" disabled={busy} onClick={() => onViewPlaces(account)}>장소 보기</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => removeFriend(account.accountId), true)}><UserMinus size={14} /> 삭제</Button></div>} />; }) : <Empty text="아직 친구가 없습니다." />}</div></section>

        <section className="mt-7"><h3 className="text-sm font-semibold text-white">보낸 요청 <span className="text-white/40">{outgoing.length}</span></h3><div className="mt-3 space-y-2">{outgoing.length ? outgoing.map((request) => <AccountRow key={request.id} account={request.addressee} action={<span className="text-xs text-amber-200/70">승인 대기</span>} />) : <Empty text="대기 중인 요청이 없습니다." />}</div></section>
      </aside>
    </div>
  );
}

function AccountRow({ account, action }: { account?: TravelAccountInterface; action: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[.04] p-3"><div className="min-w-0"><p className="truncate text-sm font-medium text-white">{nameOf(account)}</p><p className="truncate text-xs text-white/40">@{account?.loginId || account?.username || account?.accountId}</p></div>{action}</div>;
}

function Empty({ text }: { text: string }) { return <p className="rounded-xl border border-dashed border-white/10 px-3 py-4 text-center text-xs text-white/35">{text}</p>; }
