FROM node:22-slim
WORKDIR /app
COPY package.json server.js ./
COPY src ./src
COPY public ./public
COPY seed ./seed
ENV NODE_ENV=production PORT=3000 DB_PATH=/data/skeleton.db NODE_NO_WARNINGS=1
# Pre-create the data dir owned by the unprivileged user; named volumes inherit this ownership.
RUN mkdir -p /data && chown node:node /data
VOLUME /data
EXPOSE 3000
USER node
CMD ["node", "server.js"]
