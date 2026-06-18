# Minimal, production-ready image for Cloud Run.
FROM node:20-slim

ENV NODE_ENV=production
WORKDIR /app

# Install only production dependencies first for better layer caching.
COPY package.json package-lock.json* ./
RUN npm install --omit=dev

# Copy application source.
COPY server.js ./
COPY public ./public

# Cloud Run sets PORT (defaults to 8080); the server reads process.env.PORT.
EXPOSE 8080

CMD ["node", "server.js"]
