"use client";

import { useState, type FormEvent } from "react";
import { CheckCircle2, LogOut, Send, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { requestTravelAccess } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";

export function AccessRequest() {
  const { logout } = useAuth();
  const [message, setMessage] = useState("여행 장소를 관리하기 위해 사용 권한을 요청합니다.");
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
    <main className="grid min-h-screen place-items-center bg-[#111a22] px-4 py-8 text-slate-100">
      <section className="w-full max-w-md rounded-lg border border-[#2a3944] bg-[#17232d] p-6 shadow-[0_24px_70px_rgba(0,0,0,.35)] sm:p-7">
        <div className="grid h-10 w-10 place-items-center rounded-md border border-[#62d6bd]/30 bg-[#62d6bd]/10 text-[#62d6bd]"><ShieldCheck size={20} aria-hidden="true" /></div>
        <h1 className="mt-4 text-xl font-semibold text-white">사용 권한 신청</h1>
        {status === "submitted" ? (
          <div className="mt-5 space-y-4">
            <p className="flex items-start gap-2 rounded-md border border-[#62d6bd]/25 bg-[#62d6bd]/10 px-3 py-2.5 text-sm text-[#b8f3e6]"><CheckCircle2 size={16} className="mt-0.5 shrink-0" />신청이 접수되었습니다. 승인 후 다시 로그인해 주세요.</p>
            <Button className="flex w-full items-center justify-center gap-2 rounded-md border border-[#344550] bg-[#111a22] text-sm text-slate-200 hover:bg-[#1d2b35]" onClick={() => void logout()}><LogOut size={15} />로그아웃</Button>
          </div>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-4">
            <label className="block text-xs font-medium text-slate-400">신청 메시지
              <textarea value={message} onChange={(event) => setMessage(event.target.value)} rows={4} required className="mt-2 w-full resize-none rounded-md border border-[#344550] bg-[#111a22] px-3 py-2.5 text-sm text-white outline-none transition focus:border-[#62d6bd]/70" />
            </label>
            {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
            <div className="grid grid-cols-2 gap-2">
              <Button type="submit" className="flex items-center justify-center gap-2 rounded-md bg-[#62d6bd] text-sm text-[#111a22] hover:bg-[#7be0ca]" disabled={status === "submitting"}>{status === "submitting" ? "신청 중..." : <><Send size={15} />사용 신청</>}</Button>
              <Button className="flex items-center justify-center gap-2 rounded-md border border-[#344550] bg-[#111a22] text-sm text-slate-200 hover:bg-[#1d2b35]" onClick={() => void logout()} disabled={status === "submitting"}><LogOut size={15} />로그아웃</Button>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
