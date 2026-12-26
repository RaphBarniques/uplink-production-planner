# Build stage
FROM node:lts-bookworm AS builder
WORKDIR /app
COPY package.json package-lock.json ./
COPY patches ./patches
RUN npm ci --legacy-peer-deps
COPY . .
RUN npm run build && tar --exclude=node_modules --exclude=dist --exclude=.git --exclude=production-source.tar.gz -czf dist/production-source.tar.gz .

# Production stage
FROM nginx:bookworm
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
