"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Archive, CheckCircle2, ChevronLeft, CircleAlert, Download, FileJson, FolderOpen, LoaderCircle, Merge, Play, Plus, RefreshCw, Save, Scissors, Trash2, Upload, X } from "lucide-react";
import {
  ApiError, addTravelImportFiles, createTravelImport, deleteTravelImport, getTravelImport, getTravelImportManifest,
  assignTravelImportAssets, createTravelImportCluster, createTravelImportReassignmentCluster, createTravelImportReviewDraft, deleteTravelImportReviewDraft, getTravelImports, getTravelPlaces, mergeTravelImportClusters, patchTravelImportAsset, patchTravelImportCluster,
  processTravelImport, publishTravelImport, resolveTravelMapLink, splitTravelImportCluster, validateTravelImport,
  updateTravelImportReviewDraft,
} from "@/lib/api";
import {
  findMatchingTravelImportUpload, loadTravelImportUploadRecords, mergeTravelImportUploadFiles,
  prepareTravelImportFiles, removeTravelImportUploadRecord, saveTravelImportUploadRecord,
  type PreparedTravelImportFile, type TravelImportUploadBatchRecord,
} from "@/lib/import-upload";
import type {
  TravelImportAssetPatchInterface, TravelImportAssetRole, TravelImportBatchInterface, TravelImportBatchSummaryInterface,
  TravelImportClusterCreateRequestInterface, TravelImportClusterPatchInterface, TravelImportExclusionReason, TravelImportManifestInterface, TravelImportValidationInterface,
  TravelImportReviewDraftInterface, TravelImportReviewDraftRequestInterface, TravelPlaceInterface,
} from "@/lib/types";
import { ImportClusterMap } from "./ImportClusterMap";
import { ImportContactSheet } from "./ImportContactSheet";
import { ImportPlaceInspector } from "./ImportPlaceInspector";
import { ImportUnassignedInspector } from "./ImportUnassignedInspector";
import { useAuth } from "@/contexts/AuthContext";

const isDevelopment = process.env.NODE_ENV !== "production";
const terminalStatuses = new Set(["ready", "published", "failed", "draft"]);

