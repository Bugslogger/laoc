FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS dependencies
WORKDIR /app
COPY . .
RUN npm ci --omit=dev --workspace @calling-internal/server --include-workspace-root=false --ignore-scripts --no-audit --no-fund

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
ENV NODE_ENV=production
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json ./package.json
COPY server ./server
COPY packages/sdk-server ./packages/sdk-server
COPY packages/protocol ./packages/protocol
COPY infrastructure/scripts/healthcheck.js infrastructure/scripts/grant-app-role.js ./infrastructure/scripts/
USER node
EXPOSE 5100 9100
HEALTHCHECK --interval=15s --timeout=5s --retries=3 CMD ["node","infrastructure/scripts/healthcheck.js"]
CMD ["node","server/server.js"]
