FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production DATABASE_FILE=/data/buildershub.sqlite
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY public ./public
# Mount a persistent disk at /data, or everything is lost on each deploy.
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 3000
CMD ["node", "server/index.js"]
