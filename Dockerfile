FROM node:24-slim AS deps
WORKDIR /app
ENV PUPPETEER_SKIP_DOWNLOAD=true
COPY package.json package-lock.json* ./
RUN npm ci

FROM node:24-slim AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
ENV PUPPETEER_SKIP_DOWNLOAD=true
ARG NEXT_PUBLIC_GOOGLE_CLIENT_ID
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_MICROSOFT_CLIENT_ID
ENV NEXT_PUBLIC_GOOGLE_CLIENT_ID=$NEXT_PUBLIC_GOOGLE_CLIENT_ID
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
ENV NEXT_PUBLIC_MICROSOFT_CLIENT_ID=$NEXT_PUBLIC_MICROSOFT_CLIENT_ID
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build
# The mail relay ships as one self-contained file.
#
# It runs as its OWN process, not through the Next server — the load balancer in front of
# the web tier speaks HTTP and cannot carry raw SMTP or IMAP, and the relay holds
# long-lived connections that a request-scoped server would recycle. Bundling it here
# rather than copying sources is what lets the runner stage stay on Next's standalone
# output, which deliberately excludes src/ and scripts/.
RUN npx esbuild scripts/mail-relay.ts --bundle --platform=node --target=node24 \
      --format=cjs --outfile=relay.cjs --tsconfig=tsconfig.json
RUN npx esbuild scripts/search-service.ts --bundle --platform=node --target=node24 \
      --format=cjs --outfile=search.cjs --tsconfig=tsconfig.json --external:usearch

FROM node:24-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
# Chromium for the tech-scan browser fallback (bot-protected sites). Using the distro
# package instead of puppeteer's bundled download keeps the image far smaller and pulls
# the shared libraries in as apt dependencies.
RUN apt-get update && apt-get install -y --no-install-recommends \
      chromium fonts-liberation ca-certificates \
    && rm -rf /var/lib/apt/lists/*
ENV PUPPETEER_SKIP_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
# Install the puppeteer packages into their own tree and expose it via NODE_PATH. Next's
# tracer cannot follow the dynamic requires in the scan engine, and hand-listing them
# missed transitive deps (puppeteer-extra needs is-plain-object, merge-deep, ...), so let
# npm resolve the full closure instead of enumerating it.
RUN npm install --prefix /opt/pptr --omit=dev --no-audit --no-fund --no-package-lock \
      puppeteer@^24 puppeteer-extra@^3.3.6 puppeteer-extra-plugin-stealth@^2.11.2 \
    && npm cache clean --force
RUN npm install --prefix /opt/search --omit=dev --no-audit --no-fund --no-package-lock usearch@2.26.5 \
    && npm cache clean --force
ENV NODE_PATH=/opt/pptr/node_modules:/opt/search/node_modules
# -m: Chrome needs a writable HOME for its profile, otherwise the process dies at launch
# with a bare "Failed to launch the browser process: Code: null".
RUN groupadd -g 1001 nodejs && useradd -u 1001 -g nodejs -m nextjs
ENV HOME=/home/nextjs
RUN mkdir -p /search-data && chown nextjs:nodejs /search-data
COPY --from=builder /app/public ./public
COPY --from=builder /app/fonts ./fonts
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --chown=nextjs:nodejs server-cluster.js ./
COPY --from=builder --chown=nextjs:nodejs /app/relay.cjs ./
COPY --from=builder --chown=nextjs:nodejs /app/search.cjs ./
USER nextjs
EXPOSE 3000
CMD ["node", "server-cluster.js"]
