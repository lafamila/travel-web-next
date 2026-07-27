"use client";

import { useMemo, useState } from "react";
import { ExternalLink, LocateFixed, MapPin, Pencil, Plus, Save, Search, Trash2 } from "lucide-react";
import { getTravelImportAssetThumbnailUrl } from "@/lib/api";
import {
  TRAVEL_IMPORT_DECISIONS,
  TRAVEL_PLACE_CATEGORIES,
  TRAVEL_VISIBILITY_OPTIONS,
} from "@/lib/travelOptions";
import type { TravelImportAssetInterface, TravelImportClusterInterface, TravelImportClusterPatchInterface, TravelImportReviewDraftInterface, TravelMapLinkResolutionInterface, TravelPlaceInterface } from "@/lib/types";

interface ImportPlaceInspectorProps {
  cluster: TravelImportClusterInterface | null;
  assets: TravelImportAssetInterface[];
  reviewDrafts: TravelImportReviewDraftInterface[];
  places: TravelPlaceInterface[];
  busy: boolean;
  editingReviewId?: string | null;
  onSave: (patch: TravelImportClusterPatchInterface) => Promise<void>;
  onEnrich: (url: string) => Promise<TravelMapLinkResolutionInterface>;
  onAddReview: () => void;
  onEditReview: (draft: TravelImportReviewDraftInterface) => void;
  onDeleteReview: (draft: TravelImportReviewDraftInterface) => void;
}

export function ImportPlaceInspector(props: ImportPlaceInspectorProps) {
  if (!props.cluster) return <aside className="import-inspector import-panel-empty"><MapPin size={24} /><p>지도 또는 사진에서 장소 후보를 선택하세요.</p></aside>;
  return <SelectedPlaceInspector key={props.cluster.id} {...props} cluster={props.cluster} />;
}

function reviewSummary(draft: TravelImportReviewDraftInterface) {
  return draft.headline?.trim() || draft.body?.trim() || "내용 없는 후기 초안";
}

