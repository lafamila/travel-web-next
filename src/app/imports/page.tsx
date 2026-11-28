"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AppHeader } from "@/app/_components/AppHeader";
import { AccessRequest } from "@/app/_components/AccessRequest";
import { useAuth } from "@/contexts/AuthContext";
import { ImportAccessRequest } from "./_components/ImportAccessRequest";
import { ImportWorkspace } from "./_components/ImportWorkspace";
import "./imports-refresh.css";

export default function ImportsPage() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => { if (!isLoading && !isAuthenticated) router.replace("/login"); }, [isAuthenticated, isLoading, router]);
  if (isLoading) return <div className="import-page-state">가져오기 워크스페이스를 준비하는 중...</div>;
  if (!user) return null;
  if (user.permission === "visitor") return <AccessRequest />;

  return (
    <div className="import-page-shell">
      <AppHeader active="imports" user={user} />
      {user.permission === "admin" || user.permission === "superadmin" ? <ImportWorkspace /> : <ImportAccessRequest />}
    </div>
  );
}
