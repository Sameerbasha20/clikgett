# Admin website: built inside Docker, then served by nginx (which also proxies /api to the backend).
# A fresh clone needs nothing else: `docker compose up -d --build admin`.
# (Live AWS is not built here: deploy-admin.ps1 builds with the live API address and uploads.)

# ---- build
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund --legacy-peer-deps
COPY . .
# The admin calls the API on the same address (/api), proxied by nginx below.
ARG REACT_APP_BASE_URL=/api
ENV CI=false GENERATE_SOURCEMAP=false REACT_APP_BASE_URL=$REACT_APP_BASE_URL BUILD_PATH=build
RUN npx react-scripts build

# ---- serve
FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/build /usr/share/nginx/html
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:3000 || exit 1
CMD ["nginx", "-g", "daemon off;"]