function reviewDate(value?: string | null) {
  if (!value) return "방문일 미정";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function readableWarning(warning: string, assets: TravelImportAssetInterface[], reviews: TravelImportReviewDraftInterface[]) {
  let readable = warning;
  for (const asset of assets) readable = readable.split(asset.id).join(asset.filename);
  for (const review of reviews) readable = readable.split(review.id).join(reviewSummary(review));
  return readable;
}

function SelectedPlaceInspector({ cluster, assets, reviewDrafts, places, busy, editingReviewId, onSave, onEnrich, onAddReview, onEditReview, onDeleteReview }: Omit<ImportPlaceInspectorProps, "cluster"> & { cluster: TravelImportClusterInterface }) {
  const [draft, setDraft] = useState<TravelImportClusterPatchInterface>({
    name: cluster.name || "", address: cluster.address || "", category: cluster.category, visibility: cluster.visibility,
    description: cluster.draft.description || "",
    openingHours: cluster.draft.openingHours || "",
    specialNotes: cluster.draft.specialNotes || "",
    tags: cluster.draft.tags || [],
    latitude: cluster.latitude, longitude: cluster.longitude, representativeAssetId: cluster.representativeAssetId || null,
    decision: cluster.decision, existingPlaceId: cluster.existingPlaceId || null, mapLink: cluster.mapLink || "",
  });
  const [placeQuery, setPlaceQuery] = useState("");
  const [tagText, setTagText] = useState((cluster.draft.tags || []).join(", "));
  const [enrichError, setEnrichError] = useState("");
  const [enriching, setEnriching] = useState(false);
  const clusterAssets = assets.filter((asset) => cluster.assetIds.includes(asset.id));
  const clusterReviewDrafts = reviewDrafts.filter((review) => review.clusterId === cluster.id);
  const placeMatches = useMemo(() => {
    const query = placeQuery.trim().toLocaleLowerCase();
    if (!query) return places.slice(0, 8);
    return places.filter((place) => `${place.name} ${place.address || ""}`.toLocaleLowerCase().includes(query)).slice(0, 8);
  }, [placeQuery, places]);

  const enrich = async () => {
    const url = String(draft.mapLink || "").trim();
    if (!url) return;
    setEnriching(true);
    setEnrichError("");
    try {
      const result = await onEnrich(url);
      setDraft((current) => ({
        ...current,
        mapLink: result.resolvedUrl,
        name: result.name || current.name,
        address: result.address || current.address,
        openingHours: result.openingHours || current.openingHours,
        latitude: result.latitude,
        longitude: result.longitude,
      }));
    } catch (reason) {
      setEnrichError(reason instanceof Error ? reason.message : "지도 링크를 처리하지 못했습니다.");
    } finally {
      setEnriching(false);
    }
  };

  return (
    <aside className="import-inspector">
      <div className="import-panel-heading"><div><span className="import-eyebrow">장소 정보</span><h2>{cluster.name || "이름 없는 장소"}</h2></div><span className="import-cluster-id">#{cluster.id.slice(0, 6)}</span></div>
      <div className="import-inspector-scroll">
        <div className="import-form-grid">
          <label className="span-2">장소명<input value={String(draft.name || "")} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
          <label className="span-2">주소<input value={String(draft.address || "")} onChange={(event) => setDraft({ ...draft, address: event.target.value })} /></label>
          <label className="span-2">설명<textarea rows={3} value={String(draft.description || "")} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></label>
          <label className="span-2">운영시간<textarea rows={2} value={String(draft.openingHours || "")} onChange={(event) => setDraft({ ...draft, openingHours: event.target.value })} /></label>
          <label className="span-2">특이사항<textarea rows={3} value={String(draft.specialNotes || "")} onChange={(event) => setDraft({ ...draft, specialNotes: event.target.value })} /></label>
          <label className="span-2">태그<input value={tagText} placeholder="쉼표로 구분" onChange={(event) => setTagText(event.target.value)} /></label>
          <label>카테고리<select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value as TravelImportClusterInterface["category"] })}>{TRAVEL_PLACE_CATEGORIES.map((category) => <option value={category.value} key={category.value}>{category.label}</option>)}</select></label>
          <label>공개 범위<select value={draft.visibility} onChange={(event) => setDraft({ ...draft, visibility: event.target.value as "public" | "private" })}>{TRAVEL_VISIBILITY_OPTIONS.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>
          <label>위도<input type="number" step="any" value={draft.latitude} onChange={(event) => setDraft({ ...draft, latitude: Number(event.target.value) })} /></label>
          <label>경도<input type="number" step="any" value={draft.longitude} onChange={(event) => setDraft({ ...draft, longitude: Number(event.target.value) })} /></label>
        </div>

        <section className="import-inspector-section">
          <div className="import-section-title"><LocateFixed size={14} /> 지도 링크 보강</div>
          <div className="import-inline-input"><input value={String(draft.mapLink || "")} onChange={(event) => setDraft({ ...draft, mapLink: event.target.value })} placeholder="Google · Kakao · Naver 지도 링크" /><button type="button" onClick={() => void enrich()} disabled={enriching || busy || !draft.mapLink}>{enriching ? "확인 중" : "보강"}</button></div>
          {enrichError && <p className="import-error-text">{enrichError}</p>}
          <p className="import-geocode-status"><span className={`status-dot status-${cluster.geocodingStatus || "idle"}`} /> Nominatim {cluster.geocodingStatus || "idle"} · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors <ExternalLink size={10} /></a></p>
        </section>

        <section className="import-inspector-section">
          <div className="import-section-title">대표 이미지</div>
          <div className="import-representatives">
            {clusterAssets.filter((asset) => asset.role === "gallery" || asset.role === "cover").map((asset) => <button type="button" key={asset.id} className={draft.representativeAssetId === asset.id ? "is-selected" : ""} onClick={() => setDraft({ ...draft, representativeAssetId: draft.representativeAssetId === asset.id ? null : asset.id })} title={asset.filename}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={asset.thumbnailUrl || getTravelImportAssetThumbnailUrl(asset.batchId, asset.id)} alt="" />
            </button>)}
            {!clusterAssets.length && <span>배정된 사진 없음</span>}
          </div>
          {!draft.representativeAssetId && clusterAssets.some((asset) => asset.role === "gallery") && <p className="import-geocode-status">미지정 · 게시 시 첫 번째 갤러리 사진 사용</p>}
        </section>

        <section className="import-inspector-section">
          <div className="import-section-title">게시 방식</div>
          <div className="import-segmented">
            {TRAVEL_IMPORT_DECISIONS.map((decision) => <button type="button" key={decision.value} className={draft.decision === decision.value ? "is-active" : ""} onClick={() => setDraft({ ...draft, decision: decision.value })}>{decision.label}</button>)}
          </div>
          {draft.decision === "merge" && (
            <div className="import-place-search">
              <div className="import-search-field"><Search size={14} /><input value={placeQuery} onChange={(event) => setPlaceQuery(event.target.value)} placeholder="기존 장소 검색" /></div>
              <div className="import-place-results">
                {placeMatches.map((place) => <button type="button" key={place.id} className={draft.existingPlaceId === place.id ? "is-selected" : ""} onClick={() => setDraft({ ...draft, existingPlaceId: place.id })}><strong>{place.name}</strong><span>{place.address || `${place.latitude.toFixed(4)}, ${place.longitude.toFixed(4)}`}</span></button>)}
                {!placeMatches.length && <span>일치하는 기존 장소가 없습니다.</span>}
              </div>
            </div>
          )}
        </section>

        <section className="import-inspector-section import-review-drafts">
          <div className="import-review-drafts-heading">
            <div className="import-section-title">후기 초안 <span>{clusterReviewDrafts.length}</span></div>
            <button type="button" onClick={onAddReview} disabled={busy}><Plus size={13} /> 추가</button>
          </div>
          <div className="import-review-draft-list">
            {clusterReviewDrafts.map((review) => (
              <article key={review.id} className={editingReviewId === review.id ? "is-editing" : ""}>
                <div className="import-review-draft-summary">
                  <span className="import-review-draft-rating">{review.rating ? `${"★".repeat(review.rating)}${"☆".repeat(5 - review.rating)}` : "평점 미정"}</span>
                  <strong title={reviewSummary(review)}>{reviewSummary(review)}</strong>
                  <small>{reviewDate(review.visitedAt)} · 사진 {review.assetIds.length}장</small>
                </div>
                <div className="import-review-draft-actions">
                  <button type="button" onClick={() => onEditReview(review)} disabled={busy} aria-label={`${reviewSummary(review)} 수정`}><Pencil size={12} /></button>
                  <button type="button" onClick={() => onDeleteReview(review)} disabled={busy} aria-label={`${reviewSummary(review)} 삭제`}><Trash2 size={12} /></button>
                </div>
              </article>
            ))}
            {!clusterReviewDrafts.length && <p className="import-review-draft-empty">이 장소에 저장된 후기 초안이 없습니다.</p>}
          </div>
        </section>

        {(cluster.warnings?.length || 0) > 0 && <div className="import-warning-box">{cluster.warnings?.map((warning) => <p key={warning}>{readableWarning(warning, assets, reviewDrafts)}</p>)}</div>}
      </div>
      <button type="button" className="import-inspector-save" onClick={() => void onSave({ ...draft, tags: tagText.split(",").map((tag) => tag.trim()).filter(Boolean) })} disabled={busy}><Save size={15} /> 장소 초안 저장</button>
    </aside>
  );
}
