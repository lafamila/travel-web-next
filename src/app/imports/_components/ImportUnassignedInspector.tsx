"use client";
/* eslint-disable @next/next/no-img-element -- authenticated thumbnails use API streaming endpoints */

import { useMemo, useState } from "react";
import { ExternalLink, Link2, MapPinPlus, Save } from "lucide-react";
import { getTravelImportAssetThumbnailUrl } from "@/lib/api";
import {
  TRAVEL_IMPORT_DECISIONS,
  TRAVEL_PLACE_CATEGORIES,
  TRAVEL_VISIBILITY_OPTIONS,
} from "@/lib/travelOptions";
import type {
  TravelImportAssetInterface,
  TravelImportClusterCreateRequestInterface,
  TravelImportClusterInterface,
  TravelImportClusterDecision,
  TravelMapLinkResolutionInterface,
  TravelPlaceInterface,
} from "@/lib/types";

interface ImportUnassignedInspectorProps {
  selectedAssets: TravelImportAssetInterface[];
  clusters: TravelImportClusterInterface[];
  places: TravelPlaceInterface[];
  busy: boolean;
  onAssign: (clusterId: string) => Promise<void>;
  onCreate: (draft: Omit<TravelImportClusterCreateRequestInterface, "assetIds">) => Promise<void>;
  onEnrich: (url: string) => Promise<TravelMapLinkResolutionInterface>;
}

