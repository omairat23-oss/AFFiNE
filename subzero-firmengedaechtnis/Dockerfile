FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/daten PORT=3000
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY public ./public
COPY seed ./seed
COPY scripts ./scripts
RUN mkdir -p /daten && chown -R node:node /daten
USER node
VOLUME /daten
EXPOSE 3000
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/api/status || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
