"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { MapPinned } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/contexts/AuthContext";

function LoginContent() {
  const { isAuthenticated, isLoading, login } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const callbackError = useMemo(() => params.get("error_description") || params.get("error") || "", [params]);

  useEffect(() => {
    if (!isLoading && isAuthenticated) router.replace("/");
  }, [isAuthenticated, isLoading, router]);

  const handleLogin = async () => {
    setError("");
    setIsSubmitting(true);
    try {
      await login();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "로그인에 실패했습니다.");
      setIsSubmitting(false);
    }
  };

  if (isLoading || isAuthenticated) return <LoadingScreen />;

  return (
    <main className="grid min-h-screen place-items-center bg-[radial-gradient(circle_at_20%_10%,rgba(56,189,248,.18),transparent_30%),radial-gradient(circle_at_80%_80%,rgba(245,158,11,.12),transparent_28%),#050b14] px-5">
      <section className="w-full max-w-md rounded-[2rem] border border-white/10 bg-slate-950/80 p-8 shadow-2xl backdrop-blur-xl">
        <div className="mb-8 flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-300 text-slate-950">
          <MapPinned size={28} aria-hidden="true" />
        </div>
        <p className="text-xs font-semibold uppercase tracking-[.28em] text-sky-200/70">Teddy Travel</p>
        <h1 className="mt-3 text-3xl font-semibold text-white">나만의 지도에서<br />친구와 여행을 잇습니다.</h1>
        <p className="mt-4 text-sm leading-6 text-white/55">계정 로그인 후 내 장소와 코스를 관리하고, 친구가 공개한 장소에 방문 후기를 남길 수 있습니다.</p>
        {(error || callbackError) && <p role="alert" className="mt-5 rounded-xl border border-rose-400/25 bg-rose-400/10 px-4 py-3 text-sm text-rose-100">{error || callbackError}</p>}
        <Button className="mt-8 w-full rounded-xl bg-sky-300 py-3 text-slate-950 hover:bg-sky-200" onClick={() => void handleLogin()} disabled={isSubmitting}>
          {isSubmitting ? "로그인 페이지로 이동 중..." : "계정으로 로그인"}
        </Button>
        <p className="mt-4 text-center text-xs text-white/35">인증 정보는 서버의 HttpOnly 세션으로만 보관됩니다.</p>
      </section>
    </main>
  );
}

function LoadingScreen() {
  return <div className="grid min-h-screen place-items-center bg-[#050b14] text-sm text-white/50">세션 확인 중...</div>;
}

export default function LoginPage() {
  return <Suspense fallback={<LoadingScreen />}><LoginContent /></Suspense>;
}
