-- Mapa de demanda Zippê Car: somente pontos agregados, sem endereços individuais.
create table if not exists public.zippe_demand_map (
  id smallint primary key default 1 check (id = 1),
  owner_id uuid not null references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.zippe_demand_map enable row level security;
revoke all on table public.zippe_demand_map from anon, authenticated;
grant select, insert, update on table public.zippe_demand_map to authenticated;

drop policy if exists zippe_demand_map_admin_select on public.zippe_demand_map;
create policy zippe_demand_map_admin_select
  on public.zippe_demand_map for select to authenticated
  using ((select auth.uid()) = owner_id);

drop policy if exists zippe_demand_map_admin_insert on public.zippe_demand_map;
create policy zippe_demand_map_admin_insert
  on public.zippe_demand_map for insert to authenticated
  with check ((select auth.uid()) = owner_id);

drop policy if exists zippe_demand_map_admin_update on public.zippe_demand_map;
create policy zippe_demand_map_admin_update
  on public.zippe_demand_map for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

-- A RPC pública retorna exclusivamente o mapa agregado.
-- A validação consulta apenas o token e o status ativo no estado da frota;
-- não chama a RPC ampla de lookup do motorista nem devolve dados do cadastro.
create or replace function public.zippe_public_demand_map(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_id uuid := '9879ef96-1d89-4932-8273-63c614679e49';
  v_data jsonb;
  v_updated_at timestamptz;
begin
  if length(trim(coalesce(p_token, ''))) < 5 or length(trim(p_token)) > 30 then
    return null;
  end if;

  if not exists (
    select 1
    from public.zippe_app_state s
    cross join lateral jsonb_array_elements(
      case
        when jsonb_typeof(s.data->'drivers') = 'array' then s.data->'drivers'
        else '[]'::jsonb
      end
    ) as d(value)
    where s.owner_id = v_owner_id
      and s.module = 'fleet'
      and upper(trim(coalesce(d.value->>'token', ''))) = upper(trim(p_token))
      and lower(coalesce(d.value->>'active', 'false')) = 'true'
  ) then
    return null;
  end if;

  select m.data, m.updated_at
    into v_data, v_updated_at
  from public.zippe_demand_map m
  where m.id = 1 and m.owner_id = v_owner_id;

  if v_data is null then return null; end if;
  return jsonb_build_object('data', v_data, 'updated_at', v_updated_at);
end;
$$;

revoke all on function public.zippe_public_demand_map(text) from public;
grant execute on function public.zippe_public_demand_map(text) to anon, authenticated;
