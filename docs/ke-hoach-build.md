# SEO Workbench: phân tích bản kế hoạch và kế hoạch build

Ngày 04/12/2026. Dựa trên tài liệu "Kế hoạch và luồng web app SEO nội bộ" (02/12/2026).

## 1. Kết luận nhanh

Bản kế hoạch dùng được để bắt đầu build. Phạm vi rõ, có cổng kiểm tra, và đúng hướng "mua dữ liệu, tự xây quy trình". Trước khi viết code cần sửa 6 điểm:

1. **Công thức điểm sức khỏe phạt quá nhẹ lỗi chí mạng.** Trang chủ bị `noindex` (1/200 trang) chỉ trừ khoảng 0,03 điểm. Cần thêm "lỗi chặn" để giới hạn điểm, và tính tỷ lệ trang theo giá trị trang (mục 3.1).
2. **Roadmap mãi tuần 11 mới làm, nhưng cả workflow phụ thuộc vào nó.** Bước 4 là cổng duyệt bắt buộc, và Audit "đẩy lỗi sang Roadmap" ngay từ tuần 4. Nên làm bản Roadmap tối giản trong giai đoạn 1.
3. **Chưa có thứ hạng gốc (baseline).** KPI cam kết tính theo mốc tháng 4, 6, 8, nên phải chụp thứ hạng ngày bắt đầu hợp đồng. Rank Tracker để tuần 5 đến 7 là muộn. Nên cho nhập bộ từ khóa bằng CSV và đo baseline từ tuần 3 đến 4, chi phí khoảng 0,5 USD.
4. **Cổng 1 chưa đo được.** "Audit khớp kiểm tra tay" cần một bản audit tay của site pilot làm từ tuần 0, kèm ngưỡng rõ (mục 4).
5. **12 tuần là lạc quan.** Muốn giữ 12 tuần thì phải cắt 2 thứ: không tự xây editor soạn bài (chấm bài từ Google Docs hoặc HTML dán vào), và Toolbox chỉ dùng lại bộ check của Audit. Nếu không cắt, tính 14 đến 16 tuần.
6. **Chưa có chỗ nào ghi lại chi phí API.** Bản kế hoạch có nhắc "hạn mức theo project", nhưng muốn áp hạn mức thì phải có bảng ghi chi phí từng lần gọi từ ngày đầu.

## 2. Những điểm tốt nên giữ

- Mỗi khách là một project, mọi module dùng chung dữ liệu. Đây là lợi thế thật so với Semrush.
- Luật quyết định điểm, AI chỉ diễn giải. Cách này kiểm chứng được và giải thích được cho khách.
- Crawl và gọi API chạy ở worker nền, giao diện chỉ đọc dữ liệu đã lưu.
- Mỗi giai đoạn kết thúc bằng một cổng kiểm tra trên khách thật, và Cổng 1 là điểm dừng hợp lý nếu không hơn Semrush.
- Bắt buộc chuyên gia duyệt nội dung pháp lý, thuế.

## 3. Các điểm cần sửa trong thiết kế

### 3.1 Công thức điểm sức khỏe

Công thức hiện tại (viết lại cho rõ):

```
Điểm nhóm = 100 × (1 − Σ(hệ số_i × tỷ lệ trang lỗi_i) ÷ Σ hệ số_i)
```

Ba vấn đề:

| Vấn đề | Ví dụ | Sửa |
|---|---|---|
| Lỗi nặng trên ít trang gần như không bị phạt | Trang chủ `noindex`, robots.txt chặn Googlebot | Thêm cờ **blocker** cho khoảng 8 check (site chặn bot, trang chủ noindex, không HTTPS, sitemap trả 404, canonical toàn site trỏ sai...). Có blocker thì điểm nhóm tối đa 40, điểm tổng tối đa 60 |
| Mọi trang có trọng lượng như nhau | Lỗi ở trang dịch vụ chính so với lỗi ở trang tag | Tính tỷ lệ theo **giá trị trang**: trang chủ, trang dịch vụ, trang gắn từ khóa ưu tiên có hệ số 3; bài viết hệ số 1; trang phân trang, tag hệ số 0,5. Dùng chung với công thức "tác động" ở phần roadmap |
| Càng thêm check thì mỗi check càng nhẹ | Nhóm có 20 check thì một lỗi Error trên toàn site chỉ trừ khoảng 6 điểm | Chấp nhận được nếu có blocker. Hiệu chỉnh hệ số sau khi chạy 3 site ở Cổng 1 |

