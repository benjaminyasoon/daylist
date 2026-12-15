FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN --mount=type=secret,id=npm_ca \
    if [ -f /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
    npm ci
COPY . .
RUN npm run build && npm prune --omit=dev --offline

FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=3000 DAYLIST_DB=/app/data/daylist.sqlite
WORKDIR /app
RUN install -d -o node -g node /app/data
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json /app/server.ts /app/model.ts /app/jira.ts ./
COPY --from=build --chown=node:node /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "--experimental-strip-types", "server.ts"]
