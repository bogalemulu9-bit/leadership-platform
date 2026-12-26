# Builds the API and the web version of the app into one small image.
FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build -w backend
ENV EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 CI=1
RUN cd frontend && npx expo export --platform web

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=4000 WEB_DIR=/app/web STORAGE_DIR=/app/storage
# argon2 (native) and pdfkit (reads its own data files) are installed here instead of bundled.
RUN npm init -y >/dev/null && npm install --omit=dev --no-audit --no-fund argon2@0.45.3 pdfkit@0.17.2 && npm cache clean --force
COPY --from=build /src/backend/dist ./dist
COPY --from=build /src/backend/assets ./assets
COPY --from=build /src/frontend/dist ./web
RUN mkdir -p /app/storage && chown -R node:node /app
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://localhost:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
