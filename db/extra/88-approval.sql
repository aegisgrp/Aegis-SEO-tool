-- Duyệt và bàn giao: khách duyệt một lần, rồi xuất một file cho content (bài mới) và một file cho dev (sửa trang đang có).
create table if not exists approval_rounds (
  id serial primary key,
  project_id int not null references projects(id) on delete cascade,
  title text not null,
  status text not null default 'queued',   -- queued | draft | sent | locked | failed
  note text,                               -- ghi chú cho AI khi soạn
  settings jsonb not null default '{}',    -- { postsPerWeek, weeks, startDate, platform }
  share_token text unique,
  sent_at timestamptz,
  client_name text,                        -- tên người duyệt phía khách (khách tự điền)
  client_submitted_at timestamptz,         -- lúc khách bấm "Gửi phản hồi"
  locked_at timestamptz,
  locked_by text,
  export_status text,                      -- null | queued | ready | failed
  export_error text,
  verify jsonb,                            -- kết quả nghiệm thu gần nhất
  warnings jsonb not null default '[]',
  error text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists approval_rounds_project on approval_rounds (project_id, id desc);

create table if not exists approval_items (
  id serial primary key,
  round_id int not null references approval_rounds(id) on delete cascade,
  section text not null,                   -- web | content
  kind text not null,                      -- tags | fix | minor | custom | topic
  ord int not null default 0,
  ref text,                                -- check_id của audit (việc web) hoặc từ khóa chính (chủ đề)
  title text not null,
  body jsonb not null default '{}',        -- nội dung của mục, xem src/lib/approval/types.ts
  decision text,                           -- null | approve | revise | reject
  comment text,                            -- góp ý của khách
  decided_by text,                         -- 'client' hoặc tên nhân viên ghi thay
  decided_at timestamptz,
  revised_by text,                         -- nhân viên đã sửa theo góp ý "Cần sửa"
  revised_at timestamptz
);
create index if not exists approval_items_round on approval_items (round_id, section, ord);

create table if not exists approval_files (
  round_id int not null references approval_rounds(id) on delete cascade,
  kind text not null,                      -- content_xlsx | dev_docx
  bytes bytea not null,
  created_at timestamptz not null default now(),
  primary key (round_id, kind)
);
