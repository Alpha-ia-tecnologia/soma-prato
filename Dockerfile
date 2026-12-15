FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORTA=3000 HOST=0.0.0.0 ARQUIVOS=/app/dados/arquivos
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY server ./server
COPY shared ./shared
COPY scripts ./scripts
RUN mkdir -p /app/dados/arquivos && chown -R node:node /app/dados
USER node
EXPOSE 3000
VOLUME /app/dados
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORTA}/api/saude || exit 1
CMD ["node", "server/main.ts"]