Nhóm thiếu dữ liệu: chia lại trọng số cho các nhóm còn lại, và hiển thị "độ phủ chấm điểm" (ví dụ 80%: chưa chấm Đo lường) cạnh điểm tổng.

### 3.2 Checklist nội dung

- Mật độ từ khóa 1 đến 3% và title 55 đến 65 ký tự chỉ nên là **Warning**, không phải Error. Title nên đo theo độ rộng pixel (khoảng 580 px) để tránh sai với tiếng Việt có dấu.
- **Tiếng Việt phải chuẩn hóa Unicode về NFC** trước khi so khớp từ khóa. Cùng chữ "thành lập" có thể ở dạng dựng sẵn hoặc tổ hợp, nếu không chuẩn hóa thì đếm mật độ sai.
- Độ dễ đọc: công thức Flesch không dùng được cho tiếng Việt. Với tiếng Việt chỉ đo độ dài câu và độ dài đoạn.

### 3.3 Kết nối Search Console và GA4

Không làm luồng OAuth cho khách. Tạo một **service account** của công ty, rồi khách thêm email service account vào Search Console (quyền Restricted) và GA4 (Viewer). Lợi ích:
- Không phải xin Google xét duyệt ứng dụng OAuth cho scope nhạy cảm.
- Không lo token hết hạn khi nhân viên nghỉ việc.
- Đưa bước này vào checklist nhận khách, kèm hướng dẫn 1 trang.

### 3.4 Crawler

- Mặc định crawl bằng HTTP thuần (Crawlee CheerioCrawler), nhanh và rẻ. Chỉ render JavaScript (PlaywrightCrawler) khi site cần: tự phát hiện bằng cách so số link và nội dung giữa bản thô và bản render trên 5 trang mẫu.
- Giới hạn mặc định 2 request mỗi giây và 500 trang, có user-agent riêng kèm trang giải thích.

### 3.5 Thứ tự module

Roadmap là cổng duyệt của workflow, nên phải có từ giai đoạn 1 ở dạng tối giản: lỗi thành đầu việc (tác động, công sức, trạng thái, người duyệt). Phần kế hoạch 30/60/90 và luật chọn hướng phát triển để giai đoạn 4.

## 4. Kiến trúc kỹ thuật

### Stack

| Lớp | Chọn | Lý do |
|---|---|---|
| Web | Next.js (App Router, TypeScript) trên Vercel Pro | Bản Hobby không cho dùng thương mại |
| Đăng nhập | Auth.js với Google, chỉ cho domain công ty | Đúng đề xuất "chỉ team nội bộ" |
| Database | Postgres trên Neon, ORM Drizzle | Có thể tạo nhánh DB cho môi trường thử |
| Hàng đợi và lịch | pg-boss (chạy ngay trên Postgres) | Không cần thêm Redis |
| Worker | Node.js, Crawlee, Playwright, đóng Docker, chạy trên một VPS (Hetzner hoặc Railway) | Một lần crawl kéo dài hàng chục phút, không chạy được trên serverless |
| Lưu HTML | Cloudflare R2 hoặc Vercel Blob | Rẻ, nén gzip |
| PDF | Playwright in trang báo cáo ra PDF (chạy ở worker) | Một mẫu dùng cho cả web và PDF |
| AI | Claude API: `claude-opus-5-5` | Bulk phân loại trend có thể chuyển sang `claude-haiku-5-5` nếu muốn giảm chi phí |

### Cấu trúc mã nguồn (monorepo pnpm)

```
apps/
  web/           Next.js: giao diện, API route đọc dữ liệu, trang báo cáo chia sẻ
  worker/        tiêu thụ job: crawl, gọi API, chấm điểm, sinh PDF, lịch
packages/
  db/            schema Drizzle, migration
  checks/        bộ check: hàm thuần, mỗi check một file, kèm metadata
  scoring/       điểm nhóm, điểm tổng, blocker, tác động, xếp việc
  connectors/    dataforseo, gsc, ga4, pagespeed, trends; mỗi cái ghi chi phí vào api_usage
  ai/            prompt và lời gọi Claude, cache giải thích theo loại lỗi
```

