-- Khách tiềm năng / khách đang làm, yêu cầu gửi khách, cài đặt chung của app
alter table projects add column if not exists stage text not null default 'client';   -- client | prospect
alter table projects add column if not exists industry text;

create table if not exists client_requests (
  project_id int not null references projects(id) on delete cascade,
  kind text not null,
  status text not null default 'todo',     -- todo | sent | received | skipped
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (project_id, kind)
);

create table if not exists app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
