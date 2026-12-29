FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS base
ENV CI=true NUXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Nothing of pnpm runs before each of its packages has the checksum the lock file names.
RUN npm install --prefix /opt/pnpm --ignore-scripts --no-fund --no-audit \
    "$(node --print 'require("./package.json").packageManager')" \
  && node --eval ' \
    const known = fs.readFileSync("pnpm-lock.yaml", "utf8"); \
    const { "": _, ...packages } = require("/opt/pnpm/package-lock.json").packages; \
    for (const [path, { version, integrity }] of Object.entries(packages)) { \
      const name = `${path.split("node_modules/").at(-1)}@${version}`; \
      const key = name.startsWith("@") ? `\x27${name}\x27` : name; \
      if (!known.includes(`\n  ${key}:\n    resolution: {integrity: ${integrity}}`)) \
        throw new Error(`Unknown checksum: ${name}`); \
    }' \
  && npm rebuild --prefix /opt/pnpm \
  && ln -s /opt/pnpm/node_modules/.bin/pnpm /usr/local/bin/pnpm

FROM base AS build
RUN pnpm fetch
COPY . .
RUN pnpm install --frozen-lockfile --offline
RUN pnpm --recursive build
RUN mkdir /media-data /web-files /picture-socket /backup-exchange /status

# Leads what browser tests have run back to the source. No part of the delivered image. Built in the
# same place, because the build puts its path into the scripts.
FROM build AS mapped
ENV ZUKUMI_SOURCE_MAPS=1
RUN pnpm --filter @zukumi/web build

FROM scratch AS source-maps
COPY --from=mapped /app/apps/web/.output/public /

FROM base AS dependencies
COPY apps/server/package.json apps/server/
RUN pnpm install --frozen-lockfile --prod --filter @zukumi/server

# No shell, no package manager, no root.
FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661
ENV NODE_ENV=production NODE_OPTIONS=--enable-source-maps HOST=0.0.0.0
WORKDIR /app
COPY --from=dependencies /app/node_modules node_modules
COPY --from=dependencies /app/apps/server/node_modules apps/server/node_modules
COPY --from=build /app/LICENSE /app/NOTICE /app/THIRD_PARTY_NOTICES.md ./
COPY --from=build /app/apps/server/package.json apps/server/
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/server/content apps/server/content
COPY --from=build /app/apps/web/.output/public apps/web/.output/public
# A new volume takes over the owner of its directory.
COPY --from=build --chown=nonroot:nonroot /media-data /media-data
COPY --from=build --chown=nonroot:nonroot /web-files /web-files
COPY --from=build --chown=nonroot:nonroot /picture-socket /picture-socket
COPY --from=build --chown=nonroot:nonroot /backup-exchange /backup-exchange
COPY --from=build --chown=nonroot:nonroot /status /status
EXPOSE 3000
CMD ["apps/server/dist/main.js"]
