"use client";
/* eslint-disable @next/next/no-img-element -- authenticated import media uses API streaming endpoints */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, ImageOff, Images, MapPinPlus, MessageSquareText, MoveRight, Star, X } from "lucide-react";
import { getTravelImportAssetPreviewUrl, getTravelImportAssetThumbnailUrl } from "@/lib/api";
import type { TravelImportAssetInterface, TravelImportAssetRole, TravelImportClusterInterface, TravelImportExclusionReason, TravelImportReviewDraftInterface, TravelImportReviewDraftRequestInterface, TravelImportValidationInterface } from "@/lib/types";

interface ImportContactSheetProps {
  batchId: string;
  assets: TravelImportAssetInterface[];
  clusters: TravelImportClusterInterface[];
  reviewDrafts: TravelImportReviewDraftInterface[];
  editingReviewDraft?: TravelImportReviewDraftInterface | null;
  isCreatingReviewDraft: boolean;
  selectedIds: string[];
  onSelectionChange: (ids: string[]) => void;
  onAssignRole: (role: TravelImportAssetRole, exclusionReason?: TravelImportExclusionReason) => void;
  onReassign: (clusterId: string) => Promise<boolean>;
  onCreateReassignmentCluster: () => Promise<boolean>;
  onSaveReviewDraft: (data: TravelImportReviewDraftRequestInterface) => Promise<void>;
  onCancelReviewDraft: () => void;
  scopeClusterId?: string | null;
  scopeClusterName?: string | null;
  onClearClusterScope: () => void;
  onViewModeChange: (mode: "all" | "cluster" | "unassigned") => void;
  busy: boolean;
  validation?: TravelImportValidationInterface | null;
}

type AssetFilter = "all" | "unassigned" | TravelImportAssetRole | TravelImportExclusionReason;

const filters: Array<{ value: AssetFilter; label: string }> = [
  { value: "all", label: "전체" }, { value: "cover", label: "대표" }, { value: "gallery", label: "갤러리" },
  { value: "review", label: "후기" }, { value: "excluded", label: "제외" }, { value: "raw", label: "RAW" },
  { value: "video", label: "영상" }, { value: "missing_gps", label: "GPS 없음" }, { value: "screenshot", label: "스크린샷" },
  { value: "unassigned", label: "미배정" },
];

const roleLabel: Record<TravelImportAssetRole, string> = { cover: "대표", gallery: "갤러리", review: "후기", excluded: "제외" };
const PAGE_SIZE = 48;