**Quyết định quan trọng nhất về code: mỗi check là một hàm thuần**, nhận dữ liệu trang hoặc đồ thị site và trả về danh sách lỗi. Metadata của mỗi check gồm: mã, nhóm (1 trong 7), mức, blocker hay không, phạm vi trang hay site, công sức S/M/L, nguồn dữ liệu cần. Nhờ vậy:
- Mỗi check test được độc lập bằng HTML mẫu.
- Toolbox ("kiểm 1 URL") chỉ là chạy bộ check trên 1 trang, gần như không tốn công.
- Content Studio chấm bài bằng chính các check on-page này.

### Bảng dữ liệu chính

| Nhóm | Bảng |
|---|---|
| Nền | `users`, `projects` (domain, quốc gia, ngôn ngữ, thiết bị, mã địa điểm), `competitors`, `connections`, `kpi_targets` (tháng, % Top 5, % Top 10) |
| Audit | `crawl_runs`, `pages`, `links`, `issues` (run, check, page, chi tiết), `scores` (run, nhóm, điểm, độ phủ) |
| Từ khóa và thứ hạng | `keywords`, `keyword_metrics`, `clusters`, `landing_pages`, `rank_checks` (ngày, vị trí, URL, có AI Overview), `gsc_daily`, `ga4_daily` |
| Công việc | `tasks` (nguồn, tác động, công sức, chặng 30/60/90, trạng thái, người duyệt) |
| Nội dung | `briefs`, `articles`, `article_scores`, `trend_items` |
| Báo cáo | `reports`, `report_shares` (token chỉ đọc, ngày hết hạn) |
| Vận hành | `api_usage` (project, nhà cung cấp, số lượt, chi phí USD, thời điểm), `ai_cache` |

Thị trường (quốc gia, ngôn ngữ) nằm trong project ngay từ đầu, kể cả khi giao diện mặc định là Việt Nam. Thêm sau sẽ tốn công hơn nhiều.

## 5. Kế hoạch build theo tuần

Giả định 1 đến 2 người làm cùng Claude Code. Mỗi tuần kết thúc bằng một bản deploy chạy được.

### Tuần 0: chuẩn bị (làm song song với việc duyệt quyết định)

- [ ] Chốt 5 quyết định và 6 câu hỏi mở (mục 7 có đề xuất mặc định)
- [ ] Mở tài khoản DataForSEO, nạp 50 USD
- [ ] Nộp đơn Google Trends API alpha
- [ ] Tạo Google Cloud project, service account, bật PageSpeed, Search Console, GA4 Data API
- [ ] Xin quyền Search Console cho integritasvulegal.com
- [ ] **Audit tay site pilot** bằng checklist 60 mục, lưu thành bảng tính. Đây là chuẩn để chấm Cổng 1
- [ ] Tạo repo, Vercel project, Neon DB, VPS cho worker

### Giai đoạn 1: Audit (tuần 1 đến 4)

| Tuần | Việc | Xong khi |
|---|---|---|
| 1 | Monorepo, đăng nhập Google, CRUD project, schema DB, pg-boss, worker deploy được. Crawler HTTP: đọc robots.txt, sitemap, hàng đợi URL, lưu trang, link, header | Crawl hết site pilot, thấy danh sách trang trong UI |
| 2 | Khoảng 35 check cấp trang (lập chỉ mục, on-page, ảnh, schema, hreflang). Khoảng 10 check cấp site (trùng lặp, mồ côi, độ sâu click, chuỗi redirect, link hỏng). Test từng check bằng HTML mẫu | Chạy được 45 check trên site pilot |
| 3 | Chấm điểm 7 nhóm có blocker và giá trị trang. Gọi PageSpeed cho trang mẫu. Đối chiếu index với Search Console. UI: điểm tổng, điểm nhóm, lỗi theo mức, danh sách trang dính lỗi. **Nhập bộ từ khóa CSV, đo thứ hạng baseline** | Có điểm và màn hình lỗi; có snapshot thứ hạng ngày 0 |
| 4 | So sánh 2 lần quét (lỗi mới, lỗi đã sửa). AI giải thích theo **loại lỗi** (cache, không gọi lại theo từng trang). Lỗi thành đầu việc (Roadmap tối giản). Xuất CSV, PDF. Lịch quét tuần. Chế độ render JS. Đủ khoảng 60 check | **Cổng 1** |

