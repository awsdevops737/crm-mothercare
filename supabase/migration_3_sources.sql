-- Run ONCE, after schema.sql. Running it again does nothing.
-- daily_sales is left untouched as a record.
do $$ begin
if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='invoices' and column_name='source') then
  alter table invoices add column source text check(source in('mybillbook','manual','counter'));
  alter table invoices add column estimated boolean default false;
  update invoices set source=case when party_name='Retail counter' then 'counter' else 'mybillbook' end where kind='sales';

  -- Carry over day totals that have no bill behind them (compared per date, so nothing counts twice).
  with b as (select date, sum(total) t, sum(profit) p,
      coalesce(sum(total) filter(where source='counter'),0) ct from invoices where kind='sales' group by date),
  d as (select date, sum(total_sales) t, sum(total_sales*margin_pct/100) p,
      coalesce(sum(total_sales) filter(where channel='retail'),0) rt from daily_sales group by date),
  x as (select d.date, d.t-coalesce(b.t,0) left_t, greatest(d.p-coalesce(b.p,0),0) left_p,
      greatest(d.rt-coalesce(b.ct,0),0) retail_left from d left join b using(date)),
  parts as (
    select date,'counter' src,least(retail_left,left_t) amt,left_t,left_p from x
    union all select date,'manual',left_t-least(retail_left,left_t),left_t,left_p from x)
  insert into invoices(kind,source,party_name,invoice_no,date,total,profit,estimated)
  select 'sales',src,'Carried over','CARRIED-OVER',date,amt,left_p*amt/left_t,true from parts where left_t>1 and amt>0;
end if;
end $$;
