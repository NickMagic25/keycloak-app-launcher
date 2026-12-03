# syntax=docker/dockerfile:1
FROM --platform=$BUILDPLATFORM node:24.14.1-alpine@sha256:8510330d3eb72c804231a834b1a8ebb55cb3796c3e4431297a24d246b8add4d5 AS build

WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY LICENSE* ./
COPY scripts/ ./scripts/
COPY src/ ./src/
COPY test/ ./test/
COPY config.example.yaml ./
RUN npm test && npm run validate-config -- config.example.yaml && npm run build && npm run build:check

FROM nginx/nginx-unprivileged:1.30.8-alpine@sha256:00dd7b9d89a7683b2681184cbaa9535aa98d93d3a138ddd9ad323a16f000e35c

ARG VERSION=dev
ARG VCS_REF
ARG SOURCE_URL=https://github.com/NickMagic25/keycloak-app-launcher
LABEL org.opencontainers.image.title="Keycloak App Launcher" \
      org.opencontainers.image.description="A static application launcher with Keycloak sign-in and role-based visibility." \
      org.opencontainers.image.source=$SOURCE_URL \
      org.opencontainers.image.licenses="Apache-2.0" \
      org.opencontainers.image.version=$VERSION \
      org.opencontainers.image.revision=$VCS_REF

COPY --chown=101:101 --from=build /build/dist/ /usr/share/nginx/html/
COPY --chown=101:101 config.example.yaml /usr/share/nginx/html/config.yaml
COPY --chown=101:101 nginx.conf /etc/nginx/nginx.conf
COPY LICENSE* NOTICE /usr/share/licenses/keycloak-app-launcher/
COPY --from=build /build/node_modules/yaml/LICENSE /usr/share/licenses/keycloak-app-launcher/LICENSE-yaml.txt

USER 101:101
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1

# The base image's entrypoint rewrites /etc. Invoke nginx directly so a
# read-only root filesystem needs only a writable /tmp mount.
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
