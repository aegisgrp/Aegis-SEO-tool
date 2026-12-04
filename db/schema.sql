-- SEO Workbench schema. Idempotent: chạy lại an toàn.

-- ============ Nền: project ============
create table if not exists projects (
  id serial primary key,
  name text not null,
  domain text not null,                -- ví dụ https://example.com
  country text not null default 'VN',
  language_code text not null default 'vi',
  location_code int not null default 2704,   -- mã địa điểm DataForSEO (2704 = Việt Nam, 2702 = Singapore)
  device text not null default 'mobile',
  start_date date not null default current_date,
  gsc_property text,                   -- ví dụ sc-domain:example.com hoặc https://example.com/
  ga4_property text,                   -- ví dụ 123456789
  monthly_budget_usd numeric not null default 20,
  max_pages int not null default 500,
  crawl_rps numeric not null default 2,
  render_js text not null default 'auto',     -- auto | never | always
  audit_schedule text not null default 'weekly',   -- off | weekly | monthly
  rank_schedule text not null default 'weekly',    -- off | weekly | daily
  brand_name text,
  logo_url text,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists competitors (
  id serial primary key,
  project_id int not null references projects(id) on delete cascade,
  domain text not null,
  unique (project_id, domain)
);

create table if not exists kpi_targets (
  id serial primary key,
  project_id int not null references projects(id) on delete cascade,
  month_index int not null,            -- tháng thứ mấy kể từ start_date
  top5_pct numeric not null,
  top10_pct numeric not null,
  unique (project_id, month_index)
);

-- ============ Vận hành ============
create table if not exists jobs (
  id serial primary key,
  type text not null,
  project_id int references projects(id) on delete cascade,
  payload jsonb not null default '{}',
  status text not null default 'queued',   -- queued | running | done | failed
  progress text,
  error text,
  attempts int not null default 0,
  run_after timestamptz not null default now(),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index if not exists jobs_pick on jobs (status, run_after);

create table if not exists api_usage (
  id bigserial primary key,
  project_id int references projects(id) on delete set null,
  provider text not null,       -- dataforseo | claude | pagespeed | google
  operation text not null,
  units int not null default 1,
  cost_usd numeric not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists api_usage_project on api_usage (project_id, created_at);

create table if not exists ai_cache (
  key text primary key,
  content text not null,
  created_at timestamptz not null default now()
);

-- ============ Site Audit ============
create table if not exists crawl_runs (
  id serial primary key,
  project_id int not null references projects(id) on delete cascade,
  status text not null default 'queued',   -- queued | running | done | failed
  started_at timestamptz,
  finished_at timestamptz,
  pages_crawled int not null default 0,
  rendered boolean not null default false,
  score numeric,
  group_scores jsonb,           -- { [group]: { score, weight, checks, coverage } }
  coverage numeric,             -- % trọng số nhóm đã chấm
  blockers jsonb,               -- danh sách check blocker đang dính
  summary jsonb,                -- đếm error/warning/notice, robots, sitemap...
  error text
);
create index if not exists crawl_runs_project on crawl_runs (project_id, id desc);

create table if not exists pages (
  id bigserial primary key,
  run_id int not null references crawl_runs(id) on delete cascade,
  url text not null,
  final_url text,
  status int,
  content_type text,
  depth int,
  page_type text,               -- home | service | article | category | tag | pagination | other
  value_weight numeric not null default 1,
  title text,
  meta_description text,
  h1 text[],
  word_count int,
  canonical text,
  robots_meta text,
  lang text,
  inlinks int not null default 0,
  load_ms int,
  size_bytes int,
  text_hash text,
  data jsonb not null default '{}',   -- headings, hreflang, schema, images, links...
  unique (run_id, url)
);
create index if not exists pages_run on pages (run_id);

create table if not exists issues (
  id bigserial primary key,
  run_id int not null references crawl_runs(id) on delete cascade,
  check_id text not null,
  page_url text,                -- null = lỗi cấp site
  details jsonb not null default '{}'
);
create index if not exists issues_run on issues (run_id, check_id);

create table if not exists psi_results (
  id serial primary key,
  run_id int references crawl_runs(id) on delete cascade,
  project_id int references projects(id) on delete cascade,
  url text not null,
  strategy text not null,
  perf_score numeric,
  lcp_ms numeric,
  inp_ms numeric,
  cls numeric,
  field_data boolean not null default false,
  data jsonb,
  created_at timestamptz not null default now()
);

-- ============ Roadmap ============
create table if not exists tasks (
  id serial primary key,
  project_id int not null references projects(id) on delete cascade,
  source text not null,         -- audit | keyword | rank | content | trend | authority | manual
  source_ref text,              -- check_id, keyword id...
  title text not null,
  description text,
  pillar text not null default 'technical',  -- technical | content | authority | measurement
  impact numeric not null default 0,
  effort text not null default 'M',          -- S | M | L
  priority numeric not null default 0,
  phase text,                   -- 30 | 60 | 90
  status text not null default 'proposed',   -- proposed | approved | in_progress | done | rejected
  affected int not null default 0,
  approved_by text,
  approved_at timestamptz,
  assignee text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists tasks_source_uniq on tasks (project_id, source, source_ref) where source_ref is not null;

-- ============ Keyword Research ============
create table if not exists clusters (
  id serial primary key,
  project_id int not null references projects(id) on delete cascade,
  name text not null,
  page_type text,               -- service | industry | guide | case_study | landing | other
  landing_url text,
  landing_exists boolean not null default false,
  stage text,
  created_at timestamptz not null default now()
);

create table if not exists keywords (
  id serial primary key,
  project_id int not null references projects(id) on delete cascade,
  keyword text not null,
  source text not null default 'manual',     -- manual | csv | gsc | competitor | related | trend
  volume int,
  difficulty numeric,
  cpc numeric,
  trend jsonb,                  -- 12 tháng
  intent text,                  -- informational | commercial | transactional | navigational
  stage text,                   -- tim_hieu | lam_ro | chon_phuong_an | tim_don_vi
  cluster_id int references clusters(id) on delete set null,
  priority_score numeric,
  status text not null default 'candidate',  -- candidate | approved | rejected
  is_priority boolean not null default false, -- nhóm đo hằng ngày
  target_url text,
  created_at timestamptz not null default now(),
  unique (project_id, keyword)
);

create table if not exists serp_snapshots (
  id serial primary key,
  project_id int references projects(id) on delete cascade,
  keyword text not null,
  location_code int not null,
  language_code text not null,
  device text not null,
  items jsonb not null,         -- [{rank, url, domain, title, description, type}]
  features text[],
  fetched_at timestamptz not null default now()
);
create index if not exists serp_kw on serp_snapshots (project_id, keyword, fetched_at desc);

-- ============ Rank Tracker ============
create table if not exists rank_checks (
  id bigserial primary key,
  project_id int not null references projects(id) on delete cascade,
  keyword_id int not null references keywords(id) on delete cascade,
  checked_at timestamptz not null default now(),
  position int,                 -- null = ngoài top 100
  url text,
  ai_overview boolean not null default false,
  ai_overview_cited boolean not null default false,
  features text[]
);
create index if not exists rank_checks_kw on rank_checks (keyword_id, checked_at desc);
create index if not exists rank_checks_project on rank_checks (project_id, checked_at desc);

create table if not exists gsc_daily (
  project_id int not null references projects(id) on delete cascade,
  date date not null,
  clicks int not null,
  impressions int not null,
  ctr numeric,
  position numeric,
  primary key (project_id, date)
);

create table if not exists gsc_queries (
  project_id int not null references projects(id) on delete cascade,
  period_end date not null,     -- cửa sổ 28 ngày kết thúc ngày này
  query text not null,
  clicks int not null,
  impressions int not null,
  ctr numeric,
  position numeric,
  primary key (project_id, period_end, query)
);

create table if not exists ga4_daily (
  project_id int not null references projects(id) on delete cascade,
  date date not null,
  organic_sessions int not null default 0,
  conversions numeric not null default 0,
  primary key (project_id, date)
);

-- ============ Trend Radar ============
create table if not exists trend_items (
  id serial primary key,
  project_id int not null references projects(id) on delete cascade,
  query text not null,
  source text not null,         -- gsc_new | trends | related_rising
  growth numeric,
  impressions int,
  relevance numeric,            -- 0..1
  reason text,
  status text not null default 'new',   -- new | kept | dropped
  hot boolean not null default false,
  detected_at timestamptz not null default now(),
  unique (project_id, query)
);

-- ============ Content Studio ============
create table if not exists briefs (
  id serial primary key,
  project_id int not null references projects(id) on delete cascade,
  cluster_id int references clusters(id) on delete set null,
  keyword text not null,
  status text not null default 'draft',  -- generating | draft | approved
  content jsonb,                -- { title_options, outline, questions, word_count, gaps, internal_links, competitors }
  approved_by text,
  created_at timestamptz not null default now()
);

create table if not exists articles (
  id serial primary key,
  project_id int not null references projects(id) on delete cascade,
  brief_id int references briefs(id) on delete set null,
  keyword text not null,
  title text,
  source_type text not null default 'paste',  -- paste | url | gdoc
  source_url text,
  html text,
  score numeric,
  score_details jsonb,
  duplicate_of jsonb,
  status text not null default 'draft',  -- draft | review | expert_review | approved | published | needs_optimization
  writer text,
  expert_name text,
  expert_approved_at timestamptz,
  published_url text,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ============ Authority ============
create table if not exists backlink_snapshots (
  id serial primary key,
  project_id int not null references projects(id) on delete cascade,
  fetched_at timestamptz not null default now(),
  summary jsonb not null,       -- referring_domains, backlinks, rank...
  new_lost jsonb
);

create table if not exists placed_links (
  id serial primary key,
  project_id int not null references projects(id) on delete cascade,
  source_url text not null,
  target_url text not null,
  anchor text,
  status text not null default 'pending',   -- pending | live | missing | nofollow | error
  last_checked timestamptz,
  details jsonb,
  created_at timestamptz not null default now()
);

-- ============ Report Builder ============
create table if not exists reports (
  id serial primary key,
  project_id int not null references projects(id) on delete cascade,
  period text not null,         -- YYYY-MM
  status text not null default 'draft',  -- draft | approved
  data jsonb not null default '{}',
  summary text,
  next_steps text,
  share_token text unique,
  share_expires timestamptz,
  approved_by text,
  created_at timestamptz not null default now(),
  unique (project_id, period)
);
