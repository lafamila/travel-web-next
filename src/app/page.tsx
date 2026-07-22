"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { AccessRequest } from "./_components/AccessRequest";
import { AppHeader } from "./_components/AppHeader";
import { FriendsPanel } from "./_components/FriendsPanel";
import { TravelPlanner } from "./_components/TravelPlanner";
import type { TravelAccountInterface } from "@/lib/types";

export default function Home() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const router = useRouter();
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [dataVersion, setDataVersion] = useState(0);
  const [placeOwnerFilter, setPlaceOwnerFilter] = useState<TravelAccountInterface | null>(null);

  useEffect(() => { if (!isLoading && !isAuthenticated) router.replace("/login"); }, [isAuthenticated, isLoading, router]);
  if (isLoading) return <div className="grid min-h-screen place-items-center bg-[#050b14] text-sm text-white/50">여행 지도를 준비하는 중...</div>;
  if (!user) return null;
  if (user.permission === "visitor") return <AccessRequest />;

  return (
    <div className="min-h-screen bg-[#050b14]">
      <AppHeader active="map" user={user} onFriendsClick={() => setFriendsOpen(true)} />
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
