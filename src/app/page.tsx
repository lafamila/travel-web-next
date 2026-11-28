"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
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
  if (isLoading) return <div className="grid min-h-dvh place-items-center" role="status" aria-label="불러오는 중"><LoaderCircle size={24} className="animate-spin travel-accent" /></div>;
  if (!user) return null;
  if (user.permission === "visitor") return <AccessRequest />;

  return (
    <div className="travel-home">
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
