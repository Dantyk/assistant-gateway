FROM node:20-alpine

# Install openssh-client for SSH connections to routers
RUN apk add --no-cache openssh-client

WORKDIR /app

# Copy dependency files
COPY package.json package-lock.json* ./

# Install dependencies
RUN npm ci --omit=dev || npm i --omit=dev

# Copy application code
COPY assistant.config.yaml ./
COPY prompts ./prompts
COPY instances ./instances
COPY src ./src
COPY public ./public

# Create data directory for runtime files (logs, databases)
RUN mkdir -p /app/data

# Expose server port
EXPOSE 7777

# Start server
CMD ["node", "src/server.mjs"]
