import type { NextConfig } from "next";
import path from "path";

const projectRoot = path.join(__dirname);

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: projectRoot,
  turbopack: { root: projectRoot },
  // puppeteer* are required DYNAMICALLY inside the tech-scan browser fallback, so Next's
  // tracer cannot see them — keep them external and force them into the standalone
  // output, otherwise the fallback silently fails in the container.
  serverExternalPackages: ["@resvg/resvg-js", "sharp", "puppeteer", "puppeteer-core", "puppeteer-extra", "puppeteer-extra-plugin-stealth"],
  outputFileTracingIncludes: {
    "/api/signatures/shine-animation": ["./fonts/**/*"],
    "/api/tech-scan": [
      "./node_modules/puppeteer/**/*",
      "./node_modules/puppeteer-core/**/*",
      "./node_modules/puppeteer-extra/**/*",
      "./node_modules/puppeteer-extra-plugin-stealth/**/*",
      "./node_modules/puppeteer-extra-plugin/**/*",
      "./node_modules/puppeteer-extra-plugin-user-preferences/**/*",
      "./node_modules/puppeteer-extra-plugin-user-data-dir/**/*",
      "./src/lib/techscan/**/*",
    ],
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