function dateTitle(oldestCapturedAt?: string | null) {
  if (!oldestCapturedAt) return "촬영일 확인 중";
  const date = new Date(oldestCapturedAt);
  if (Number.isNaN(date.getTime())) return "촬영일 확인 중";
  return new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function progressOf(batch: TravelImportBatchSummaryInterface | TravelImportBatchInterface) {
  if (typeof batch.progressPercent === "number") return Math.max(0, Math.min(100, batch.progressPercent));
  return batch.counts?.total ? Math.round((batch.counts.processed || 0) / batch.counts.total * 100) : 0;
}

function reviewDraftSummary(draft: TravelImportReviewDraftInterface) {
  const text = draft.headline?.trim() || draft.body?.trim();
  return text ? text.slice(0, 36) : `후기 초안 #${draft.id.slice(0, 6)}`;
}

function humanizeValidationMessage(message: string, batch: TravelImportBatchInterface) {
  let readable = message;
  for (const asset of batch.assets) readable = readable.split(asset.id).join(asset.filename);
  for (const draft of batch.reviewDrafts) readable = readable.split(draft.id).join(reviewDraftSummary(draft));
  return readable;
}

export function ImportWorkspace() {
  const { user } = useAuth();
  const uploadStorageScope = user?.accountId || user?.id || "unknown";
  const [summaries, setSummaries] = useState<TravelImportBatchSummaryInterface[]>([]);
  const [batch, setBatch] = useState<TravelImportBatchInterface | null>(null);
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [selectedClusterIds, setSelectedClusterIds] = useState<string[]>([]);
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [reviewEditor, setReviewEditor] = useState<{ clusterId: string; reviewId: string | null } | null>(null);
  const [assetViewMode, setAssetViewMode] = useState<"all" | "cluster" | "unassigned">("all");
  const [places, setPlaces] = useState<TravelPlaceInterface[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sourceOpen, setSourceOpen] = useState(false);
  const [manifest, setManifest] = useState<TravelImportManifestInterface | null>(null);
  const selectionRef = useRef<string | null>(null);

  const loadBatch = useCallback(async (id: string, quiet = false) => {
    if (!quiet) setDetailLoading(true);
    try {
      const detail = await getTravelImport(id);
      setBatch(detail);
      setSelectedBatchId(id);
      selectionRef.current = id;
      setSelectedClusterIds((current) => current.filter((clusterId) => detail.clusters.some((cluster) => cluster.id === clusterId)).slice(0, 2));
      setSelectedAssetIds((current) => current.filter((assetId) => detail.assets.some((asset) => asset.id === assetId)));
      return detail;
    } catch (reason) {
      if (!quiet) setError(reason instanceof Error ? reason.message : "배치를 불러오지 못했습니다.");
      return null;
    } finally {
      if (!quiet) setDetailLoading(false);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [items, existingPlaces] = await Promise.all([getTravelImports(), getTravelPlaces()]);
      setSummaries(items);
      setPlaces(existingPlaces);
      const nextId = selectionRef.current && items.some((item) => item.id === selectionRef.current) ? selectionRef.current : items[0]?.id;
      if (nextId) await loadBatch(nextId, true);
      else {
        setBatch(null);
        setSelectedBatchId(null);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "가져오기 작업을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [loadBatch]);

  useEffect(() => {
    // Initial synchronization with the server-owned import queue.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!batch || terminalStatuses.has(batch.status)) return;
    const timer = window.setInterval(() => void loadBatch(batch.id, true), 4000);
    return () => window.clearInterval(timer);
  }, [batch, loadBatch]);

  const selectedCluster = batch?.clusters.find((cluster) => cluster.id === selectedClusterIds[0]) || null;
  const activeReviewDraft = reviewEditor?.reviewId ? batch?.reviewDrafts.find((draft) => draft.id === reviewEditor.reviewId) || null : null;
  const localReviewWarnings = useMemo(
    () => batch?.reviewDrafts.filter((draft) => !draft.rating || !draft.body?.trim()) || [],
    [batch],
  );
  const displayValidation = useMemo(() => batch?.validation ? {
    ...batch.validation,
    errors: batch.validation.errors.map((message) => humanizeValidationMessage(message, batch)),
    warnings: batch.validation.warnings.map((message) => humanizeValidationMessage(message, batch)),
  } : null, [batch]);
  const manageablePlaces = useMemo(
    () => places.filter((place) => user?.permission === "superadmin" || place.ownerAccountId === user?.accountId),
    [places, user],
  );

  const replaceBatch = (next: TravelImportBatchInterface) => {
    setBatch(next);
    setSummaries((current) => current.map((item) => item.id === next.id ? { ...item, ...next } : item));
  };

  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      await action();
      return true;
    }
    catch (reason) {
      setError(reason instanceof Error ? reason.message : "작업에 실패했습니다.");
      return false;
    }
    finally { setBusy(null); }
  };

  const confirmEmptyClusterDeletion = (removedAssetIds: string[]) => {
    if (!batch) return false;
    const removedIds = new Set(removedAssetIds);
    const emptiedClusters = batch.clusters.filter((cluster) => {
      const activeAssetIds = cluster.assetIds.filter((assetId) => {
        const asset = batch.assets.find((item) => item.id === assetId);
        return asset && asset.role !== "excluded";
      });
      return activeAssetIds.length > 0
        && activeAssetIds.every((assetId) => removedIds.has(assetId));
    });
    if (!emptiedClusters.length) return false;
    const names = emptiedClusters
      .map((cluster, index) => `${index + 1}. ${cluster.name || cluster.suggestedName || `#${cluster.id.slice(0, 6)}`}`)
      .join("\n");
    return window.confirm(
      `이 작업 후 다음 클러스터의 사진이 0장이 됩니다.\n\n${names}\n\n빈 클러스터를 삭제할까요?\n확인: 삭제 · 취소: 빈 클러스터 유지`,
    );
  };

  const assignRole = (role: TravelImportAssetRole, exclusionReason?: TravelImportExclusionReason) => {
    if (!batch || !selectedAssetIds.length) return;
    if (role === "cover" && selectedAssetIds.length !== 1) {
      setError("대표 사진은 한 장만 선택하세요.");
      return;
    }
    const deleteEmptyClusters = role === "excluded"
      ? confirmEmptyClusterDeletion(selectedAssetIds)
      : false;
    void run("role", async () => {
      let updatedCount = 0;
      for (const assetId of selectedAssetIds) {
        const asset = batch.assets.find((item) => item.id === assetId);
        const patch: TravelImportAssetPatchInterface = {
          role,
          exclusionReason: role === "excluded" ? (asset?.isScreenshot ? "screenshot" : exclusionReason || "other") : null,
          deleteEmptyClusters,
        };
        await patchTravelImportAsset(batch.id, assetId, patch);
        updatedCount += 1;
      }
      const next = await getTravelImport(batch.id);
      replaceBatch(next);
      setSelectedClusterIds((current) => current.filter((clusterId) => next.clusters.some((cluster) => cluster.id === clusterId)));
      setNotice(`${updatedCount}장의 역할을 ${role}(으)로 변경했습니다.`);
    });
  };

  const patchCluster = async (patch: TravelImportClusterPatchInterface) => {
    if (!batch || !selectedCluster) return;
    await run("cluster", async () => {
      const updated = await patchTravelImportCluster(batch.id, selectedCluster.id, patch);
      replaceBatch(updated);
      setNotice("장소 초안을 저장했습니다.");
    });
  };

  const selectCluster = (clusterId: string, additive: boolean) => {
    setSelectedClusterIds((current) => additive
      ? current.includes(clusterId) ? current.filter((id) => id !== clusterId) : [...current, clusterId]
      : [clusterId]);
    setSelectedAssetIds([]);
    setReviewEditor(null);
    if (!additive) setAssetViewMode("cluster");
  };

  const selectAssets = (assetIds: string[]) => {
    setSelectedAssetIds(assetIds);
  };

  const clearClusterSelection = () => {
    setSelectedClusterIds([]);
    setSelectedAssetIds([]);
    setReviewEditor(null);
    setAssetViewMode((current) => current === "unassigned" ? current : "all");
  };

  const addReviewDraft = () => {
    if (!batch || !selectedCluster) return;
    setSelectedAssetIds([]);
    setReviewEditor({ clusterId: selectedCluster.id, reviewId: null });
    setAssetViewMode("cluster");
  };

  const editReviewDraft = (draft: TravelImportReviewDraftInterface) => {
    if (!batch) return;
    const availableAssetIds = draft.assetIds.filter((assetId) => batch.assets.some((asset) => asset.id === assetId));
    setSelectedAssetIds(availableAssetIds);
    setReviewEditor({ clusterId: draft.clusterId, reviewId: draft.id });
    setAssetViewMode("cluster");
  };

  const saveReviewDraft = async (data: TravelImportReviewDraftRequestInterface) => {
    if (!batch || !reviewEditor) return;
    await run("review", async () => {
      const updated = reviewEditor.reviewId
        ? await updateTravelImportReviewDraft(batch.id, reviewEditor.reviewId, data)
        : await createTravelImportReviewDraft(batch.id, reviewEditor.clusterId, data);
      replaceBatch(updated);
      setReviewEditor(null);
      setNotice(reviewEditor.reviewId ? "후기 초안을 저장했습니다." : "후기 초안을 추가했습니다.");
    });
  };

  const removeReviewDraft = (draft: TravelImportReviewDraftInterface) => {
    if (!batch || !window.confirm(`"${reviewDraftSummary(draft)}" 초안을 삭제할까요?`)) return;
    void run("review-delete", async () => {
      replaceBatch(await deleteTravelImportReviewDraft(batch.id, draft.id));
      if (reviewEditor?.reviewId === draft.id) setReviewEditor(null);
      setNotice("후기 초안을 삭제했습니다.");
    });
  };

  const assignSelectedAssets = async (clusterId: string) => {
    if (!batch || !selectedAssetIds.length) return false;
    const deleteEmptyClusters = confirmEmptyClusterDeletion(selectedAssetIds);
    return run("assign", async () => {
      replaceBatch(await assignTravelImportAssets(batch.id, clusterId, selectedAssetIds, deleteEmptyClusters));
      setSelectedAssetIds([]);
      setSelectedClusterIds([clusterId]);
      setAssetViewMode("cluster");
      setNotice("선택한 사진을 장소 초안에 배정했습니다.");
    });
  };

  const createReassignmentCluster = async () => {
    if (!batch || !selectedAssetIds.length) return false;
    const assetIds = [...selectedAssetIds];
    const deleteEmptyClusters = confirmEmptyClusterDeletion(assetIds);
    return run("reassign-new", async () => {
      const next = await createTravelImportReassignmentCluster(batch.id, assetIds, deleteEmptyClusters);
      replaceBatch(next);
      const createdClusterId = next.assets.find((asset) => assetIds.includes(asset.id))?.clusterId;
      setSelectedAssetIds([]);
      setSelectedClusterIds(createdClusterId ? [createdClusterId] : []);
      setAssetViewMode(createdClusterId ? "cluster" : "all");
      setNotice("선택한 사진의 중심에 새 장소 초안을 만들었습니다.");
    });
  };

  const createClusterFromAssets = async (draft: Omit<TravelImportClusterCreateRequestInterface, "assetIds">) => {
    if (!batch || !selectedAssetIds.length) return;
    const assetIds = [...selectedAssetIds];
    await run("create-cluster", async () => {
      const next = await createTravelImportCluster(batch.id, { ...draft, assetIds });
      replaceBatch(next);
      const createdClusterId = next.assets.find((asset) => assetIds.includes(asset.id))?.clusterId;
      setSelectedAssetIds([]);
      setSelectedClusterIds(createdClusterId ? [createdClusterId] : []);
      setAssetViewMode(createdClusterId ? "cluster" : "all");
      setNotice("새 장소 초안을 만들고 사진을 배정했습니다.");
    });
  };

  const mergeClusters = () => {
    if (!batch || selectedClusterIds.length < 2) return;
    void run("merge", async () => {
      const next = await mergeTravelImportClusters(batch.id, selectedClusterIds);
      replaceBatch(next);
      setSelectedClusterIds(next.clusters.length ? [next.clusters[0].id] : []);
      setNotice("선택한 장소 후보를 합쳤습니다.");
    });
  };

  const splitCluster = () => {
    if (!batch || !selectedCluster || !selectedAssetIds.length) return;
    const splitIds = selectedAssetIds.filter((id) => selectedCluster.assetIds.includes(id));
    if (!splitIds.length || splitIds.length === selectedCluster.assetIds.length) {
      setError("나눌 사진 일부만 선택하세요.");
      return;
    }
    void run("split", async () => {
      const next = await splitTravelImportCluster(batch.id, selectedCluster.id, splitIds);
      replaceBatch(next);
      setSelectedClusterIds([]);
      setNotice("선택한 사진을 새 장소 후보로 나눴습니다.");
    });
  };

  const saveDraft = () => {
    if (!batch) return;
    void run("save", async () => {
      if (selectedCluster) await patchTravelImportCluster(batch.id, selectedCluster.id, {
        name: selectedCluster.name, address: selectedCluster.address, category: selectedCluster.category,
        visibility: selectedCluster.visibility, representativeAssetId: selectedCluster.representativeAssetId,
        decision: selectedCluster.decision, existingPlaceId: selectedCluster.existingPlaceId, mapLink: selectedCluster.mapLink,
      });
      await loadBatch(batch.id, true);
      setNotice("서버 초안과 동기화했습니다.");
    });
  };

  const validate = () => {
    if (!batch) return;
    void run("validate", async () => {
      const result = await validateTravelImport(batch.id);
      const incompleteWarnings = localReviewWarnings
        .filter((draft) => !result.incompleteReviewDraftIds?.includes(draft.id))
        .map((draft) => `${reviewDraftSummary(draft)}: 평점 또는 본문이 비어 있습니다.`);
      const validation: TravelImportValidationInterface = {
        ...result,
        valid: result.valid,
        errors: result.errors.map((message) => humanizeValidationMessage(message, batch)),
        warnings: [
          ...result.warnings.map((message) => humanizeValidationMessage(message, batch)),
          ...incompleteWarnings.filter((warning) => !result.warnings.includes(warning)),
        ],
        incompleteReviewDraftIds: [...new Set([...(result.incompleteReviewDraftIds || []), ...localReviewWarnings.map((draft) => draft.id)])],
      };
      setBatch({ ...batch, validation });
      setNotice(validation.valid && !validation.warnings.length ? "검증을 통과했습니다." : `검증 결과: 오류 ${validation.errors.length}개 · 경고 ${validation.warnings.length}개`);
    });
  };

  const process = () => {
    if (!batch) return;
    void run("process", async () => { replaceBatch(await processTravelImport(batch.id)); setNotice("처리 작업을 큐에 등록했습니다."); });
  };

  const publish = () => {
    if (!batch?.publishEnabled) return;
    void run("publish", async () => { replaceBatch(await publishTravelImport(batch.id)); setNotice("가져온 장소를 게시했습니다."); });
  };

  const openManifest = () => {
    if (!batch) return;
    void run("manifest", async () => setManifest(await getTravelImportManifest(batch.id)));
  };

  const removeBatch = () => {
    if (!batch || !window.confirm("이 가져오기 배치를 삭제할까요? 게시된 장소는 삭제되지 않습니다.")) return;
    void run("delete", async () => {
      await deleteTravelImport(batch.id);
      removeTravelImportUploadRecord(uploadStorageScope, batch.id);
      selectionRef.current = null;
      setSelectedClusterIds([]);
      setSelectedAssetIds([]);
      setAssetViewMode("all");
      await loadAll();
      setNotice("배치를 삭제했습니다.");
    });
  };

  if (loading) return <div className="import-page-state"><LoaderCircle className="animate-spin" size={20} /> 배치와 장소를 불러오는 중...</div>;

  return (
    <main className="import-workspace">
      <aside className={`import-batch-sidebar${selectedBatchId ? " has-selection" : ""}`}>
        <div className="import-sidebar-header"><div><span className="import-eyebrow">Photo pipeline</span><h1>가져오기 배치</h1></div><button type="button" className="import-icon-button" onClick={() => setSourceOpen(true)} aria-label="새 배치"><Plus size={17} /></button></div>
        <div className="import-batch-list">
          {summaries.map((item) => <BatchListItem key={item.id} batch={item} active={item.id === selectedBatchId} onClick={() => { setSelectedClusterIds([]); setSelectedAssetIds([]); setReviewEditor(null); setAssetViewMode("all"); void loadBatch(item.id); }} />)}
          {!summaries.length && <div className="import-sidebar-empty"><Archive size={24} /><p>아직 배치가 없습니다.</p><button type="button" onClick={() => setSourceOpen(true)}>첫 배치 만들기</button></div>}
        </div>
      </aside>

      <div className="import-center-column">
        {error && <div className="import-global-message is-error"><CircleAlert size={15} /><span>{error}</span><button type="button" onClick={() => { setError(""); void loadAll(); }}><RefreshCw size={14} /> 재시도</button></div>}
        {notice && <div className="import-global-message is-success"><CheckCircle2 size={15} /><span>{notice}</span><button type="button" onClick={() => setNotice("")} aria-label="닫기"><X size={14} /></button></div>}
        {detailLoading && <div className="import-detail-loading"><LoaderCircle className="animate-spin" size={20} /></div>}
        {batch ? (
          <>
            <section className="import-map-panel">
              <div className="import-panel-heading map-heading">
                <div><button type="button" className="import-mobile-back" onClick={() => setSelectedBatchId(null)}><ChevronLeft size={15} /></button><span className="import-eyebrow">{dateTitle(batch.oldestCapturedAt)}</span><h2>{dateTitle(batch.oldestCapturedAt)} 사진 여행 <small>{batch.status}</small></h2></div>
                <div className="import-map-tools"><button type="button" onClick={clearClusterSelection} disabled={!selectedClusterIds.length || Boolean(busy)}><X size={14} /> 전체 사진</button><button type="button" onClick={mergeClusters} disabled={selectedClusterIds.length < 2 || Boolean(busy)}><Merge size={14} /> 병합</button><button type="button" onClick={splitCluster} disabled={!selectedCluster || !selectedAssetIds.length || Boolean(busy)}><Scissors size={14} /> 분할</button></div>
              </div>
              <ImportClusterMap clusters={batch.clusters} selectedClusterIds={selectedClusterIds} onSelect={selectCluster} onClearSelection={clearClusterSelection} />
            </section>
            <ImportContactSheet batchId={batch.id} assets={batch.assets} clusters={batch.clusters} reviewDrafts={batch.reviewDrafts} editingReviewDraft={reviewEditor ? activeReviewDraft : undefined} isCreatingReviewDraft={Boolean(reviewEditor && !reviewEditor.reviewId)} selectedIds={selectedAssetIds} onSelectionChange={selectAssets} onAssignRole={assignRole} onReassign={assignSelectedAssets} onCreateReassignmentCluster={createReassignmentCluster} onSaveReviewDraft={saveReviewDraft} onCancelReviewDraft={() => setReviewEditor(null)} scopeClusterId={selectedCluster?.id} scopeClusterName={selectedCluster?.name} onClearClusterScope={clearClusterSelection} onViewModeChange={setAssetViewMode} busy={Boolean(busy)} validation={displayValidation} />
          </>
        ) : (
          <div className="import-main-empty"><FolderOpen size={30} /><h2>사진 가져오기 시작</h2><p>{isDevelopment ? "서버 allowlist 안의 로컬 디렉터리를 지정하세요." : "사진, 영상 또는 ZIP을 한 번에 추가하세요."}</p><button type="button" className="import-primary-button" onClick={() => setSourceOpen(true)}><Plus size={15} /> 새 배치</button></div>
        )}
      </div>

      {assetViewMode === "unassigned" && batch ? (
        <ImportUnassignedInspector selectedAssets={batch.assets.filter((asset) => selectedAssetIds.includes(asset.id))} clusters={batch.clusters} places={manageablePlaces} busy={Boolean(busy)} onAssign={async (clusterId) => { await assignSelectedAssets(clusterId); }} onCreate={createClusterFromAssets} onEnrich={resolveTravelMapLink} />
      ) : (
        <ImportPlaceInspector cluster={selectedCluster} assets={batch?.assets || []} reviewDrafts={batch?.reviewDrafts || []} places={manageablePlaces} busy={Boolean(busy)} editingReviewId={reviewEditor?.reviewId} onSave={patchCluster} onEnrich={resolveTravelMapLink} onAddReview={addReviewDraft} onEditReview={editReviewDraft} onDeleteReview={removeReviewDraft} />
      )}

      {batch && <ActionBar batch={batch} busy={busy} reviewWarningCount={localReviewWarnings.length} onSave={saveDraft} onValidate={validate} onProcess={process} onPublish={publish} onManifest={openManifest} onDelete={removeBatch} />}
      {sourceOpen && <SourceDialog storageScope={uploadStorageScope} onClose={() => setSourceOpen(false)} onCreated={async (created) => { setSourceOpen(false); setAssetViewMode("all"); await loadAll(); await loadBatch(created.id); }} />}
      {manifest && <ManifestDialog value={manifest} onClose={() => setManifest(null)} />}
    </main>
  );
}

function BatchListItem({ batch, active, onClick }: { batch: TravelImportBatchSummaryInterface; active: boolean; onClick: () => void }) {
  const progress = progressOf(batch);
  const processed = batch.counts?.total ? batch.counts.processed : batch.progress.current;
  const total = batch.counts?.total || batch.progress.total;
  return <button type="button" className={`import-batch-item${active ? " is-active" : ""}`} onClick={onClick}><div><strong>{dateTitle(batch.oldestCapturedAt)} 사진 여행</strong><span className={`import-status status-${batch.status}`}>{batch.status}</span></div><p>{processed}/{total} 처리 · {batch.counts?.excluded || 0} 제외</p><div className="import-progress"><i style={{ width: `${progress}%` }} /></div></button>;
}

const MAX_FILE_UPLOAD_ATTEMPTS = 3;

function isAbortError(reason: unknown) {
  return reason instanceof DOMException && reason.name === "AbortError";
}

function isRetryableUploadError(reason: unknown) {
  return !(reason instanceof ApiError)
    || reason.status === 408
    || reason.status === 425
    || reason.status === 429
    || (reason.status === 409 && reason.message.includes("already being uploaded"))
    || reason.status >= 500;
}

function waitForUploadRetry(milliseconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason || new DOMException("업로드가 중단되었습니다.", "AbortError"));
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, milliseconds);
    const abort = () => {
      window.clearTimeout(timer);
      reject(signal.reason || new DOMException("업로드가 중단되었습니다.", "AbortError"));
    };
    signal.addEventListener("abort", abort, { once: true });
  });
}

