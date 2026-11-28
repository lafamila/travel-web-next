"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, LoaderCircle, MapPinned } from "lucide-react";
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
    <main className="grid min-h-screen place-items-center bg-[#111a22] px-4 py-8 text-slate-100">
      <section className="w-full max-w-sm rounded-lg border border-[#2a3944] bg-[#17232d] p-6 shadow-[0_24px_70px_rgba(0,0,0,.35)] sm:p-7">
        <div className="mb-5 flex h-10 w-10 items-center justify-center rounded-md border border-[#62d6bd]/30 bg-[#62d6bd]/10 text-[#62d6bd]">
          <MapPinned size={20} aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-semibold text-white">Travel</h1>
        {(error || callbackError) && <p role="alert" className="mt-4 rounded-md border border-rose-400/25 bg-rose-400/10 px-3 py-2.5 text-sm text-rose-100">{error || callbackError}</p>}
        <Button className="mt-5 w-full" onClick={() => void handleLogin()} disabled={isSubmitting}>
          로그인
          {isSubmitting ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowRight size={16} aria-hidden="true" />}
        </Button>
      </section>
    </main>
  );
}

function LoadingScreen() {
  return <div className="grid min-h-dvh place-items-center travel-accent" role="status" aria-label="불러오는 중"><LoaderCircle size={24} className="animate-spin" /></div>;
}

export default function LoginPage() {
  return <Suspense fallback={<LoadingScreen />}><LoginContent /></Suspense>;
}
