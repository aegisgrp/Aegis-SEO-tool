# Một image dùng chung cho web (Next.js) và worker (job nền, crawl có Playwright)
FROM node:22-bookworm-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
RUN npm ci
# Chromium cho crawler render JavaScript
RUN npx playwright install --with-deps chromium && rm -rf /var/lib/apt/lists/*

COPY . .
RUN npx next build

ENV NODE_ENV=production
EXPOSE 3100
CMD ["npx", "next", "start", "-p", "3100"]