**Cổng 1 đạt khi:** tool bắt được ít nhất 90% lỗi trong bản audit tay; dưới 10% lỗi báo sai; điểm chạy trên 3 site có thứ tự hợp lý so với Semrush (không cần cùng số); một người không viết code tự chạy được audit mới. Nếu không hơn việc dùng Semrush kèm bảng tính thì dừng ở đây.

### Giai đoạn 2: Từ khóa và thứ hạng (tuần 5 đến 7)

| Tuần | Việc |
|---|---|
| 5 | Kết nối DataForSEO Labs và Keywords Data. Thu seed từ 4 nguồn, mở rộng, lấy volume, độ khó, CPC, xu hướng theo thị trường. Gắn intent và 4 giai đoạn hành trình (luật trước, AI hỗ trợ ca mơ hồ) |
| 6 | Gom cụm theo độ trùng top 10 SERP (lấy SERP ở hàng chờ thường). Gán loại trang đích, đánh dấu trang đã có hay cần tạo. Màn hình lead duyệt bộ từ khóa |
| 7 | Rank Tracker đo tuần (nhóm ưu tiên đo ngày). Ghép Search Console và GA4. Bảng KPI: % Top 5, % Top 10 so với mốc. Cảnh báo tụt hạng, mất index, điểm giảm. Gắn bộ từ khóa với giá trị trang trong Audit |

**Cổng 2:** có bộ từ khóa thật đã duyệt cho một khách (khoảng 200 từ, 6 cụm), và bảng KPI chạy 2 tuần liền không lỗi.

### Giai đoạn 3: Nội dung và trend (tuần 8 đến 10)

| Tuần | Việc |
|---|---|
| 8 | Brief từ top 10 SERP: crawl nội dung đối thủ bằng crawler sẵn có, Claude tổng hợp dàn ý, câu hỏi, góc còn trống, title, heading, link nội bộ gợi ý. Luồng duyệt brief |
| 9 | Chấm bài: **lấy bài từ link Google Docs hoặc HTML dán vào**, không tự xây editor. Chấm bằng các check on-page có sẵn cộng checklist nội dung. Cảnh báo trùng chủ đề. Trạng thái: nháp, chờ chuyên gia, đã duyệt, đã đăng. URL đã đăng tự vào Rank Tracker |
| 10 | Trend Radar: truy vấn mới trong Search Console 28 ngày (chạy được ngay), nguồn trend (Google Trends API nếu đã được duyệt, nếu chưa thì endpoint Trends của DataForSEO). Claude chấm mức liên quan, người phụ trách giữ hoặc bỏ. Bản tin tuần |

**Cổng 3:** 5 bài đi hết luồng duyệt, có chuyên gia đứng tên.

### Giai đoạn 4: Roadmap đầy đủ và báo cáo (tuần 11 đến 12)

| Tuần | Việc |
|---|---|
| 11 | Roadmap: gom việc từ Audit, khoảng trống từ khóa, trang tụt hạng; xếp theo tác động ÷ công sức; chặng 30/60/90; luật chọn hướng phát triển theo nhóm điểm thấp nhất. Report Builder: mẫu báo cáo tháng, logo khách, link chỉ đọc, PDF, Claude viết đoạn tóm tắt |
| 12 | Authority bản cơ bản (tên miền trỏ về, link mới và mất, kiểm link sau khi đăng). Toolbox (dùng lại bộ check cho 1 URL, xem trước SERP, kiểm schema, robots, redirect). Sửa lỗi, viết hướng dẫn dùng |

**Cổng 4:** báo cáo tháng đầu tiên gửi được cho khách.

### Dự phòng

Thêm 2 tuần dự phòng sau tuần 12. Nếu chậm thì cắt theo thứ tự: Authority, Toolbox, bản tin Trend, PDF (giữ link chỉ đọc).

## 6. Chi phí vận hành ước tính

Giá tham khảo tháng 12/2026. Giá DataForSEO đã tăng từ 01/07/2026, cần kiểm lại trong tài khoản.

### Hạ tầng (cố định, không phụ thuộc số khách)

