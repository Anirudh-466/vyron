FROM node:24-slim

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3001
ENV SQLITE_PATH=/data/vyron.db
ENV UPLOAD_DIR=/data/uploads

RUN mkdir -p /data/uploads
EXPOSE 3001

CMD ["npm", "start"]
