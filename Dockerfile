FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev || npm i --omit=dev
COPY config ./config
COPY src ./src
COPY public ./public
EXPOSE 8088
CMD ["npm","start"]
