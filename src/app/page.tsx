"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, Users } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { AccessRequest } from "./_components/AccessRequest";
import { FriendsPanel } from "./_components/FriendsPanel";
import { TravelPlanner } from "./_components/TravelPlanner";
import type { TravelAccountInterface } from "@/lib/types";

export default function Home() {
  const { user, isAuthenticated, isLoading, logout } = useAuth();
  const router = useRouter();
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [dataVersion, setDataVersion] = useState(0);
  const [placeOwnerFilter, setPlaceOwnerFilter] = useState<TravelAccountInterface | null>(null);

  useEffect(() => { if (!isLoading && !isAuthenticated) router.replace("/login"); }, [isAuthenticated, isLoading, router]);
  if (isLoading) return <div className="grid min-h-screen place-items-center bg-[#050b14] text-sm text-white/50">여행 지도를 준비하는 중...</div>;
  if (!user) return null;
  if (user.permission === "visitor") return <AccessRequest />;

  const displayName = user.displayName || user.name || user.loginId || user.username || "traveler";
  return (
    <div className="min-h-screen bg-[#050b14]">
      <header className="flex h-14 items-center justify-between border-b border-white/10 bg-[#050b14] px-4 text-white">
        <div><span className="font-semibold">Teddy Travel</span><span className="ml-3 text-xs text-white/40">{displayName} · {user.permission}</span></div>
        <div className="flex items-center gap-2"><button onClick={() => setFriendsOpen(true)} className="inline-flex items-center gap-2 rounded-full border border-white/10 px-3 py-1.5 text-sm text-white/70 hover:border-white/25 hover:text-white"><Users size={16} /> 친구</button><button onClick={() => void logout()} className="inline-flex items-center gap-2 rounded-full border border-white/10 px-3 py-1.5 text-sm text-white/70 hover:border-white/25 hover:text-white"><LogOut size={16} /> 로그아웃</button></div>
      </header>
      <TravelPlanner
        key={`${dataVersion}:${placeOwnerFilter?.accountId ?? "all"}`}
        ownerFilter={placeOwnerFilter}
        onClearOwnerFilter={() => setPlaceOwnerFilter(null)}
      />
      <FriendsPanel
        open={friendsOpen}
        onClose={() => setFriendsOpen(false)}
        onChanged={() => setDataVersion((value) => value + 1)}
        onViewPlaces={(account) => {
          setPlaceOwnerFilter(account);
          setFriendsOpen(false);
        }}
      />
    </div>
  );
}
