-- Ai bấm chạy job (email). Trống = lịch tự động. Dùng để quyết định job có được chạy bằng gói đăng ký của chủ tài khoản hay không.
alter table jobs add column if not exists requested_by text;
