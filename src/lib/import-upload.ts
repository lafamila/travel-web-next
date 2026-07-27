export type TravelImportUploadFileStatus = "pending" | "uploaded" | "failed";

export interface TravelImportUploadFileMetadata {
  clientFileId: string;
  name: string;
  size: number;
  type: string;
  lastModified: number;
  relativePath: string;
  status: TravelImportUploadFileStatus;
  error?: string;
}

export interface TravelImportUploadBatchRecord {
  batchId: string;
  createdAt: string;
  updatedAt: string;
  files: TravelImportUploadFileMetadata[];
}

export interface PreparedTravelImportFile {
  file: File;
  metadata: TravelImportUploadFileMetadata;
}

const STORAGE_PREFIX = "travel-import-upload.v1";
const FILE_SAMPLE_BYTES = 64 * 1024;

function fallbackHashFileIdentity(value: string) {
  const seeds = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35];
  return seeds.map((seed, seedIndex) => {
    let hash = seed ^ seedIndex;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
      hash ^= hash >>> 13;
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
  }).join("");
}

async function hashFileIdentity(file: File, identity: string) {
  if (!globalThis.crypto?.subtle) return fallbackHashFileIdentity(identity);
  const head = new Uint8Array(await file.slice(0, FILE_SAMPLE_BYTES).arrayBuffer());
  const tailStart = Math.max(FILE_SAMPLE_BYTES, file.size - FILE_SAMPLE_BYTES);
  const tail = new Uint8Array(await file.slice(tailStart).arrayBuffer());
  const metadata = new TextEncoder().encode(identity);
  const payload = new Uint8Array(metadata.length + head.length + tail.length);
  payload.set(metadata);
  payload.set(head, metadata.length);
  payload.set(tail, metadata.length + head.length);
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", payload));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function isAcceptedTravelImportFile(file: File) {
  return file.type.startsWith("image/")
    || file.type.startsWith("video/")
    || file.type === "application/zip"
    || file.name.toLowerCase().endsWith(".zip");
}

export async function prepareTravelImportFiles(files: File[]): Promise<PreparedTravelImportFile[]> {
  const identityCounts = new Map<string, number>();
  return Promise.all(files.filter(isAcceptedTravelImportFile).map(async (file) => {
    const relativePath = file.webkitRelativePath || "";
    const identity = JSON.stringify([relativePath, file.name, file.size, file.type]);
    const occurrence = identityCounts.get(identity) || 0;
    identityCounts.set(identity, occurrence + 1);
    const clientFileId = await hashFileIdentity(file, `${identity}:${occurrence}`);
    return {
      file,
      metadata: {
        clientFileId: `cf_${clientFileId}`,
        name: file.name,
        size: file.size,
        type: file.type,
        lastModified: file.lastModified,
        relativePath,
        status: "pending",
      },
    };
  }));
}

function storageKey(scope: string) {
  return `${STORAGE_PREFIX}:${scope}`;
}

function isStoredBatch(value: unknown): value is TravelImportUploadBatchRecord {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<TravelImportUploadBatchRecord>;
  return typeof candidate.batchId === "string"
    && typeof candidate.createdAt === "string"
    && typeof candidate.updatedAt === "string"
    && Array.isArray(candidate.files)
    && candidate.files.every((file) => (
      file
      && typeof file.clientFileId === "string"
      && typeof file.name === "string"
      && typeof file.size === "number"
      && typeof file.lastModified === "number"
      && ["pending", "uploaded", "failed"].includes(file.status)
    ));
}

export function loadTravelImportUploadRecords(scope: string): TravelImportUploadBatchRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(storageKey(scope)) || "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter(isStoredBatch) : [];
  } catch {
    return [];
  }
}

export function saveTravelImportUploadRecord(scope: string, record: TravelImportUploadBatchRecord) {
  if (typeof window === "undefined") return;
  const records = loadTravelImportUploadRecords(scope)
    .filter((item) => item.batchId !== record.batchId);
  records.unshift(record);
  try {
    window.localStorage.setItem(storageKey(scope), JSON.stringify(records));
  } catch {
    // Uploads still work when storage is unavailable; only reload recovery is lost.
  }
}

export function removeTravelImportUploadRecord(scope: string, batchId: string) {
  if (typeof window === "undefined") return;
  const records = loadTravelImportUploadRecords(scope).filter((item) => item.batchId !== batchId);
  try {
    window.localStorage.setItem(storageKey(scope), JSON.stringify(records));
  } catch {
    // Ignore storage failures because the server batch remains authoritative.
  }
}

export function findMatchingTravelImportUpload(
  records: TravelImportUploadBatchRecord[],
  files: PreparedTravelImportFile[],
) {
  const selectedIds = new Set(files.map((item) => item.metadata.clientFileId));
  return records
    .map((record) => ({
      record,
      matches: record.files.reduce(
        (count, file) => count + Number(selectedIds.has(file.clientFileId)),
        0,
      ),
    }))
    .filter(({ matches }) => matches > 0)
    .sort((left, right) => right.matches - left.matches)[0]?.record || null;
}

export function mergeTravelImportUploadFiles(
  record: TravelImportUploadBatchRecord,
  files: PreparedTravelImportFile[],
): TravelImportUploadBatchRecord {
  const existing = new Map(record.files.map((file) => [file.clientFileId, file]));
  const merged = [...record.files];
  for (const prepared of files) {
    if (!existing.has(prepared.metadata.clientFileId)) merged.push(prepared.metadata);
  }
  return { ...record, files: merged, updatedAt: new Date().toISOString() };
}
