"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock3, RefreshCw, Send, ShieldAlert, XCircle } from "lucide-react";
import { getTravelImportAccessStatus, requestTravelImportAccess } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import type { TravelServiceApplicationStatus } from "@/lib/types";

const statusCopy: Record<TravelServiceApplicationStatus, { title: string; body: string }> = {
  none: { title: "관리자 권한이 필요합니다", body: "사진 배치를 검수하고 게시하려면 travel admin 권한을 요청하세요." },
  pending: { title: "권한 요청 검토 중", body: "관리자가 요청을 확인하고 있습니다. 승인될 때까지 새 요청을 보낼 수 없습니다." },
  rejected: { title: "권한 요청이 반려되었습니다", body: "요청 내용을 보완해 다시 신청할 수 있습니다." },
  approved: { title: "권한 요청이 승인되었습니다", body: "세션을 강제로 갱신하면 가져오기 워크스페이스가 열립니다." },
};

function getImportAccessStatus(user: ReturnType<typeof useAuth>["user"]): TravelServiceApplicationStatus {
  if (user?.permission === "admin" || user?.permission === "superadmin") return "approved";
  const serviceApplication = user?.serviceApplication;
  const requestedPermission = serviceApplication?.requestedPermissionKey || serviceApplication?.application?.requestedPermission?.key;
  if (requestedPermission !== "admin") return "none";
  return serviceApplication?.application?.status || serviceApplication?.status || "none";
}

export function ImportAccessRequest() {
  const { user, forceRefresh, refresh } = useAuth();
  const initial = getImportAccessStatus(user);
  const [status, setStatus] = useState<TravelServiceApplicationStatus>(initial);
  const [application, setApplication] = useState(user?.serviceApplication || null);
  const [message, setMessage] = useState("여행 사진 가져오기 검수와 게시를 위해 admin 권한을 요청합니다.");
  const [busy, setBusy] = useState<"request" | "refresh" | null>(null);
  const [error, setError] = useState("");
  const copy = statusCopy[status];
  const Icon = useMemo(() => status === "approved" ? CheckCircle2 : status === "pending" ? Clock3 : status === "rejected" ? XCircle : ShieldAlert, [status]);

  useEffect(() => {
    void getTravelImportAccessStatus().then((result) => {
      setApplication(result);
      setStatus(getImportAccessStatus({ ...user!, serviceApplication: result }));
    }).catch(() => undefined);
    // This one-time status check synchronizes the dedicated import permission application.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const requestPermission = async () => {
    setBusy("request");
    setError("");
    try {
      const result = await requestTravelImportAccess(message.trim());
      setApplication(result);
      setStatus(getImportAccessStatus({ ...user!, serviceApplication: result }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "권한 요청에 실패했습니다.");
    } finally {
      setBusy(null);
    }
  };

  const refreshSession = async () => {
    setBusy("refresh");
    setError("");
    try {
      const application = await getTravelImportAccessStatus();
      const nextStatus = getImportAccessStatus({ ...user!, serviceApplication: application });
      setApplication(application);
      setStatus(nextStatus);
      if (nextStatus === "approved") await forceRefresh();
      else await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "세션 갱신에 실패했습니다.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <main className="import-access-shell">
      <section className="import-access-card">
        <div className={`import-access-icon status-${status}`}><Icon size={22} /></div>
        <p className="import-eyebrow">Import access · {status}</p>
        <h1>{copy.title}</h1>
        <p>{copy.body}</p>
        {(application?.application?.reason || application?.reason) && <div className="import-access-reason">{application.application?.reason || application.reason}</div>}
        {(status === "none" || status === "rejected") && (
          <label>요청 메시지<textarea rows={4} value={message} onChange={(event) => setMessage(event.target.value)} /></label>
        )}
        {error && <p role="alert" className="import-error-text">{error}</p>}
        <div className="import-access-buttons">
          {status === "approved" ? (
            <button type="button" className="import-primary-button" onClick={() => void refreshSession()} disabled={busy !== null}>
              <RefreshCw size={15} className={busy === "refresh" ? "animate-spin" : ""} /> 승인된 권한으로 세션 갱신
            </button>
          ) : (
            <button type="button" className="import-primary-button" onClick={() => void requestPermission()} disabled={busy !== null || status === "pending" || !message.trim()}>
              {busy === "request" ? <RefreshCw size={15} className="animate-spin" /> : <Send size={15} />} {status === "pending" ? "검토 중" : "admin 권한 요청"}
            </button>
          )}
          {status !== "approved" && <button type="button" className="import-icon-button" onClick={() => void refreshSession()} disabled={busy !== null} aria-label="권한 상태 새로고침" title="권한 상태 새로고침">
            <RefreshCw size={16} className={busy === "refresh" ? "animate-spin" : ""} />
          </button>}
        </div>
      </section>
    </main>
  );
}
