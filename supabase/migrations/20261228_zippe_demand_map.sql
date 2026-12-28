-- Mapa de demanda Zippê Car: somente pontos agregados, sem endereços.
create table if not exists public.zippe_demand_map (
  id smallint primary key default 1 check (id = 1),
  owner_id uuid not null references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now()
);
alter table public.zippe_demand_map enable row level security;
grant select, insert, update, delete on table public.zippe_demand_map to authenticated;
drop policy if exists zippe_demand_map_admin_select on public.zippe_demand_map;
create policy zippe_demand_map_admin_select on public.zippe_demand_map
  for select to authenticated using (auth.uid() = owner_id);
drop policy if exists zippe_demand_map_admin_write on public.zippe_demand_map;
create policy zippe_demand_map_admin_write on public.zippe_demand_map
  for all to authenticated using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create or replace function public.zippe_public_demand_map(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner_id uuid := '9879ef96-1d89-4932-8273-63c614679e49';
  v_data jsonb;
  v_updated_at timestamptz;
begin
  if length(trim(coalesce(p_token, ''))) < 5 or length(trim(p_token)) > 30 then
    return null;
  end if;
  if public.zippe_public_driver_lookup(p_token) is null then
    return null;
  end if;
  select data, updated_at into v_data, v_updated_at
  from public.zippe_demand_map
  where id = 1 and owner_id = v_owner_id;
  if v_data is null then return null; end if;
  return jsonb_build_object('data', v_data, 'updated_at', v_updated_at);
end;
$$;
revoke all on function public.zippe_public_demand_map(text) from public;
grant execute on function public.zippe_public_demand_map(text) to anon, authenticated;