| Hạng mục | Ước tính mỗi tháng |
|---|---|
| Vercel Pro | 20 USD mỗi thành viên |
| Neon Postgres | 0 đến 20 USD |
| VPS worker (4 vCPU, 8 GB RAM) | 10 đến 25 USD |
| Lưu HTML (R2) | dưới 5 USD |
| **Cộng (1 đến 2 người)** | **khoảng 35 đến 90 USD** |

### Theo từng khách (khoảng 200 từ khóa)

| Hạng mục | Cách tính | Mỗi tháng |
|---|---|---|
| Đo thứ hạng tuần | khoảng 800 SERP × 0,6 USD/1.000 | khoảng 0,5 USD |
| Đo ngày cho 50 từ ưu tiên | khoảng 1.500 SERP | khoảng 0,9 USD |
| Nghiên cứu từ khóa ban đầu | mở rộng, số liệu, SERP để gom cụm 1.000 từ | 5 đến 15 USD, **một lần** |
| Backlink | kiểm tra tóm tắt hằng tháng | 1 đến 5 USD |
| Claude: brief | khoảng 12 brief × (30k token vào, 4k ra) với Opus 5.5 (4 USD/20 USD mỗi triệu token) | khoảng 2,5 USD |
| Claude: chấm trend | khoảng 800 truy vấn mỗi tháng | khoảng 2,5 USD (dưới 0,1 USD nếu dùng Haiku 5.5) |
| Claude: giải thích lỗi, tóm tắt báo cáo | cache theo loại lỗi nên gần như chỉ trả một lần | dưới 1 USD |
| **Cộng mỗi khách** | | **khoảng 6 đến 13 USD**, tháng đầu thêm 5 đến 15 USD |

Với 10 khách chạy song song, tổng khoảng 100 đến 200 USD mỗi tháng. Rẻ hơn nhiều so với một gói Semrush hoặc Ahrefs nhiều người dùng. Chi phí lớn nhất là công người build, không phải API.

Kiểm soát chi phí: mọi connector ghi vào `api_usage`; mỗi project có hạn mức tháng; vượt 80% thì cảnh báo, vượt 100% thì dừng các job không bắt buộc.

## 7. Đề xuất cho 5 quyết định và 6 câu hỏi mở

Để không phải chờ, đây là mặc định tôi đề xuất. Bạn chỉ cần sửa những chỗ không đồng ý.

| # | Quyết định | Đề xuất |
|---|---|---|
| 1 | Thứ tự xây | Audit trước như tài liệu, **cộng thêm** nhập CSV từ khóa và đo baseline từ tuần 3 |
| 2 | Nguồn dữ liệu | DataForSEO |
| 3 | Người dùng | Chỉ team nội bộ; khách nhận link chỉ đọc có hạn |
| 4 | Vai trò AI | Brief, dàn ý, chấm, gợi ý; không viết bài đầy đủ |
| 5 | Pilot | integritasvulegal.com cho Audit; VietCham cho Từ khóa và Thứ hạng nếu hợp đồng đã chạy, vì cần baseline sớm |

| Câu hỏi mở | Mặc định đề xuất | Ảnh hưởng tới build |
|---|---|---|
| Ai dùng, bao nhiêu người | 2 vai trò: lead (duyệt) và thành viên | Phân quyền đơn giản, làm ở tuần 1 |
| Bao nhiêu khách song song trong 6 tháng | Thiết kế cho 20 | 1 VPS worker là đủ |
| Khách có đăng nhập không | Không, chỉ link | Không cần hệ thống tài khoản khách |
| Thị trường mặc định | Đa thị trường trong dữ liệu, giao diện mặc định Việt Nam | Không tốn thêm nếu làm từ đầu |
| Ngân sách API | 200 USD/tháng giai đoạn đầu | Đặt hạn mức mặc định 20 USD/project |
| Thương hiệu | Cần bạn quyết | Chỉ ảnh hưởng mẫu báo cáo ở tuần 11; không chặn việc build |

## 8. Việc làm ngay tuần này

1. Duyệt hoặc sửa bảng mục 7.
2. Mở DataForSEO, nộp đơn Trends alpha, tạo service account Google.
3. Xin quyền Search Console site pilot.
4. Làm bản audit tay site pilot (khoảng nửa ngày).
5. Khởi tạo repo theo cấu trúc mục 4, rồi bắt đầu tuần 1.
