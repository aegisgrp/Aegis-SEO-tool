-- Proposal Word/PDF
create table if not exists proposals (
  id serial primary key,
  project_id int not null references projects(id) on delete cascade,
  title text not null,
  status text not null default 'queued',   -- queued | ready | failed
  note text,                               -- ghi chú cho AI
  data jsonb,                              -- ảnh chụp dữ liệu lúc tạo
  edits jsonb not null default '{}',       -- chỉnh sửa của người dùng: tóm tắt, bảng giá, mục ẩn
  ai_used boolean not null default false,
  error text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists proposals_project on proposals (project_id, id desc);

create table if not exists proposal_files (
  proposal_id int not null references proposals(id) on delete cascade,
  kind text not null,                      -- docx | pdf
  bytes bytea not null,
  created_at timestamptz not null default now(),
  primary key (proposal_id, kind)
);