export function ImportUnassignedInspector({ selectedAssets, clusters, places, busy, onAssign, onCreate, onEnrich }: ImportUnassignedInspectorProps) {
  const selectedCount = selectedAssets.length;
  const [targetClusterId, setTargetClusterId] = useState("");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [description, setDescription] = useState("");
  const [openingHours, setOpeningHours] = useState("");
  const [specialNotes, setSpecialNotes] = useState("");
  const [tags, setTags] = useState("");
  const [category, setCategory] = useState<TravelImportClusterInterface["category"]>("other");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [mapLink, setMapLink] = useState("");
  const [linkVerified, setLinkVerified] = useState(false);
  const [publishAction, setPublishAction] = useState<TravelImportClusterDecision>("create");
  const [existingPlaceId, setExistingPlaceId] = useState("");
  const [representativeAssetId, setRepresentativeAssetId] = useState<string | null>(null);
  const [enriching, setEnriching] = useState(false);
  const [enrichError, setEnrichError] = useState("");
  const [placeQuery, setPlaceQuery] = useState("");

  const placeMatches = useMemo(() => {
    const query = placeQuery.trim().toLocaleLowerCase();
    if (!query) return places.slice(0, 8);
    return places.filter((place) => `${place.name} ${place.address || ""}`.toLocaleLowerCase().includes(query)).slice(0, 8);
  }, [placeQuery, places]);
  const effectiveRepresentativeAssetId = selectedAssets.some((asset) => asset.id === representativeAssetId && asset.role === "gallery") ? representativeAssetId : null;
  const coordinatesValid = Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude)) && latitude.trim() !== "" && longitude.trim() !== "";
  const createDisabled = busy || !selectedCount || !name.trim() || !coordinatesValid || (Boolean(mapLink.trim()) && !linkVerified) || (publishAction === "merge" && !existingPlaceId);

  const enrich = async () => {
    if (!mapLink.trim()) return;
    setEnriching(true);
    setEnrichError("");
    try {
      const result = await onEnrich(mapLink.trim());
      setMapLink(result.resolvedUrl);
      setLinkVerified(true);
      setName((current) => result.name || current);
      setAddress((current) => result.address || current);
      setOpeningHours((current) => result.openingHours || current);
      setLatitude(String(result.latitude));
      setLongitude(String(result.longitude));
    } catch (reason) {
      setEnrichError(reason instanceof Error ? reason.message : "지도 링크를 처리하지 못했습니다.");
    } finally {
      setEnriching(false);
    }
  };

  const create = () => onCreate({
    name: name.trim(),
    category,
    address: address.trim() || null,
    description: description.trim() || null,
    openingHours: openingHours.trim() || null,
    specialNotes: specialNotes.trim() || null,
    tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean),
    visibility,
    latitude: Number(latitude),
    longitude: Number(longitude),
    mapLink: mapLink.trim() || null,
    publishAction,
    existingPlaceId: publishAction === "merge" ? existingPlaceId : null,
    representativeAssetId: effectiveRepresentativeAssetId,
  });

  return (
    <aside className="import-inspector import-unassigned-inspector">
      <div className="import-panel-heading"><div><span className="import-eyebrow">미배정 사진</span><h2>미배정 사진 배정</h2></div><span className="import-cluster-id">{selectedCount}장 선택</span></div>
      <div className="import-inspector-scroll">
        <section className="import-assignment-section">
          <div className="import-section-title"><Link2 size={14} /> 기존 장소 초안</div>
          <label>배정할 장소
            <select value={targetClusterId} onChange={(event) => setTargetClusterId(event.target.value)}>
              <option value="">장소 초안 선택</option>
              {clusters.map((cluster) => <option key={cluster.id} value={cluster.id}>{cluster.name || cluster.suggestedName || `장소 ${cluster.id.slice(0, 6)}`} · {cluster.assetIds.length}장</option>)}
            </select>
          </label>
          <button type="button" className="import-secondary-button import-assignment-submit" disabled={busy || !selectedCount || !targetClusterId} onClick={() => void onAssign(targetClusterId)}>선택 사진 배정</button>
        </section>

        <section className="import-inspector-section">
          <div className="import-section-title"><MapPinPlus size={14} /> 새 장소 초안</div>
          <div className="import-form-grid">
            <label className="span-2">지도 링크
              <div className="import-inline-input"><input value={mapLink} onChange={(event) => { setMapLink(event.target.value); setLinkVerified(false); }} placeholder="Google · Kakao · Naver 지도 링크" /><button type="button" disabled={busy || enriching || !mapLink.trim()} onClick={() => void enrich()}>{enriching ? "확인 중" : "확인"}</button></div>
            </label>
            {enrichError && <p className="import-error-text span-2">{enrichError}</p>}
            <label className="span-2">장소명<input value={name} onChange={(event) => setName(event.target.value)} /></label>
            <label className="span-2">주소<input value={address} onChange={(event) => setAddress(event.target.value)} /></label>
            <label className="span-2">설명<textarea rows={3} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
            <label className="span-2">운영시간<textarea rows={2} value={openingHours} onChange={(event) => setOpeningHours(event.target.value)} /></label>
            <label className="span-2">특이사항<textarea rows={3} value={specialNotes} onChange={(event) => setSpecialNotes(event.target.value)} /></label>
            <label className="span-2">태그<input value={tags} placeholder="쉼표로 구분" onChange={(event) => setTags(event.target.value)} /></label>
            <label>카테고리<select value={category} onChange={(event) => setCategory(event.target.value as typeof category)}>{TRAVEL_PLACE_CATEGORIES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
            <label>공개 범위<select value={visibility} onChange={(event) => setVisibility(event.target.value as typeof visibility)}>{TRAVEL_VISIBILITY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
            <label>위도<input type="number" step="any" value={latitude} onChange={(event) => setLatitude(event.target.value)} /></label>
            <label>경도<input type="number" step="any" value={longitude} onChange={(event) => setLongitude(event.target.value)} /></label>
          </div>
          <p className="import-geocode-status"><span className={`status-dot status-${coordinatesValid && (!mapLink.trim() || linkVerified) ? "resolved" : "pending"}`} /> 지도 링크 확인 또는 좌표 직접 입력 · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors <ExternalLink size={10} /></a></p>
        </section>

        <section className="import-inspector-section">
          <div className="import-section-title">대표 이미지</div>
          <div className="import-representatives">
            {selectedAssets.filter((asset) => asset.role === "gallery").map((asset) => <button type="button" key={asset.id} className={effectiveRepresentativeAssetId === asset.id ? "is-selected" : ""} onClick={() => setRepresentativeAssetId((current) => current === asset.id ? null : asset.id)} title={asset.filename}><img src={asset.thumbnailUrl || getTravelImportAssetThumbnailUrl(asset.batchId, asset.id)} alt="" /></button>)}
            {!selectedAssets.some((asset) => asset.role === "gallery") && <span>선택한 갤러리 사진 없음</span>}
          </div>
          {!effectiveRepresentativeAssetId && selectedAssets.some((asset) => asset.role === "gallery") && <p className="import-geocode-status">미지정 · 게시 시 첫 번째 갤러리 사진 사용</p>}
        </section>

        <section className="import-inspector-section">
          <div className="import-section-title">게시 방식</div>
          <div className="import-segmented">
            {TRAVEL_IMPORT_DECISIONS.map((option) => <button type="button" key={option.value} className={publishAction === option.value ? "is-active" : ""} onClick={() => setPublishAction(option.value)}>{option.label}</button>)}
          </div>
          {publishAction === "merge" && <div className="import-place-search"><label>기존 장소 검색<input value={placeQuery} onChange={(event) => setPlaceQuery(event.target.value)} /></label><div className="import-place-results">{placeMatches.map((place) => <button type="button" key={place.id} className={existingPlaceId === place.id ? "is-selected" : ""} onClick={() => setExistingPlaceId(place.id)}><strong>{place.name}</strong><span>{place.address || `${place.latitude.toFixed(4)}, ${place.longitude.toFixed(4)}`}</span></button>)}</div></div>}
        </section>
      </div>
      <button type="button" className="import-inspector-save" disabled={createDisabled} onClick={() => void create()}><Save size={15} /> 새 장소 초안 생성 및 배정</button>
    </aside>
  );
}
