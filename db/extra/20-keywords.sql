-- Module Từ khóa: đánh dấu trang đích do người dùng nhập tay (không bị dò tự động ghi đè)
alter table clusters add column if not exists landing_manual boolean not null default false;
create index if not exists keywords_project_status on keywords (project_id, status);
create index if not exists keywords_cluster on keywords (cluster_id);
