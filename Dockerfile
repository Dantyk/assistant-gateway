FROM node:20-alpine

# Install openssh-client for SSH connections to routers
RUN apk add --no-cache openssh-client curl

# Security: Create non-root user
RUN addgroup -g 1001 -S nodejs && adduser -S nodejs -u 1001

WORKDIR /app

# Copy dependency files
COPY package.json package-lock.json* ./

# Install dependencies
RUN npm ci --omit=dev || npm i --omit=dev

# Copy application code
COPY config ./config
COPY prompts ./prompts
COPY src ./src
COPY public ./public

# Create data directory for runtime files (logs, databases) and set ownership
RUN mkdir -p /app/data && chown -R nodejs:nodejs /app

# Security: Switch to non-root user
USER nodejs

# Expose server port
EXPOSE 7777

# Healthcheck: Verify server responds within 30s
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD curl -f http://localhost:7777/health || exit 1

# Start server
CMD ["node", "src/server.mjs"]
