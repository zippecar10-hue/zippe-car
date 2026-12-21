-- Publica a publicidade usando a mesma validação administrativa centralizada
-- dos demais módulos do painel, sem depender de leitura direta sob RLS.
create or replace function public.zippe_admin_publish_public_ad(p_config jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved_config jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sessão administrativa não encontrada.';
  end if;

  if jsonb_typeof(p_config) <> 'object' then
    raise exception 'Configuração de publicidade inválida.';
  end if;

  if not exists (
    select 1
    from public.zippe_app_state s
    where s.owner_id = auth.uid()
      and s.module = 'fleet'
  ) then
    raise exception 'Esta conta não possui autorização administrativa para publicar publicidade.';
  end if;

  insert into public.zippe_public_ads (id, config, updated_by, updated_at)
  values (1, p_config, auth.uid(), now())
  on conflict (id) do update
    set config = excluded.config,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at
  returning config into saved_config;

  return saved_config;
end;
$$;

revoke all on function public.zippe_admin_publish_public_ad(jsonb) from public;
revoke all on function public.zippe_admin_publish_public_ad(jsonb) from anon;
grant execute on function public.zippe_admin_publish_public_ad(jsonb) to authenticated;
