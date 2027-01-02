FROM debian:bookworm-slim AS server-build
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates clang lld && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL https://blood-lang.org/install.sh | sh
ENV PATH="/root/.blood/bin:${PATH}"
WORKDIR /src
COPY VERSION VERSION
COPY apps/server apps/server
RUN cd apps/server && blood build --release -o /slopstack
RUN /slopstack openapi export

FROM node:24-alpine AS web-build
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/react/package.json packages/react/package.json
COPY packages/ui/package.json packages/ui/package.json
COPY packages/pocketbase/package.json packages/pocketbase/package.json
RUN corepack enable && pnpm install --frozen-lockfile --ignore-scripts && pnpm rebuild esbuild
COPY apps/web apps/web
COPY packages packages
COPY --from=server-build /src/openapi/openapi.json openapi/openapi.json
RUN pnpm --filter @slopstack/core build && pnpm --filter @slopstack/ui build && pnpm --filter @slopstack/react build && pnpm --filter @slopstack/pocketbase build
RUN pnpm --filter @slopstack/web generate:client
RUN pnpm --filter @slopstack/web build

FROM debian:bookworm-slim
RUN useradd -r -s /usr/sbin/nologin slopstack
WORKDIR /app
ENV SLOPSTACK_PUBLIC_DIR=/app/public
COPY --from=server-build /slopstack /app/slopstack
COPY VERSION /app/VERSION
COPY --from=web-build /src/apps/web/dist /app/public
RUN mkdir -p /app/pb_data && chown -R slopstack:slopstack /app
USER slopstack
VOLUME ["/app/pb_data"]
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=3s CMD curl -fsS http://127.0.0.1:8090/api/health || exit 1
CMD ["/app/slopstack", "serve"]
