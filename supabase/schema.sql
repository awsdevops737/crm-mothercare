-- Mother Care CRM schema. Run in Supabase SQL Editor.
create table if not exists profiles(id uuid primary key references auth.users on delete cascade,email text,role text check(role in('admin','employee')) default 'employee');
-- Admin if profiles role=admin matched by auth id OR by login email (profiles
-- row id can differ if created manually), or the owner account itself.
create or replace function is_admin() returns boolean language sql stable security definer set search_path=public as $$
 select coalesce(auth.jwt()->>'email','')='admin@mothercare.com'
     or exists(select 1 from profiles where role='admin'
               and (id=auth.uid() or lower(email)=lower(coalesce(auth.jwt()->>'email','')))) $$;
create table if not exists products(id bigint generated always as identity primary key,name text not null,barcode text unique,stock numeric default 0,cost_price numeric default 0,selling_price numeric default 0,mrp numeric default 0,low_stock_at numeric default 5,created_at timestamptz default now());
create table if not exists parties(id bigint generated always as identity primary key,name text not null,type text check(type in('customer','supplier')),phone text,opening_due numeric default 0,created_at timestamptz default now());
create table if not exists daily_sales(id bigint generated always as identity primary key,date date not null,channel text check(channel in('distribution','retail')) not null,total_sales numeric default 0,margin_pct numeric default 8,unique(date,channel));
create table if not exists expenses(id bigint generated always as identity primary key,date date default current_date,category text,amount numeric,is_fixed boolean default false);
create table if not exists invoices(id bigint generated always as identity primary key,kind text check(kind in('purchase','sales')),party_name text,invoice_no text,date date default current_date,total numeric default 0,profit numeric default 0,items jsonb default '[]',photo_url text,created_at timestamptz default now());
create table if not exists dues(id bigint generated always as identity primary key,party_name text,amount numeric,due_date date,paid boolean default false,note text);
insert into expenses(category,amount,is_fixed) select * from (values('Rent',20000,true),('Employee',12000,true),('Transport',10000,true),('Electricity',1000,true),('Wi-Fi',600,true)) v where not exists(select 1 from expenses where is_fixed);
alter table profiles enable row level security;alter table products enable row level security;alter table parties enable row level security;alter table daily_sales enable row level security;alter table expenses enable row level security;alter table invoices enable row level security;alter table dues enable row level security;
-- Authenticated (admin+employee) can READ everything; only admin can write.
do $$ declare t text; begin foreach t in array array['products','parties','daily_sales','expenses','invoices','dues'] loop
 execute format('drop policy if exists read_all on %I',t); execute format('create policy read_all on %I for select to authenticated using(true)',t);
 execute format('drop policy if exists admin_write on %I',t); execute format('create policy admin_write on %I for all to authenticated using(is_admin()) with check(is_admin())',t);
end loop; end $$;
drop policy if exists own_profile on profiles; create policy own_profile on profiles for select to authenticated using(id=auth.uid() or lower(email)=lower(coalesce(auth.jwt()->>'email','')) or is_admin());
drop policy if exists admin_profiles on profiles; create policy admin_profiles on profiles for all to authenticated using(is_admin()) with check(is_admin());
-- After creating users in Authentication, set roles:
-- insert into profiles(id,email,role) values('USER-UUID','you@mail.com','admin') on conflict(id) do update set role='admin';
-- insert into profiles(id,email,role) values('EMP-UUID','emp@mail.com','employee') on conflict(id) do update set role='employee';
-- Invoice/bill photos: private Storage bucket. Authenticated users can read
-- (view via signed URL); only admin can upload/replace/delete.
alter table invoices add column if not exists photo_url text;
insert into storage.buckets(id,name,public) values('invoice-photos','invoice-photos',false)
 on conflict(id) do update set public=false;
drop policy if exists invoice_photos_read on storage.objects;
create policy invoice_photos_read on storage.objects for select to authenticated
 using(bucket_id='invoice-photos');
drop policy if exists invoice_photos_insert on storage.objects;
create policy invoice_photos_insert on storage.objects for insert to authenticated
 with check(bucket_id='invoice-photos' and public.is_admin());
drop policy if exists invoice_photos_update on storage.objects;
create policy invoice_photos_update on storage.objects for update to authenticated
 using(bucket_id='invoice-photos' and public.is_admin())
 with check(bucket_id='invoice-photos' and public.is_admin());
drop policy if exists invoice_photos_delete on storage.objects;
create policy invoice_photos_delete on storage.objects for delete to authenticated
 using(bucket_id='invoice-photos' and public.is_admin());