async function uploadTravelImportFileWithRetry(
  batchId: string,
  prepared: PreparedTravelImportFile,
  signal: AbortSignal,
  onAttempt: (attempt: number) => void,
) {
  for (let attempt = 1; attempt <= MAX_FILE_UPLOAD_ATTEMPTS; attempt += 1) {
    onAttempt(attempt);
    try {
      await addTravelImportFiles(
        batchId,
        [prepared.file],
        [prepared.metadata.clientFileId],
        signal,
      );
      return;
    } catch (reason) {
      if (signal.aborted || isAbortError(reason)) throw reason;
      if (attempt === MAX_FILE_UPLOAD_ATTEMPTS || !isRetryableUploadError(reason)) throw reason;
      await waitForUploadRetry(750 * (2 ** (attempt - 1)), signal);
    }
  }
}

function SourceDialog({
  storageScope,
  onClose,
  onCreated,
}: {
  storageScope: string;
  onClose: () => void;
  onCreated: (batch: TravelImportBatchInterface) => Promise<void>;
}) {
  const [directory, setDirectory] = useState("");
  const [files, setFiles] = useState<PreparedTravelImportFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [interrupted, setInterrupted] = useState<TravelImportUploadBatchRecord[]>(
    () => loadTravelImportUploadRecords(storageScope),
  );
  const [resumeRecord, setResumeRecord] = useState<TravelImportUploadBatchRecord | null>(null);
  const [progress, setProgress] = useState({ uploaded: 0, total: 0, currentName: "", attempt: 1 });
  const abortControllerRef = useRef<AbortController | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const uploadActiveRef = useRef(false);

  const releaseWakeLock = useCallback(async () => {
    const sentinel = wakeLockRef.current;
    wakeLockRef.current = null;
    if (sentinel && !sentinel.released) await sentinel.release().catch(() => undefined);
  }, []);

  const acquireWakeLock = useCallback(async () => {
    if (!uploadActiveRef.current
      || document.visibilityState !== "visible"
      || !("wakeLock" in navigator)
      || (wakeLockRef.current && !wakeLockRef.current.released)) return;
    try {
      const sentinel = await navigator.wakeLock.request("screen");
      if (!uploadActiveRef.current) {
        await sentinel.release();
        return;
      }
      wakeLockRef.current = sentinel;
      sentinel.addEventListener("release", () => {
        if (wakeLockRef.current === sentinel) wakeLockRef.current = null;
      }, { once: true });
    } catch {
      // Wake Lock is an optional browser capability; uploads continue without it.
    }
  }, []);

  useEffect(() => {
    const reacquireWakeLock = () => {
      if (document.visibilityState === "visible" && uploadActiveRef.current) void acquireWakeLock();
    };
    document.addEventListener("visibilitychange", reacquireWakeLock);
    return () => {
      document.removeEventListener("visibilitychange", reacquireWakeLock);
      abortControllerRef.current?.abort();
      uploadActiveRef.current = false;
      void releaseWakeLock();
    };
  }, [acquireWakeLock, releaseWakeLock]);

  const persistRecord = (record: TravelImportUploadBatchRecord) => {
    saveTravelImportUploadRecord(storageScope, record);
    setResumeRecord(record);
    setInterrupted(loadTravelImportUploadRecords(storageScope));
  };

  const setAcceptedFiles = async (next: File[]) => {
    setPreparing(true);
    setError("");
    try {
      const prepared = await prepareTravelImportFiles(next);
      const records = loadTravelImportUploadRecords(storageScope);
      const matching = findMatchingTravelImportUpload(records, prepared);
      setFiles(prepared);
      setInterrupted(records);
      setResumeRecord(matching);
      setInfo(matching
        ? `기존 배치 ${matching.batchId.slice(0, 8)}에서 이어서 업로드합니다.`
        : "");
      setProgress({
        uploaded: matching?.files.filter((file) => file.status === "uploaded").length || 0,
        total: matching?.files.length || prepared.length,
        currentName: "",
        attempt: 1,
      });
    } catch (reason) {
      setFiles([]);
      setError(reason instanceof Error ? reason.message : "파일을 확인하지 못했습니다.");
    } finally {
      setPreparing(false);
    }
  };

  const drop = (event: DragEvent<HTMLLabelElement>) => { event.preventDefault(); setDragging(false); void setAcceptedFiles(Array.from(event.dataTransfer.files)); };

  const close = () => {
    abortControllerRef.current?.abort();
    uploadActiveRef.current = false;
    void releaseWakeLock();
    onClose();
  };

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    setInfo("");

    if (isDevelopment) {
      try {
        const name = directory.trim().split("/").filter(Boolean).at(-1) || "Local photo import";
        await onCreated(await createTravelImport({ name, sourceType: "local", localRelativePath: directory.trim() }));
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "배치를 만들지 못했습니다.");
        setBusy(false);
      }
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    uploadActiveRef.current = true;
    await acquireWakeLock();

    let batchAvailable = Boolean(resumeRecord);
    try {
      let record = resumeRecord;
      if (!record) {
        const created = await createTravelImport({
          name: `Photo import ${new Date().toISOString().slice(0, 10)}`,
          sourceType: "upload",
        });
        batchAvailable = true;
        const now = new Date().toISOString();
        record = {
          batchId: created.id,
          createdAt: now,
          updatedAt: now,
          files: files.map((prepared) => prepared.metadata),
        };
        persistRecord(record);
      } else {
        record = mergeTravelImportUploadFiles(record, files);
        persistRecord(record);
      }

      for (const prepared of files) {
        const stored = record.files.find(
          (file) => file.clientFileId === prepared.metadata.clientFileId,
        );
        if (stored?.status === "uploaded") continue;

        record = {
          ...record,
          updatedAt: new Date().toISOString(),
          files: record.files.map((file) => file.clientFileId === prepared.metadata.clientFileId
            ? { ...file, status: "pending", error: undefined }
            : file),
        };
        persistRecord(record);

        const uploadedBeforeCurrent = record.files.filter(
          (file) => file.status === "uploaded",
        ).length;
        const totalFiles = record.files.length;
        try {
          await uploadTravelImportFileWithRetry(
            record.batchId,
            prepared,
            controller.signal,
            (attempt) => setProgress({
              uploaded: uploadedBeforeCurrent,
              total: totalFiles,
              currentName: prepared.file.name,
              attempt,
            }),
          );
        } catch (reason) {
          const aborted = controller.signal.aborted || isAbortError(reason);
          const message = reason instanceof Error ? reason.message : "파일 업로드에 실패했습니다.";
          record = {
            ...record,
            updatedAt: new Date().toISOString(),
            files: record.files.map((file) => file.clientFileId === prepared.metadata.clientFileId
              ? { ...file, status: aborted ? "pending" : "failed", error: aborted ? undefined : message }
              : file),
          };
          persistRecord(record);
          throw reason;
        }

        record = {
          ...record,
          updatedAt: new Date().toISOString(),
          files: record.files.map((file) => file.clientFileId === prepared.metadata.clientFileId
            ? { ...file, status: "uploaded", error: undefined }
            : file),
        };
        persistRecord(record);
        setProgress({
          uploaded: record.files.filter((file) => file.status === "uploaded").length,
          total: record.files.length,
          currentName: "",
          attempt: 1,
        });
      }

      const remaining = record.files.filter((file) => file.status !== "uploaded");
      if (remaining.length) {
        setInfo(`${record.files.length - remaining.length}/${record.files.length}개 완료. 남은 파일을 다시 선택하면 같은 배치에서 이어집니다.`);
      } else {
        const completed = await getTravelImport(record.batchId);
        await onCreated(completed);
        removeTravelImportUploadRecord(storageScope, record.batchId);
      }
    } catch (reason) {
      if (!controller.signal.aborted && !isAbortError(reason)) {
        const message = reason instanceof Error ? reason.message : "파일 업로드에 실패했습니다.";
        setError(batchAvailable
          ? `${message} 배치는 유지되었습니다. 이 창에서 다시 시도할 수 있습니다.`
          : message);
      }
    } finally {
      abortControllerRef.current = null;
      uploadActiveRef.current = false;
      await releaseWakeLock();
      setBusy(false);
    }
  };

  const uploadedCount = resumeRecord?.files.filter((file) => file.status === "uploaded").length || progress.uploaded;
  const totalCount = resumeRecord?.files.length || progress.total;
  const progressPercent = totalCount ? Math.round(uploadedCount / totalCount * 100) : 0;

  return (
    <div className="import-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <section className="import-dialog" role="dialog" aria-modal="true" aria-labelledby="source-title">
        <div className="import-dialog-heading">
          <div><span className="import-eyebrow">New source</span><h2 id="source-title">새 사진 배치</h2></div>
          <button type="button" className="import-icon-button" onClick={close} aria-label="새 배치 창 닫기"><X size={16} /></button>
        </div>
        {isDevelopment ? (
          <div className="import-source-local">
            <FolderOpen size={30} />
            <p>브라우저 업로드 없이 서버의 allowlist root 아래 디렉터리를 읽습니다.</p>
            <label>allowlist root 아래 상대 경로<input value={directory} onChange={(event) => setDirectory(event.target.value)} placeholder="2026-seoul" autoFocus /></label>
            <small>허용 범위 밖 경로와 절대 경로는 서버에서 거부됩니다.</small>
          </div>
        ) : (
          <>
            <label className={`import-drop-zone${dragging ? " is-dragging" : ""}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={drop}>
              <Upload size={28} />
              <strong>파일 또는 ZIP 놓기</strong>
              <span>사진·영상 다중 선택 · 파일별 순차 업로드</span>
              <input type="file" multiple accept="image/*,video/*,.zip,application/zip" onChange={(event) => void setAcceptedFiles(Array.from(event.target.files || []))} disabled={busy || preparing} hidden />
              {files.length > 0 && <p>{files.length}개 파일 · {(files.reduce((sum, prepared) => sum + prepared.file.size, 0) / 1024 / 1024).toFixed(1)} MB</p>}
              {preparing && <p>파일 확인 중...</p>}
            </label>
            {interrupted.length > 0 && !resumeRecord && <p className="import-upload-resume-hint">중단된 업로드 {interrupted.length}건이 있습니다. 같은 파일을 다시 선택하면 기존 배치에서 이어집니다.</p>}
            {resumeRecord && (
              <div className="import-upload-progress" aria-live="polite">
                <div><strong>업로드 {uploadedCount}/{totalCount}</strong><span>{busy && progress.currentName ? `${progress.currentName}${progress.attempt > 1 ? ` · 재시도 ${progress.attempt}/${MAX_FILE_UPLOAD_ATTEMPTS}` : ""}` : `배치 ${resumeRecord.batchId.slice(0, 8)}`}</span></div>
                <div className="import-progress"><i style={{ width: `${progressPercent}%` }} /></div>
              </div>
            )}
          </>
        )}
        {info && <p className="import-upload-info">{info}</p>}
        {error && <p className="import-error-text">{error}</p>}
        <div className="import-dialog-actions">
          <button type="button" className="import-secondary-button" onClick={close}>{busy ? "업로드 중단" : "취소"}</button>
          <button type="button" className="import-primary-button" onClick={() => void submit()} disabled={busy || preparing || (isDevelopment ? !directory.trim() : !files.length)}>
            {busy ? <LoaderCircle size={15} className="animate-spin" /> : resumeRecord ? <RefreshCw size={15} /> : <Plus size={15} />}
            {busy ? `업로드 ${progress.uploaded}/${progress.total}` : resumeRecord ? "이어 업로드" : "배치 만들기"}
          </button>
        </div>
      </section>
    </div>
  );
}

function ActionBar({ batch, busy, reviewWarningCount, onSave, onValidate, onProcess, onPublish, onManifest, onDelete }: { batch: TravelImportBatchInterface; busy: string | null; reviewWarningCount: number; onSave: () => void; onValidate: () => void; onProcess: () => void; onPublish: () => void; onManifest: () => void; onDelete: () => void }) {
  const processing = ["queued", "processing", "publishing"].includes(batch.status);
  return <footer className="import-action-bar"><div className="import-action-summary"><strong>{batch.counts?.total || 0} photos · {batch.clusters.length} places</strong><span>{reviewWarningCount ? `후기 ${reviewWarningCount}개 미완성` : batch.validation?.valid ? "검증 완료" : "검증 대기"}</span></div><div className="import-action-buttons"><button type="button" onClick={onDelete} className="danger" disabled={Boolean(busy) || batch.status === "published"} title="배치 삭제"><Trash2 size={15} /><span>삭제</span></button><button type="button" onClick={onManifest} disabled={Boolean(busy)}><FileJson size={15} /><span>Manifest</span></button><button type="button" onClick={onSave} disabled={Boolean(busy) || processing}><Save size={15} /><span>초안 저장</span></button><button type="button" onClick={onValidate} disabled={Boolean(busy) || processing || !batch.assets.length}><CheckCircle2 size={15} /><span>검증</span></button><button type="button" onClick={onProcess} disabled={Boolean(busy) || processing || ["ready", "published"].includes(batch.status)}><Play size={15} /><span>처리 등록</span></button><button type="button" className="primary" onClick={onPublish} disabled={Boolean(busy) || !batch.publishEnabled || processing || batch.status === "published"}><Upload size={15} /><span>{batch.status === "published" ? "게시 완료" : "게시"}</span></button></div></footer>;
}

function ManifestDialog({ value, onClose }: { value: TravelImportManifestInterface; onClose: () => void }) {
  const json = JSON.stringify(value, null, 2);
  const download = () => {
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `${value.batch.id}-travel-import.v1.json`; anchor.click(); URL.revokeObjectURL(url);
  };
  return <div className="import-dialog-backdrop" role="presentation"><section className="import-dialog manifest-dialog" role="dialog" aria-modal="true" aria-labelledby="manifest-title"><div className="import-dialog-heading"><div><span className="import-eyebrow">JSON preview</span><h2 id="manifest-title">Import manifest</h2></div><button type="button" className="import-icon-button" onClick={onClose} aria-label="Manifest 창 닫기"><X size={16} /></button></div><pre>{json}</pre><div className="import-dialog-actions"><button type="button" className="import-secondary-button" onClick={onClose}>닫기</button><button type="button" className="import-primary-button" onClick={download}><Download size={15} /> JSON 내보내기</button></div></section></div>;
}
