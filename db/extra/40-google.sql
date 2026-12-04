-- Trạng thái kết nối Google từng project: mã xác minh Search Console đang chờ, lần kiểm tra gần nhất
alter table projects add column if not exists google_verify jsonb;
alter table projects add column if not exists google_checked_at timestamptz;
