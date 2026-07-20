"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { requestTravelAccess } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";

export function AccessRequest() {
  const { logout } = useAuth();
  const [message, setMessage] = useState("travel 서비스를 사용하기 위해 user 권한을 요청합니다.");
  const [status, setStatus] = useState<"idle" | "submitting" | "submitted">("idle");
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setStatus("submitting");
    setError("");
    try {
      await requestTravelAccess(message.trim());
      setStatus("submitted");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "사용 신청에 실패했습니다.");
      setStatus("idle");
    }
  };

  return (
    <main className="grid min-h-screen place-items-center bg-[#050b14] px-5 py-12">
      <section className="w-full max-w-xl rounded-[2rem] border border-white/10 bg-slate-950 p-8 shadow-2xl">
        <p className="text-xs font-semibold uppercase tracking-[.25em] text-sky-300">Visitor access</p>
        <h1 className="mt-3 text-3xl font-semibold text-white">Travel 사용 신청</h1>
        <p className="mt-4 text-sm leading-6 text-white/55">현재 계정은 visitor 권한입니다. 관리자가 신청을 승인한 후 다시 로그인하면 장소와 코스를 사용할 수 있습니다.</p>
        {status === "submitted" ? (
          <div className="mt-7 space-y-5">
            <p className="rounded-xl border border-emerald-400/25 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-100">신청이 접수되었습니다. 승인 후 다시 로그인해 주세요.</p>
            <Button className="w-full rounded-xl bg-white/10 text-white hover:bg-white/15" onClick={() => void logout()}>로그아웃</Button>
          </div>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="mt-7 space-y-4">
            <label className="block text-sm text-white/65">신청 메시지
              <textarea value={message} onChange={(event) => setMessage(event.target.value)} rows={5} required className="mt-2 w-full resize-none rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none focus:border-sky-300/60" />
            </label>
            {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
            <div className="flex gap-3">
              <Button type="submit" className="flex-1 rounded-xl bg-sky-300 text-slate-950 hover:bg-sky-200" disabled={status === "submitting"}>{status === "submitting" ? "신청 중..." : "사용 신청"}</Button>
              <Button className="flex-1 rounded-xl bg-white/10 text-white hover:bg-white/15" onClick={() => void logout()} disabled={status === "submitting"}>로그아웃</Button>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
