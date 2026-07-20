function normalizeApiUrl(value: string | undefined): string {
  return (value || "http://localhost:8010/api").replace(/\/+$/, "");
}

export const TRAVEL_API_BASE_URL = normalizeApiUrl(
  process.env.NEXT_PUBLIC_API_URL,
);
