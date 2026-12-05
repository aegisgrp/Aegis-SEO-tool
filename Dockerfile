# Một image dùng chung cho web (Next.js) và worker (job nền, crawl có Playwright)
FROM node:22-bookworm-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
RUN npm ci
# Chromium cho crawler render JavaScript
RUN npx playwright install --with-deps chromium && rm -rf /var/lib/apt/lists/*
# Font Times New Roman cho proposal PDF. Nếu tải không được thì bỏ qua: PDF dùng Liberation Serif (cùng bề rộng chữ).
RUN (sed -i 's/^Components: main$/Components: main contrib/' /etc/apt/sources.list.d/debian.sources   && echo "ttf-mscorefonts-installer msttcorefonts/accepted-mscorefonts-eula select true" | debconf-set-selections   && apt-get update && apt-get install -y --no-install-recommends ttf-mscorefonts-installer fontconfig && fc-cache -f)   || echo "Không cài được font Times New Roman, dùng Liberation Serif"; rm -rf /var/lib/apt/lists/*

COPY . .
RUN npx next build

ENV NODE_ENV=production
EXPOSE 3100
CMD ["npx", "next", "start", "-p", "3100"]
