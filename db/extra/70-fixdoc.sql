-- Bản đề xuất chỉnh sửa website (markdown) gửi khách
create table if not exists fix_docs (
  id serial primary key,
  project_id int not null references projects(id) on delete cascade,
  run_id int references crawl_runs(id) on delete set null,
  status text not null default 'queued',   -- queued | done | failed
  content text,
  note text,                               -- ghi chú thêm cho AI
  ai_used boolean not null default false,
  warnings jsonb not null default '[]',
  error text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists fix_docs_project on fix_docs (project_id, id desc);
