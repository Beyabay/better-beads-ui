# syntax=docker/dockerfile:1

ARG NODE_IMAGE=node:24-trixie-slim
ARG RUNTIME_IMAGE=debian:trixie-slim
ARG BD_VERSION=1.4.2

FROM scratch AS bd-amd64
ARG BD_VERSION
ADD --checksum=sha256:14b7d8edd3c45a1799f45bdfdfcf1a57dd85a83ec05432d9bcc8f4eb434d676b \
  https://github.com/gastownhall/beads/releases/download/v${BD_VERSION}/beads_${BD_VERSION}_linux_amd64.tar.gz /bd.tar.gz

FROM scratch AS bd-arm64
ARG BD_VERSION
ADD --checksum=sha256:984bb87255cba294343b22cc2e783531edf2e08842a1eb4b5568313dd80f3318 \
  https://github.com/gastownhall/beads/releases/download/v${BD_VERSION}/beads_${BD_VERSION}_linux_arm64.tar.gz /bd.tar.gz

FROM bd-${TARGETARCH} AS bd-archive

FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS bd
COPY --from=bd-archive /bd.tar.gz /tmp/bd.tar.gz
RUN mkdir /out && tar -xzf /tmp/bd.tar.gz -C /out bd LICENSE

# The browser bundle is the same on every platform, so build it natively once.
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY app app
COPY server server
COPY scripts/build-frontend.js scripts/
RUN npm run build

FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

# Only the node binary is needed to run, so npm and yarn stay out of the image.
FROM ${NODE_IMAGE} AS node

FROM ${RUNTIME_IMAGE}
LABEL org.opencontainers.image.title="Better Beads UI" \
  org.opencontainers.image.source="https://github.com/Beyabay/better-beads-ui" \
  org.opencontainers.image.licenses="MIT"
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates git tini \
  && rm -rf /var/lib/apt/lists/* \
  && git config --system safe.directory '*' \
  && useradd --create-home --uid 1000 node \
  && mkdir /workspace \
  && chown node:node /workspace
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=bd /out/bd /usr/local/bin/bd
COPY --from=bd /out/LICENSE /usr/share/doc/bd/LICENSE
COPY --from=deps /app/node_modules /app/node_modules
COPY --from=build /app/app /app/app
COPY --from=build /app/server /app/server
COPY package.json LICENSE /app/
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /workspace
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --start-interval=2s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/healthz`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "/app/server/index.js"]
