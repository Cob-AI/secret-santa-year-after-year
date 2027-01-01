FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
WORKDIR /app
COPY package.json ./
RUN mkdir /data /backups && chown node:node /data /backups
COPY lib/ lib/
COPY public/ public/
COPY scripts/ scripts/
COPY client/ client/
COPY server.mjs recover.mjs ./
ENV NODE_ENV=production SANTA_CONTAINER=1 SANTA_DATA=/data
USER node
CMD ["node","server.mjs"]
