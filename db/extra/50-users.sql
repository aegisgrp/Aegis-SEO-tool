-- Người dùng được phép đăng nhập (ngoài danh sách cố định trong .env)
create table if not exists app_users (
  id serial primary key,
  email text not null unique,
  name text,
  role text not null default 'member' check (role in ('admin', 'member')),
  disabled boolean not null default false,
  added_by text,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);
