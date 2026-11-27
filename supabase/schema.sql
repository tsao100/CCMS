-- ============================================================
-- 成本控制管理系統 — Supabase schema
-- 在 Supabase Dashboard > SQL Editor 貼上整份執行一次即可（可重複執行）
-- ============================================================

-- 1) 使用者角色 -------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  role text not null default 'viewer' check (role in ('admin','editor','viewer')),
  created_at timestamptz not null default now()
);

-- 第一位註冊者自動成為 admin，其餘預設 viewer（由 admin 在系統內調整）
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, email, role)
  values (new.id, new.email,
          case when (select count(*) from public.profiles) = 0 then 'admin' else 'viewer' end)
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as
$$ select role from public.profiles where id = auth.uid() $$;

-- 2) 工作表資料 -------------------------------------------------
-- 每個 Excel 工作表一筆 meta
create table if not exists public.sheets (
  name text primary key,
  idx int not null,
  hdr_rows int not null default 2,
  max_col int not null default 1,
  last_row int not null default 1,
  headers jsonb not null default '{}',
  merges jsonb not null default '[]',
  widths jsonb not null default '{}',
  "freeze" text
);

-- 每列一筆：cells=Excel 原始輸入值, calc=公式快取值, fx=公式欄位清單, edits=系統內的修改
create table if not exists public.sheet_rows (
  sheet text not null references public.sheets(name) on delete cascade,
  row_no int not null,
  cells jsonb not null default '{}',
  calc jsonb not null default '{}',
  fx text not null default '',
  edits jsonb not null default '{}',
  is_new boolean not null default false,
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (sheet, row_no)
);
create index if not exists sheet_rows_edits_idx on public.sheet_rows (sheet) where edits <> '{}'::jsonb;

-- 3) 異動紀錄 ---------------------------------------------------
create table if not exists public.audit_log (
  id bigserial primary key,
  sheet text, row_no int, col text,
  old_value jsonb, new_value jsonb,
  user_id uuid default auth.uid(),
  user_email text,
  at timestamptz not null default now()
);
create index if not exists audit_log_at_idx on public.audit_log (at desc);

-- 4) RLS ---------------------------------------------------------
alter table public.profiles   enable row level security;
alter table public.sheets     enable row level security;
alter table public.sheet_rows enable row level security;
alter table public.audit_log  enable row level security;

drop policy if exists profiles_read  on public.profiles;
drop policy if exists profiles_admin on public.profiles;
create policy profiles_read  on public.profiles for select to authenticated using (id = auth.uid() or public.my_role() = 'admin');
create policy profiles_admin on public.profiles for update to authenticated using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

drop policy if exists sheets_read  on public.sheets;
drop policy if exists sheets_write on public.sheets;
create policy sheets_read  on public.sheets for select to authenticated using (true);
create policy sheets_write on public.sheets for all to authenticated using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

drop policy if exists rows_read   on public.sheet_rows;
drop policy if exists rows_insert on public.sheet_rows;
drop policy if exists rows_update on public.sheet_rows;
drop policy if exists rows_delete on public.sheet_rows;
create policy rows_read   on public.sheet_rows for select to authenticated using (true);
create policy rows_insert on public.sheet_rows for insert to authenticated with check (public.my_role() in ('admin','editor'));
create policy rows_update on public.sheet_rows for update to authenticated using (public.my_role() in ('admin','editor')) with check (public.my_role() in ('admin','editor'));
create policy rows_delete on public.sheet_rows for delete to authenticated using (public.my_role() = 'admin');

drop policy if exists audit_read   on public.audit_log;
drop policy if exists audit_insert on public.audit_log;
create policy audit_read   on public.audit_log for select to authenticated using (true);
create policy audit_insert on public.audit_log for insert to authenticated with check (public.my_role() in ('admin','editor'));

-- 5) Storage：存放原始 Excel 範本（匯出時以它為底，格式 100% 保留）----
insert into storage.buckets (id, name, public) values ('templates','templates', false)
on conflict (id) do nothing;

drop policy if exists tpl_read  on storage.objects;
drop policy if exists tpl_write on storage.objects;
drop policy if exists tpl_upd   on storage.objects;
create policy tpl_read  on storage.objects for select to authenticated using (bucket_id = 'templates');
create policy tpl_write on storage.objects for insert to authenticated with check (bucket_id = 'templates' and public.my_role() = 'admin');
create policy tpl_upd   on storage.objects for update to authenticated using (bucket_id = 'templates' and public.my_role() = 'admin');
