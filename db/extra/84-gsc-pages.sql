-- Search Console theo trang và theo cặp trang + truy vấn, giữ hai cửa sổ 28 ngày liền nhau để so sánh
create table if not exists gsc_pages (
  project_id int not null references projects(id) on delete cascade,
  period_end date not null,
  page text not null,
  clicks int not null,
  impressions int not null,
  ctr numeric,
  position numeric,
  primary key (project_id, period_end, page)
);
create table if not exists gsc_page_queries (
  project_id int not null references projects(id) on delete cascade,
  period_end date not null,
  page text not null,
  query text not null,
  clicks int not null,
  impressions int not null,
  ctr numeric,
  position numeric,
  primary key (project_id, period_end, page, query)
);
