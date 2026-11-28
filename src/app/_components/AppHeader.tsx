"use client";

import Link from "next/link";
import { Compass, Images, LogOut, Map, Users } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import type { TravelUserInterface } from "@/lib/types";

interface AppHeaderProps {
  active: "map" | "imports";
  user: TravelUserInterface;
  onFriendsClick?: () => void;
}

export function AppHeader({ active, user, onFriendsClick }: AppHeaderProps) {
  const { logout } = useAuth();
  const displayName = user.displayName || user.name || user.loginId || user.username;

  return (
    <header className="travel-app-header">
      <Link href="/" className="travel-app-brand"><Compass size={20} aria-hidden="true" /><span>Travel</span></Link>
      <nav className="travel-app-nav" aria-label="주요 화면">
        <Link href="/" aria-current={active === "map" ? "page" : undefined} className={active === "map" ? "is-active" : ""}>
          <Map size={15} /> <span>지도</span>
        </Link>
        <Link href="/imports" aria-current={active === "imports" ? "page" : undefined} className={active === "imports" ? "is-active" : ""}>
          <Images size={15} /> <span>사진 가져오기</span>
        </Link>
      </nav>
      <div className="travel-app-actions">
        {onFriendsClick && (
          <button type="button" onClick={onFriendsClick} aria-label="친구 열기" title="친구"><Users size={16} /><span>친구</span></button>
        )}
        {displayName && <span className="travel-app-account">{displayName}</span>}
        <button type="button" onClick={() => void logout()} aria-label="로그아웃" title="로그아웃"><LogOut size={16} /></button>
      </div>
    </header>
  );
}
