# SEO Workbench

Web app SEO nội bộ: audit sức khỏe site, nghiên cứu và gom cụm từ khóa, theo dõi thứ hạng so với KPI cam kết, bắt trend, lập brief và chấm bài, theo dõi backlink, roadmap có bước duyệt, báo cáo tháng cho khách.

Kế hoạch và phân tích: [docs/ke-hoach-build.md](docs/ke-hoach-build.md).

## Chạy trên máy

Cần: Node 22+, Docker Desktop.

```bash
npm install
cp .env.example .env        # điền khóa API nếu có (xem bên dưới)
npm run setup               # chạy Postgres (cổng 5433) và tạo bảng
npm run dev                 # web app: http://localhost:3100
npm run worker:dev          # terminal thứ hai: worker chạy job nền và lịch định kỳ
```

Không có khóa API nào thì app vẫn chạy: audit (crawl, ~60 check, chấm điểm, so sánh lần quét), roadmap, toolbox, nhập từ khóa tay hoặc CSV, gom cụm theo từ ngữ, chấm bài, kiểm link đã đặt, báo cáo.

## Khóa API (file .env)

| Biến | Dùng cho | Bắt buộc |
|---|---|---|
| `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` | Mở rộng từ khóa, volume, độ khó, SERP, đo thứ hạng, backlink, Google Trends | Cho mảng từ khóa và thứ hạng |
| `GOOGLE_SERVICE_ACCOUNT_FILE` | Search Console, GA4 | Cho đo lường |
| `PAGESPEED_API_KEY` | Core Web Vitals | Nên có (không có thường bị giới hạn) |
| `ANTHROPIC_API_KEY` | Brief, giải thích lỗi, chấm trend, tóm tắt báo cáo | Không, có mẫu dự phòng |

Hướng dẫn từng bước có trong app: menu **Kết nối dữ liệu**.

## Cấu trúc

```
db/schema.sql, db/extra/*.sql   schema Postgres (chạy lại an toàn)
src/lib/crawler/                crawler: robots, sitemap, phân tích HTML, render JS (Playwright)
src/lib/checks/                 bộ check (mỗi check một hàm thuần), chấm điểm 7 nhóm có blocker
src/lib/connectors/             DataForSEO, Google, PageSpeed, Claude; mọi lệnh gọi ghi vào api_usage
src/lib/keywords/, content/     logic từ khóa, gom cụm, brief, chấm bài
src/lib/roadmap.ts, kpi.ts      xếp việc 30/60/90, hướng phát triển, KPI Top 5/Top 10
worker/                         hàng đợi job trên Postgres, handler từng module, lịch định kỳ
src/app/(app)/                  giao diện nội bộ
src/app/r/[token]/              báo cáo chỉ đọc gửi khách
```

## Lệnh hữu ích

- `npm test`: test bộ phân tích, robots.txt, chấm điểm.
- `npm run typecheck`
- `npx tsx scripts/sql.ts "select * from jobs order by id desc limit 5"`: xem nhanh dữ liệu.
- `npx tsx scripts/seed-pilot.ts 150`: tạo project pilot và chạy audit 150 trang.
- `npx tsx scripts/screenshot.ts /p/1 /p/1/audit`: chụp màn hình kiểm tra giao diện (cần Playwright).

## Trước khi đưa lên mạng

App hiện chưa có đăng nhập, chỉ dùng trên máy nội bộ. Trước khi deploy (Vercel cho web, VPS cho worker, Neon cho Postgres) cần thêm đăng nhập Google Workspace giới hạn theo domain công ty.

## Triển khai (VPS)

Bản chạy thật ở `https://seo.aegisgrp.co`, trên VPS chung của Aegis, thư mục `/opt/seo-workbench`.

- `docker-compose.prod.yml`: Postgres, web (Next.js) và worker. Web gắn nhãn `caddy` để proxy Caddy có sẵn (`javis-proxy`, mạng `javis-web`) tự cấp HTTPS.
- File `.env` và `service-account.json` chỉ nằm trên VPS, không có trong git. Danh sách biến ở `.env.example`.
- Cập nhật code: `bash scripts/deploy.sh` (đóng gói mã nguồn, gửi lên VPS, build lại web và worker; worker tự chạy migration).
- Đăng nhập: Google (email trong `AUTH_ALLOWED_EMAILS` là quản trị viên cố định, email `@aegisgrp.co` tự vào được) hoặc mật khẩu chung `APP_PASSWORD`. Thêm hoặc chặn người dùng ở trang **Người dùng** trong app.
