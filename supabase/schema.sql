begin;
create table public.members (
  email text primary key check (email = lower(trim(email))),
  invited_at timestamptz not null default now()
);
create function public.is_member() returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.members where email = lower(auth.jwt()->>'email')
  )
$$;
revoke execute on function public.is_member() from public;
grant execute on function public.is_member() to authenticated;
create table public.products (
  id uuid primary key default gen_random_uuid(),
  code text unique not null default ('SP-' || upper(replace(gen_random_uuid()::text,'-',''))),
  name text not null check (length(trim(name)) between 1 and 120),
  cost numeric(12,2) check (cost >= 0),
  price numeric(12,2) check (price >= 0),
  notes text not null default '' check (length(notes) <= 4000),
  image text check (image ~ '^[a-f0-9]{64}\.(webp|jpg|png|gif|avif)$'),
  source_hash text unique check (source_hash ~ '^[a-f0-9]{64}$'),
  revision integer not null default 1
);
create table public.suggestions (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products,
  name text check (length(trim(name)) between 1 and 120),
  price numeric(12,2) check (price >= 0),
  author text not null default (auth.jwt()->>'email'),
  created_at timestamptz not null default now(),
  check (name is not null or price is not null)
);
create table public.history (
  id bigint generated always as identity primary key,
  product_id uuid not null references public.products,
  actor text not null,
  at timestamptz not null default now(),
  action text not null,
  before jsonb,
  after jsonb
);
alter table public.members enable row level security;
alter table public.products enable row level security;
alter table public.suggestions enable row level security;
alter table public.history enable row level security;
revoke all on public.members, public.products, public.suggestions, public.history from anon, authenticated;
grant select on public.products, public.suggestions, public.history to authenticated;
create policy products_read on public.products for select to authenticated using ((select public.is_member()));
create policy suggestions_read on public.suggestions for select to authenticated using ((select public.is_member()));
create policy history_read on public.history for select to authenticated using ((select public.is_member()));

create function public.invite_member(address text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_member() then raise exception '无访问权限'; end if;
  if length(address)>254 or trim(address) !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception '邮箱格式无效'; end if;
  insert into public.members(email) values (lower(trim(address))) on conflict do nothing;
end $$;

create function public.audit_product() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.history(product_id, actor, action, before, after)
  values (new.id, coalesce(auth.jwt()->>'email','初始化导入'),
    coalesce(nullif(current_setting('catalog.action', true),''),case when tg_op='INSERT' then '新增商品' else '编辑商品' end),
    case when tg_op='UPDATE' then to_jsonb(old) end,to_jsonb(new));
  return new;
end $$;
create trigger product_audit after insert or update on public.products for each row execute function public.audit_product();

create function public.create_product(p_name text, p_image text, p_hash text, p_cost numeric, p_price numeric, p_notes text) returns public.products language plpgsql security definer set search_path = '' as $$
declare row public.products; identifier text := 'SP-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
begin
  if not public.is_member() then raise exception '无访问权限'; end if;
  insert into public.products(code,name,image,source_hash,cost,price,notes)
  values(identifier,coalesce(nullif(trim(p_name),''),identifier),p_image,p_hash,p_cost,p_price,p_notes) returning * into row;
  return row;
end $$;

create function public.submit_suggestion(p_id uuid, p_name text, p_price numeric) returns void language plpgsql security definer set search_path = '' as $$
declare entry public.suggestions;
begin
  if not public.is_member() then raise exception '无访问权限'; end if;
  insert into public.suggestions(product_id,name,price) values(p_id,nullif(trim(p_name),''),p_price) returning * into entry;
  insert into public.history(product_id,actor,action,after) values(p_id,auth.jwt()->>'email','提交推荐',to_jsonb(entry));
end $$;

create function public.edit_product(p_id uuid, p_revision integer, p_patch jsonb, p_suggestion uuid default null, p_restore bigint default null) returns public.products
language plpgsql security definer set search_path = '' as $$
declare row public.products; draft public.products; suggestion public.suggestions; snapshot jsonb;
begin
  if not public.is_member() then raise exception '无访问权限'; end if;
  select * into row from public.products where id=p_id for update;
  if not found or row.revision is distinct from p_revision then raise exception '商品已被其他成员更新，请刷新后重新编辑' using errcode='40001'; end if;
  if p_suggestion is not null then
    select * into strict suggestion from public.suggestions where id=p_suggestion and product_id=p_id;
    p_patch := jsonb_strip_nulls(jsonb_build_object('name',suggestion.name,'price',suggestion.price));
    perform set_config('catalog.action','采纳推荐',true);
  elsif p_restore is not null then
    select case when p_restore < 0 then before else after end into strict snapshot from public.history where id=abs(p_restore) and product_id=p_id and action <> '提交推荐';
    if snapshot is null then raise exception '历史版本不存在'; end if;

    p_patch := snapshot;
    perform set_config('catalog.action','恢复历史',true);
  end if;
  draft := jsonb_populate_record(row,p_patch);
  update public.products set name=draft.name,cost=draft.cost,price=draft.price,notes=draft.notes,image=draft.image,revision=row.revision+1
  where id=p_id returning * into row;
  return row;
end $$;

revoke execute on function public.invite_member(text), public.audit_product(), public.create_product(text,text,text,numeric,numeric,text),
public.submit_suggestion(uuid,text,numeric), public.edit_product(uuid,integer,jsonb,uuid,bigint) from public, anon, authenticated;
grant execute on function public.invite_member(text), public.create_product(text,text,text,numeric,numeric,text),
public.submit_suggestion(uuid,text,numeric), public.edit_product(uuid,integer,jsonb,uuid,bigint) to authenticated;
grant select,insert on public.products to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('product-images','product-images',false,20971520,array['image/webp','image/jpeg','image/png','image/gif','image/avif']);
create policy product_images_read on storage.objects for select to authenticated
using (bucket_id='product-images' and (select public.is_member()));
create policy product_images_insert on storage.objects for insert to authenticated
with check (bucket_id='product-images' and (select public.is_member()) and name ~ '^[a-f0-9]{64}\.(webp|jpg|png|gif|avif)$');
alter publication supabase_realtime add table public.products, public.suggestions, public.history;
commit;
