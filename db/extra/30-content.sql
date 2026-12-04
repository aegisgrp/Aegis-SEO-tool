-- Content Studio, Authority, Report: cột bổ sung
alter table articles add column if not exists meta_description text;
alter table articles add column if not exists lead_name text;
alter table articles add column if not exists lead_approved_at timestamptz;
alter table articles add column if not exists notes text;
alter table briefs add column if not exists error text;
create index if not exists articles_project on articles (project_id, status);
create index if not exists placed_links_project on placed_links (project_id);
create index if not exists backlink_snapshots_project on backlink_snapshots (project_id, fetched_at desc);