export function ImportContactSheet({ batchId, assets, clusters, reviewDrafts, editingReviewDraft, isCreatingReviewDraft, selectedIds, onSelectionChange, onAssignRole, onReassign, onCreateReassignmentCluster, onSaveReviewDraft, onCancelReviewDraft, scopeClusterId, scopeClusterName, onClearClusterScope, onViewModeChange, busy, validation }: ImportContactSheetProps) {
  const [filter, setFilter] = useState<AssetFilter>("all");
  const [focusedId, setFocusedId] = useState<string | null>(selectedIds[selectedIds.length - 1] || null);
  const [previewAssetId, setPreviewAssetId] = useState<string | null>(null);
  const [reassignOpen, setReassignOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const gridRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const tileRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const reviewAssetIds = useMemo(() => new Set(reviewDrafts.flatMap((draft) => draft.assetIds)), [reviewDrafts]);
  const filtered = useMemo(() => assets.filter((asset) => {
    if (filter === "unassigned") return !asset.clusterId;
    if (scopeClusterId && asset.clusterId !== scopeClusterId) return false;
    if (filter === "all") return true;
    if (["cover", "gallery", "review", "excluded"].includes(filter)) return asset.role === filter;
    if (filter === "screenshot") return asset.isScreenshot || asset.exclusionReason === "screenshot";
    return asset.exclusionReason === filter;
  }), [assets, filter, scopeClusterId]);
  const visibleAssets = filtered.slice(0, visibleCount);
  const previewAsset = filtered.find((asset) => asset.id === previewAssetId) || null;

  const toggle = useCallback((id: string) => {
    onSelectionChange(selectedIds.includes(id) ? selectedIds.filter((selected) => selected !== id) : [...selectedIds, id]);
  }, [onSelectionChange, selectedIds]);

  const focusAsset = useCallback((index: number) => {
    if (!filtered.length) return;
    const boundedIndex = Math.max(0, Math.min(filtered.length - 1, index));
    const asset = filtered[boundedIndex];
    setVisibleCount((current) => Math.max(current, boundedIndex + PAGE_SIZE));
    setFocusedId(asset.id);
    requestAnimationFrame(() => tileRefs.current[asset.id]?.scrollIntoView({ block: "nearest", inline: "nearest" }));
  }, [filtered]);

  const moveFocus = useCallback((direction: "left" | "right" | "up" | "down") => {
    const currentIndex = Math.max(0, filtered.findIndex((asset) => asset.id === focusedId));
    const firstTile = visibleAssets.length ? tileRefs.current[visibleAssets[0].id] : null;
    const columns = firstTile && gridRef.current
      ? Math.max(1, Math.floor((gridRef.current.clientWidth + 4) / (firstTile.offsetWidth + 4)))
      : 1;
    const delta = direction === "left" ? -1 : direction === "right" ? 1 : direction === "up" ? -columns : columns;
    focusAsset(currentIndex + delta);
  }, [filtered, focusAsset, focusedId, visibleAssets]);

  useEffect(() => {
    const root = gridRef.current;
    const sentinel = sentinelRef.current;
    if (!root || !sentinel || visibleCount >= filtered.length) return;
    const observer = new IntersectionObserver(
      (entries) => { if (entries[0]?.isIntersecting) setVisibleCount((current) => Math.min(filtered.length, current + PAGE_SIZE)); },
      { root, rootMargin: "320px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [filtered.length, visibleCount]);

  const previousScopeRef = useRef(scopeClusterId);
  useEffect(() => {
    if (previousScopeRef.current === scopeClusterId) return;
    previousScopeRef.current = scopeClusterId;
    if (scopeClusterId) {
      // Map selection always opens the selected place with an unfiltered contact sheet.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFilter("all");
      setVisibleCount(PAGE_SIZE);
      setFocusedId(null);
      setPreviewAssetId(null);
      onViewModeChange("cluster");
    }
  }, [onViewModeChange, scopeClusterId]);

  const handleGridKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (previewAssetId) return;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", " ", "Enter"].includes(event.key)) event.preventDefault();
    if (event.key === "ArrowLeft") moveFocus("left");
    else if (event.key === "ArrowRight") moveFocus("right");
    else if (event.key === "ArrowUp") moveFocus("up");
    else if (event.key === "ArrowDown") moveFocus("down");
    else if (event.key === " " && focusedId) toggle(focusedId);
    else if (event.key === "Enter" && focusedId) setPreviewAssetId(focusedId);
  };

  const changeFilter = (nextFilter: AssetFilter) => {
    onSelectionChange([]);
    if (nextFilter === "unassigned") {
      onClearClusterScope();
      onViewModeChange("unassigned");
    } else {
      onViewModeChange(scopeClusterId ? "cluster" : "all");
    }
    setFilter(nextFilter);
    setVisibleCount(PAGE_SIZE);
    setFocusedId(null);
    setPreviewAssetId(null);
  };

  return (
    <section className="import-contact-panel" aria-label="사진 컨택트 시트">
      <div className="import-panel-heading contact-heading">
        <div><span className="import-eyebrow">{scopeClusterId ? "Selected place" : filter === "unassigned" ? "Unassigned" : "Contact sheet"}</span><h2>{scopeClusterId ? scopeClusterName || "선택한 장소" : "사진 분류"} <small>{filtered.length}/{assets.length}</small></h2></div>
        <div className="import-filter-row" role="group" aria-label="사진 필터">
          {filters.map((item) => <button type="button" key={item.value} className={filter === item.value ? "is-active" : ""} onClick={() => changeFilter(item.value)}>{item.label}</button>)}
        </div>
      </div>
      <div className="import-role-toolbar">
        <span>{selectedIds.length ? `${selectedIds.length}장 선택` : "사진을 선택하세요"}</span>
        {validation && (validation.errors.length > 0 || validation.warnings.length > 0) && (
          <details className="import-validation-details">
            <summary>{validation.errors.length} 오류 · {validation.warnings.length} 경고</summary>
            <div>{validation.errors.map((item) => <p className="is-error" key={`error-${item}`}>{item}</p>)}{validation.warnings.map((item) => <p key={`warning-${item}`}>{item}</p>)}</div>
          </details>
        )}
        <button type="button" disabled={selectedIds.length !== 1 || busy} onClick={() => onAssignRole("cover")}><Star size={14} />대표</button>
        <button type="button" disabled={!selectedIds.length || busy} onClick={() => onAssignRole("gallery")}><Images size={14} />갤러리</button>
        <button type="button" disabled={!selectedIds.length || busy} onClick={() => onAssignRole("review")}><MessageSquareText size={14} />후기</button>
        <button type="button" disabled={!selectedIds.length || busy} onClick={() => onAssignRole("excluded", "other")}><X size={14} />제외</button>
        {scopeClusterId && <button type="button" disabled={!selectedIds.length || busy} onClick={() => setReassignOpen(true)}><MoveRight size={14} />재배정</button>}
      </div>
      <div className="import-contact-body">
        <div ref={gridRef} className="import-photo-grid" role="listbox" aria-label="사진 목록" tabIndex={0} onKeyDown={handleGridKeyDown}>
          {visibleAssets.map((asset) => {
            const selected = selectedIds.includes(asset.id);
            const focusedAsset = focusedId === asset.id;
            const thumbnail = asset.thumbnailUrl || getTravelImportAssetThumbnailUrl(batchId, asset.id);
            return (
              <div
                ref={(node) => { tileRefs.current[asset.id] = node; }}
                role="option"
                aria-selected={selected}
                data-asset-id={asset.id}
                key={asset.id}
                className={`import-photo-tile role-${asset.role}${selected ? " is-selected" : ""}${focusedAsset ? " is-focused" : ""}`}
                onClick={(event) => {
                  setFocusedId(asset.id);
                  gridRef.current?.focus({ preventScroll: true });
                  if (event.ctrlKey || event.metaKey) setPreviewAssetId(asset.id);
                  else toggle(asset.id);
                }}
                onContextMenu={(event) => {
                  if (!event.ctrlKey) return;
                  event.preventDefault();
                  setFocusedId(asset.id);
                  setPreviewAssetId(asset.id);
                }}
              >
                {asset.thumbnailAvailable ? <img src={thumbnail} alt="" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.style.visibility = "hidden"; }} /> : null}
                <span className="import-photo-fallback"><ImageOff size={18} /></span>
                <button type="button" className="import-photo-check" aria-label={selected ? `${asset.filename} 선택 해제` : `${asset.filename} 선택`} onMouseDown={(event) => event.preventDefault()} onClick={(event) => { event.stopPropagation(); setFocusedId(asset.id); gridRef.current?.focus({ preventScroll: true }); toggle(asset.id); }}>{selected ? <Check size={12} /> : null}</button>
                <span className="import-photo-role">{roleLabel[asset.role]}{asset.role === "review" && reviewAssetIds.has(asset.id) ? <b> V</b> : null}</span>
                {focusedAsset && <span className="import-photo-focus">FOCUS</span>}
                <span className="import-photo-name">{asset.filename}</span>
                {asset.warnings?.length ? <span className="import-photo-warning">!</span> : null}
              </div>
            );
          })}
          {visibleCount < filtered.length && <div ref={sentinelRef} className="import-photo-sentinel" aria-hidden="true" />}
          {!filtered.length && <div className="import-inline-empty">이 필터에 해당하는 사진이 없습니다.</div>}
        </div>
        {(isCreatingReviewDraft || editingReviewDraft) && (
          <ReviewDraftEditor
            key={editingReviewDraft?.id || "new-review"}
            draft={editingReviewDraft || null}
            selectedAssets={assets.filter((asset) => selectedIds.includes(asset.id))}
            onSave={onSaveReviewDraft}
            onCancel={onCancelReviewDraft}
            busy={busy}
          />
        )}
      </div>
      {previewAsset && (
        <PhotoPreviewDialog
          asset={previewAsset}
          checked={selectedIds.includes(previewAsset.id)}
          onClose={() => setPreviewAssetId(null)}
          onToggle={() => toggle(previewAsset.id)}
          onNavigate={(offset) => {
            const index = filtered.findIndex((asset) => asset.id === previewAsset.id);
            const next = filtered[index + offset];
            if (next) {
              setVisibleCount((current) => Math.max(current, index + offset + PAGE_SIZE));
              setPreviewAssetId(next.id);
              setFocusedId(next.id);
            }
          }}
          hasPrevious={filtered[0]?.id !== previewAsset.id}
          hasNext={filtered[filtered.length - 1]?.id !== previewAsset.id}
        />
      )}
      {reassignOpen && scopeClusterId && (
        <ReassignmentDialog
          clusters={clusters}
          currentClusterId={scopeClusterId}
          selectedCount={selectedIds.length}
          busy={busy}
          onClose={() => setReassignOpen(false)}
          onReassign={async (clusterId) => {
            if (await onReassign(clusterId)) setReassignOpen(false);
          }}
          onCreate={async () => {
            if (await onCreateReassignmentCluster()) setReassignOpen(false);
          }}
        />
      )}
    </section>
  );
}

function ReassignmentDialog({ clusters, currentClusterId, selectedCount, busy, onClose, onReassign, onCreate }: {
  clusters: TravelImportClusterInterface[];
  currentClusterId: string;
  selectedCount: number;
  busy: boolean;
  onClose: () => void;
  onReassign: (clusterId: string) => Promise<void>;
  onCreate: () => Promise<void>;
}) {
  const targets = clusters
    .map((cluster, index) => ({ cluster, number: index + 1 }))
    .filter(({ cluster }) => cluster.id !== currentClusterId);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [busy, onClose]);

  return (
    <div className="import-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className="import-dialog import-reassign-dialog" role="dialog" aria-modal="true" aria-labelledby="reassign-title">
        <div className="import-dialog-heading">
          <div><span className="import-eyebrow">사진 {selectedCount}장</span><h2 id="reassign-title">다른 장소로 재배정</h2></div>
          <button type="button" disabled={busy} onClick={onClose} aria-label="재배정 닫기"><X size={16} /></button>
        </div>
        <div className="import-reassign-list">
          {targets.map(({ cluster, number }) => (
            <button type="button" key={cluster.id} disabled={busy} onClick={() => void onReassign(cluster.id)}>
              <span>#{String(number).padStart(2, "0")}</span>
              <strong>{cluster.name || cluster.suggestedName || "이름 없는 장소"}</strong>
              <small>{cluster.assetIds.length}장</small>
              <MoveRight size={14} />
            </button>
          ))}
          {!targets.length && <p>재배정할 다른 장소 초안이 없습니다.</p>}
        </div>
        <div className="import-reassign-create">
          <p>선택 사진의 중심 좌표에 빈 장소 초안을 추가합니다.</p>
          <button type="button" disabled={busy || !selectedCount} onClick={() => void onCreate()}><MapPinPlus size={14} />새 클러스터 생성</button>
        </div>
      </div>
    </div>
  );
}

function PhotoPreviewDialog({ asset, checked, onClose, onToggle, onNavigate, hasPrevious, hasNext }: { asset: TravelImportAssetInterface; checked: boolean; onClose: () => void; onToggle: () => void; onNavigate: (offset: number) => void; hasPrevious: boolean; hasNext: boolean }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const browserImage = /\.(avif|bmp|gif|jpe?g|png|webp)$/i.test(asset.filename);
  const previewSource = asset.previewUrl || (browserImage
    ? getTravelImportAssetPreviewUrl(asset.batchId, asset.id)
    : asset.thumbnailUrl || getTravelImportAssetThumbnailUrl(asset.batchId, asset.id));

  useEffect(() => { dialogRef.current?.focus(); }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (["ArrowLeft", "ArrowRight", " ", "Escape"].includes(event.key)) event.preventDefault();
      if (event.key === "ArrowLeft" && hasPrevious) onNavigate(-1);
      else if (event.key === "ArrowRight" && hasNext) onNavigate(1);
      else if (event.key === " ") onToggle();
      else if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [hasNext, hasPrevious, onClose, onNavigate, onToggle]);

  return (
    <div className="import-photo-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialogRef} className="import-photo-modal" role="dialog" aria-modal="true" aria-label={`${asset.filename} 미리보기`} tabIndex={-1}>
        <button type="button" className={`import-photo-modal-check${checked ? " is-checked" : ""}`} onMouseDown={(event) => event.preventDefault()} onClick={onToggle}><span>{checked ? <Check size={14} /> : null}</span>{checked ? "선택됨" : "선택 안 됨"}</button>
        <button type="button" className="import-photo-modal-close" onMouseDown={(event) => event.preventDefault()} onClick={onClose} aria-label="미리보기 닫기"><X size={18} /></button>
        <button type="button" className="import-photo-modal-nav is-previous" disabled={!hasPrevious} onMouseDown={(event) => event.preventDefault()} onClick={() => onNavigate(-1)} aria-label="이전 사진"><ChevronLeft size={25} /></button>
        <img src={previewSource} alt={asset.filename} />
        <button type="button" className="import-photo-modal-nav is-next" disabled={!hasNext} onMouseDown={(event) => event.preventDefault()} onClick={() => onNavigate(1)} aria-label="다음 사진"><ChevronRight size={25} /></button>
        <div className="import-photo-modal-caption"><strong>{asset.filename}</strong><span>{asset.capturedAt ? new Date(asset.capturedAt).toLocaleString("ko-KR") : "촬영일 없음"}</span></div>
      </div>
    </div>
  );
}

function dateTimeLocalValue(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 16);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function oldestCapturedAt(assets: TravelImportAssetInterface[]) {
  const oldest = assets
    .map((asset) => asset.capturedAt)
    .filter((value): value is string => Boolean(value))
    .map((value) => new Date(value))
    .filter((value) => !Number.isNaN(value.getTime()))
    .sort((left, right) => left.getTime() - right.getTime())[0];
  return oldest ? dateTimeLocalValue(oldest.toISOString()) : "";
}

function ReviewDraftEditor({ draft, selectedAssets, onSave, onCancel, busy }: { draft: TravelImportReviewDraftInterface | null; selectedAssets: TravelImportAssetInterface[]; onSave: (data: TravelImportReviewDraftRequestInterface) => Promise<void>; onCancel: () => void; busy: boolean }) {
  const initialCapturedAt = oldestCapturedAt(selectedAssets);
  const [rating, setRating] = useState<number | null>(draft?.rating || null);
  const [headline, setHeadline] = useState(draft?.headline || "");
  const [body, setBody] = useState(draft?.body || "");
  const [visitedAt, setVisitedAt] = useState(initialCapturedAt || dateTimeLocalValue(draft?.visitedAt));
  const previousCapturedAt = useRef(initialCapturedAt);
  const selectedCapturedAt = oldestCapturedAt(selectedAssets);
  const incomplete = !rating || !body.trim();

  useEffect(() => {
    if (previousCapturedAt.current === selectedCapturedAt) return;
    previousCapturedAt.current = selectedCapturedAt;
    if (selectedCapturedAt) {
      // The API repeats this calculation authoritatively; keep the draft preview in sync immediately.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setVisitedAt(selectedCapturedAt);
    }
  }, [selectedCapturedAt]);

  const save = () => {
    const parsedVisitedAt = visitedAt ? new Date(visitedAt) : null;
    void onSave({
      rating,
      headline: headline.trim() || null,
      body: body.trim() || null,
      visitedAt: parsedVisitedAt && !Number.isNaN(parsedVisitedAt.getTime()) ? parsedVisitedAt.toISOString() : null,
      assetIds: selectedAssets.map((asset) => asset.id),
    });
  };

  return (
    <aside className="import-review-editor">
      <div><span className="import-eyebrow">{draft ? "Edit review" : "New review"}</span><h3>{draft ? "후기 초안 수정" : "후기 초안 추가"}</h3></div>
      {incomplete && <p className="import-warning-box">저장은 가능하지만 평점 또는 본문이 없으면 검증 경고가 표시됩니다.</p>}
      <div className="import-review-rating" role="group" aria-label="평점">
        {[1, 2, 3, 4, 5].map((value) => <button type="button" key={value} className={rating && value <= rating ? "is-active" : ""} onClick={() => setRating(value)} aria-label={`${value}점`} aria-pressed={rating === value}><Star size={16} fill={rating && value <= rating ? "currentColor" : "none"} /></button>)}
      </div>
      <label>방문일<input type="datetime-local" value={visitedAt} onChange={(event) => setVisitedAt(event.target.value)} /></label>
      <label>한줄평<input value={headline} onChange={(event) => setHeadline(event.target.value)} placeholder="선택 사항" /></label>
      <label>본문<textarea rows={5} value={body} onChange={(event) => setBody(event.target.value)} placeholder="선택 사항" /></label>
      <p className="import-review-photo-count">선택 사진 <strong>{selectedAssets.length}</strong>장</p>
      <div className="import-review-editor-actions">
        <button type="button" className="import-secondary-button" disabled={busy} onClick={onCancel}>취소</button>
        <button type="button" className="import-primary-button" disabled={busy} onClick={save}>저장</button>
      </div>
    </aside>
  );
}
