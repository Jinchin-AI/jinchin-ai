import type { NextConfig } from "next";

// FastAPI backend (backend/app.py). Browser calls /api/* and Next.js proxies them,
// so no CORS setup is needed. Default is the deployed model on Modal; set
// JINCHIN_API_URL=http://localhost:8000 to use a local backend instead.
const API_URL = (process.env.JINCHIN_API_URL || "https://joppari14--jinchin-ai.us-east.modal.run").replace(/\/$/, "");

const nextConfig: NextConfig = {
  rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/:path*` }];
  },
  experimental: {
    // Modal scales to zero; the first request after idle starts a container and loads the model.
    proxyTimeout: 120_000,
  },
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
