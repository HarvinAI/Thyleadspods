import type { NextConfig } from "next";
import path from "path";
import { BASE_PATH } from "./src/lib/base-path";

const projectRoot = path.join(__dirname);

const nextConfig: NextConfig = {
  basePath: BASE_PATH,
  output: "standalone",
  outputFileTracingRoot: projectRoot,
  turbopack: { root: projectRoot },
  experimental: { staleTimes: { dynamic: 180, static: 600 } },
  // puppeteer* are required DYNAMICALLY inside the tech-scan browser fallback, so Next's
  // tracer cannot see them — keep them external and force them into the standalone
  // output, otherwise the fallback silently fails in the container.
  serverExternalPackages: ["@resvg/resvg-js", "sharp", "puppeteer", "puppeteer-core", "puppeteer-extra", "puppeteer-extra-plugin-stealth"],
  outputFileTracingIncludes: {
    "/api/signatures/shine-animation": ["./fonts/**/*"],
    "/api/tech-scan": ["./src/lib/techscan/**/*"],
  },
  async redirects() {
    return [
      { source: "/", destination: BASE_PATH, basePath: false, permanent: false },
      { source: "/:path((?!dashboard(?:/|$)|api/|_next/|\\.well-known/).*)", destination: `${BASE_PATH}/:path`, basePath: false, permanent: false },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/.well-known/oauth-protected-resource/:rest*", destination: `http://127.0.0.1:${process.env.PORT || "3000"}${BASE_PATH}/api/oauth/metadata/protected-resource`, basePath: false },
        { source: "/.well-known/:kind(oauth-authorization-server|openid-configuration)/:rest*", destination: `http://127.0.0.1:${process.env.PORT || "3000"}${BASE_PATH}/api/oauth/metadata/authorization-server`, basePath: false },
        { source: "/.well-known/:kind(oauth-authorization-server|openid-configuration)", destination: "/api/oauth/metadata/authorization-server" },
        { source: "/api/:path*", destination: `http://127.0.0.1:${process.env.PORT || "3000"}${BASE_PATH}/api/:path*`, basePath: false },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [
      {
        source: "/((?!_next/|api/|.*\\..*).*)",
        headers: [{ key: "Cache-Control", value: "no-cache, must-revalidate" }],
      },
    ];
  },
};

export default nextConfig;
