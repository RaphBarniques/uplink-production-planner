FROM --platform=$BUILDPLATFORM node:24-bookworm AS builder
WORKDIR /app
COPY package.json package-lock.json ./
COPY patches ./patches
RUN npm ci --legacy-peer-deps
COPY . .
RUN FALLBACK_TYPES_URL=off npm run build && tar --exclude=node_modules --exclude=dist --exclude=.git --exclude=.openai --exclude=production-source.tar.gz -czf dist/production-source.tar.gz .
FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY server ./server
COPY --from=builder /app/server/crew-engine.generated.mjs ./server/crew-engine.generated.mjs
COPY drizzle ./drizzle
RUN mkdir -p /data && chown node:node /data
USER node
ENV PORT=8080 UPLINK_DB=/data/projects.sqlite UPLINK_STATIC=/app/dist
EXPOSE 8080
CMD ["node","server/selfhost.mjs"]
