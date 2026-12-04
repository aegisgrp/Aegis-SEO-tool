-- Gắn GA4 mới: Measurement ID và kết quả kiểm tra mã trên website
alter table projects add column if not exists ga4_measurement_id text;
alter table projects add column if not exists ga4_tag_check jsonb;
