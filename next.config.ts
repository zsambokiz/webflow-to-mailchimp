import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Webflow Cloud mounts the app at a path on your site (e.g. /api-app).
  // Set BASE_PATH to that mount path when deploying there; leave empty elsewhere.
  basePath: process.env.BASE_PATH || undefined,
};

export default nextConfig;
