import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  devIndicators: false, // Keep the development badge off the map's bottom search controls.
  async rewrites() {
    // In production the gateway already serves /api on the map origin.
    if (process.env.NODE_ENV !== "development") return [];
    const api = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8010/api";
    if (!/^https?:\/\//.test(api)) return [];
    return [{
      source: "/api/regions/:region/todo-memo/:path*",
      destination: `${api.replace(/\/+$/, "")}/regions/:region/todo-memo/:path*`,
    }];
  },
};

export default nextConfig;
