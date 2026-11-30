FROM node:22-slim
WORKDIR /app
COPY package.json server.js ./
COPY src ./src
COPY public ./public
COPY seed ./seed
ENV NODE_ENV=production PORT=3000 DB_PATH=/data/skeleton.db NODE_NO_WARNINGS=1
VOLUME /data
EXPOSE 3000
USER node
CMD ["node", "server.js"]
