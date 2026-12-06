-- Nhóm so sánh mạng xã hội: kênh của đối thủ cùng ngành, cùng khu vực
alter table social_profiles add column if not exists owner text;      -- tên miền của đối thủ sở hữu kênh (null: kênh của chính thương hiệu)
alter table projects add column if not exists region text;            -- khu vực hoạt động, ví dụ "TP. Hồ Chí Minh"
create index if not exists social_profiles_peer on social_profiles (project_id, is_competitor);
