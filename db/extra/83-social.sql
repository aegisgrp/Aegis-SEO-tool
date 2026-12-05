-- Thương hiệu và mạng xã hội
create table if not exists social_profiles (
  id serial primary key,
  project_id int not null references projects(id) on delete cascade,
  platform text not null,                     -- facebook | instagram | tiktok | youtube | linkedin | zalo | gmaps
  url text not null,
  handle text,
  status text not null default 'suggested',   -- suggested | confirmed | rejected
  found_via text,                             -- website | manual
  seen_pages int not null default 0,          -- số trang của website có link tới kênh này
  is_competitor boolean not null default false,
  manual jsonb not null default '{}',         -- số liệu nhập tay, luôn được ưu tiên hơn số tự động
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, platform, url)
);

create table if not exists brand_scans (
  id serial primary key,
  project_id int not null references projects(id) on delete cascade,
  status text not null default 'queued',      -- queued | done | failed
  score numeric,
  coverage numeric,
  sub_scores jsonb,
  data jsonb,                                 -- kết quả đầy đủ, gồm phần dùng cho proposal
  ai_used boolean not null default false,
  cost_usd numeric not null default 0,
  error text,
  created_by text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists brand_scans_project on brand_scans (project_id, id desc);

-- Chỉ lưu số tổng hợp và bài đăng của chính thương hiệu, không lưu danh tính người bình luận
create table if not exists social_snapshots (
  id serial primary key,
  scan_id int not null references brand_scans(id) on delete cascade,
  profile_id int not null references social_profiles(id) on delete cascade,
  platform text not null,
  status text not null,                       -- done | failed | manual
  source text,
  metrics jsonb,
  posts jsonb,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists social_snapshots_scan on social_snapshots (scan_id);
