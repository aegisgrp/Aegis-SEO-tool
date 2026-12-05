-- Đề xuất chi tiết: loại, bằng chứng, các bước, nghiệm thu, người làm, ước tính
alter table tasks add column if not exists kind text not null default 'fix';        -- fix | opportunity | insight
alter table tasks add column if not exists details jsonb not null default '{}';     -- why, evidence, steps, verify, examples, gain_basis, baseline, result
alter table tasks add column if not exists est_gain numeric;                        -- ước tính lượt nhấp tăng thêm mỗi tháng
alter table tasks add column if not exists owner_role text;                         -- dev | content | seo | social | client
alter table tasks add column if not exists done_at timestamptz;
alter table projects add column if not exists site_kind text;                       -- wordpress | nextjs | platform | gtm | other
