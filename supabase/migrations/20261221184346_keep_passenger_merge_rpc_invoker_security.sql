grant usage on schema private to authenticated;

grant execute on function private.zippe_merge_passenger_state(jsonb,jsonb) to authenticated;

CREATE OR REPLACE FUNCTION public.zippe_admin_save_state(p_module text, p_data jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_existing jsonb;
  v_to_save jsonb := coalesce(p_data, '{}'::jsonb);
begin
  if v_uid is null then raise exception 'Acesso não autorizado'; end if;
  if p_module not in ('fleet','driver_bonus','passenger_loyalty','annual_analytics') then raise exception 'Módulo inválido'; end if;
  if pg_column_size(v_to_save) > 5000000 then raise exception 'Dados excedem o limite permitido'; end if;

  if p_module = 'passenger_loyalty' then
    insert into public.zippe_app_state(owner_id,module,data,updated_at)
    values (v_uid,p_module,'{}'::jsonb,now())
    on conflict (owner_id,module) do nothing;

    select data into v_existing from public.zippe_app_state
    where owner_id = v_uid and module = p_module for update;

    v_to_save := private.zippe_merge_passenger_state(v_existing, v_to_save);
    if pg_column_size(v_to_save) > 5000000 then
      raise exception 'Dados de passageiros excedem o limite permitido após a proteção de histórico';
    end if;

    update public.zippe_app_state set data = v_to_save, updated_at = now()
    where owner_id = v_uid and module = p_module;
  else
    insert into public.zippe_app_state(owner_id,module,data,updated_at)
    values (v_uid,p_module,v_to_save,now())
    on conflict (owner_id,module)
    do update set data = excluded.data, updated_at = now();
  end if;
  return true;
end;
$function$
;