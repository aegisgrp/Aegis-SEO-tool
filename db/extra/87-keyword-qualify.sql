-- Lọc từ khóa theo dịch vụ của khách (AI chấm từng từ khóa).
-- Dịch vụ chính của khách: { business, items: [{ name, url, seeds[] }], source: "ai" | "manual", at }
alter table projects add column if not exists services jsonb;

alter table keywords add column if not exists service text;          -- tên dịch vụ khớp (trong projects.services)
alter table keywords add column if not exists fit text;              -- core: đúng dịch vụ | adjacent: gần, viết bài được | off: không liên quan
alter table keywords add column if not exists buyer text;            -- hire: muốn thuê/mua | compare: so sánh, hỏi giá | research: tìm hiểu thủ tục | info: thông tin chung, tự làm
alter table keywords add column if not exists usage text;            -- ads | page | blog | skip
alter table keywords add column if not exists qualify_note text;
alter table keywords add column if not exists qualified_at timestamptz;
create index if not exists keywords_usage_idx on keywords (project_id, usage);
