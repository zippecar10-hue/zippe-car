create schema if not exists private;

revoke all on schema private from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.zippe_merge_passenger_state(p_old jsonb, p_new jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  v_old jsonb := coalesce(p_old, '{}'::jsonb);
  v_new jsonb := coalesce(p_new, '{}'::jsonb);
  v_result jsonb;
  v_old_passengers jsonb := case when jsonb_typeof(v_old->'passengers')='array' then v_old->'passengers' else '[]'::jsonb end;
  v_new_passengers jsonb := case when jsonb_typeof(v_new->'passengers')='array' then v_new->'passengers' else '[]'::jsonb end;
  v_merged_passengers jsonb := '[]'::jsonb;
  v_old_pax jsonb; v_new_pax jsonb; v_merged_pax jsonb;
  v_old_lot jsonb; v_new_lot jsonb; v_lots jsonb;
  v_history jsonb; v_vouchers jsonb; v_item jsonb;
  v_arr jsonb; v_new_arr jsonb; v_out_arr jsonb;
  v_key text; v_points integer;
begin
  v_result := v_old || v_new;

  for v_old_pax in select value from jsonb_array_elements(v_old_passengers)
  loop
    v_new_pax := null;
    select value into v_new_pax
    from jsonb_array_elements(v_new_passengers)
    where (coalesce(value->>'id','') <> '' and value->>'id' = v_old_pax->>'id')
       or (coalesce(value->>'token','') <> '' and upper(value->>'token') = upper(coalesce(v_old_pax->>'token','')))
       or (length(regexp_replace(coalesce(value->>'phone',''), '\\D', '', 'g')) >= 8
           and regexp_replace(coalesce(value->>'phone',''), '\\D', '', 'g') =
               regexp_replace(coalesce(v_old_pax->>'phone',''), '\\D', '', 'g'))
    limit 1;

    if v_new_pax is null then
      v_merged_passengers := v_merged_passengers || jsonb_build_array(v_old_pax);
      continue;
    end if;

    v_merged_pax := v_old_pax || v_new_pax;

    v_history := case when jsonb_typeof(v_old_pax->'history')='array' then v_old_pax->'history' else '[]'::jsonb end;
    if jsonb_typeof(v_new_pax->'history')='array' then
      for v_item in select value from jsonb_array_elements(v_new_pax->'history')
      loop
        if not (v_history @> jsonb_build_array(v_item)) then v_history := v_history || jsonb_build_array(v_item); end if;
      end loop;
    end if;
    v_merged_pax := jsonb_set(v_merged_pax, '{history}', v_history, true);

    v_vouchers := case when jsonb_typeof(v_old_pax->'vouchers')='array' then v_old_pax->'vouchers' else '[]'::jsonb end;
    if jsonb_typeof(v_new_pax->'vouchers')='array' then
      for v_item in select value from jsonb_array_elements(v_new_pax->'vouchers')
      loop
        if not (v_vouchers @> jsonb_build_array(v_item)) then v_vouchers := v_vouchers || jsonb_build_array(v_item); end if;
      end loop;
    end if;
    v_merged_pax := jsonb_set(v_merged_pax, '{vouchers}', v_vouchers, true);

    v_lots := '[]'::jsonb;
    if jsonb_typeof(v_old_pax->'pointLots')='array' then
      for v_old_lot in select value from jsonb_array_elements(v_old_pax->'pointLots')
      loop
        v_new_lot := null;
        select value into v_new_lot
        from jsonb_array_elements(case when jsonb_typeof(v_new_pax->'pointLots')='array' then v_new_pax->'pointLots' else '[]'::jsonb end)
        where coalesce(value->>'id','') <> '' and value->>'id' = v_old_lot->>'id'
        limit 1;

        if v_new_lot is null then
          v_lots := v_lots || jsonb_build_array(v_old_lot);
        else
          v_item := v_old_lot || v_new_lot;
          v_points := least(greatest(0, coalesce((v_old_lot->>'points')::integer,0)),
                            greatest(0, coalesce((v_new_lot->>'points')::integer,0)));
          v_item := jsonb_set(v_item, '{points}', to_jsonb(v_points), true);
          v_lots := v_lots || jsonb_build_array(v_item);
        end if;
      end loop;
    end if;

    if jsonb_typeof(v_new_pax->'pointLots')='array' then
      for v_new_lot in select value from jsonb_array_elements(v_new_pax->'pointLots')
      loop
        if not exists (select 1 from jsonb_array_elements(v_lots) x(value)
                       where coalesce(x.value->>'id','') <> '' and x.value->>'id' = v_new_lot->>'id')
           and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(v_old_pax->'pointLots')='array' then v_old_pax->'pointLots' else '[]'::jsonb end) x(value)
                           where coalesce(x.value->>'id','') <> '' and x.value->>'id' = v_new_lot->>'id')
        then v_lots := v_lots || jsonb_build_array(v_new_lot); end if;
      end loop;
    end if;

    if jsonb_array_length(v_lots) > 0 then
      select coalesce(sum(greatest(0, coalesce((value->>'points')::integer,0))),0)::integer
      into v_points from jsonb_array_elements(v_lots);
      v_merged_pax := jsonb_set(v_merged_pax, '{pointLots}', v_lots, true);
      v_merged_pax := jsonb_set(v_merged_pax, '{points}', to_jsonb(v_points), true);
    else
      v_merged_pax := jsonb_set(v_merged_pax, '{points}',
        to_jsonb(greatest(0, greatest(coalesce((v_old_pax->>'points')::integer,0),
                                      coalesce((v_new_pax->>'points')::integer,0)))), true);
    end if;

    v_merged_pax := jsonb_set(v_merged_pax, '{ridesCount}',
      to_jsonb(greatest(coalesce((v_old_pax->>'ridesCount')::integer,0),coalesce((v_new_pax->>'ridesCount')::integer,0))), true);
    v_merged_pax := jsonb_set(v_merged_pax, '{totalSpent}',
      to_jsonb(greatest(coalesce((v_old_pax->>'totalSpent')::numeric,0),coalesce((v_new_pax->>'totalSpent')::numeric,0))), true);

    v_merged_passengers := v_merged_passengers || jsonb_build_array(v_merged_pax);
  end loop;

  for v_new_pax in select value from jsonb_array_elements(v_new_passengers)
  loop
    if not exists (
      select 1 from jsonb_array_elements(v_old_passengers) oldp(value)
      where (coalesce(oldp.value->>'id','') <> '' and oldp.value->>'id' = v_new_pax->>'id')
         or (coalesce(oldp.value->>'token','') <> '' and upper(oldp.value->>'token') = upper(coalesce(v_new_pax->>'token','')))
         or (length(regexp_replace(coalesce(v_new_pax->>'phone',''), '\\D', '', 'g')) >= 8
             and regexp_replace(coalesce(oldp.value->>'phone',''), '\\D', '', 'g') =
                 regexp_replace(coalesce(v_new_pax->>'phone',''), '\\D', '', 'g'))
    ) then v_merged_passengers := v_merged_passengers || jsonb_build_array(v_new_pax); end if;
  end loop;

  v_result := jsonb_set(v_result, '{passengers}', v_merged_passengers, true);

  foreach v_key in array array['redemptionRequests','processedRideIds','driverRideLedger']
  loop
    v_arr := case when jsonb_typeof(v_old->v_key)='array' then v_old->v_key else '[]'::jsonb end;
    v_new_arr := case when jsonb_typeof(v_new->v_key)='array' then v_new->v_key else '[]'::jsonb end;
    v_out_arr := v_arr;
    for v_item in select value from jsonb_array_elements(v_new_arr)
    loop
      if not (v_out_arr @> jsonb_build_array(v_item)) then v_out_arr := v_out_arr || jsonb_build_array(v_item); end if;
    end loop;
    if jsonb_typeof(v_new->v_key)='array' or jsonb_typeof(v_old->v_key)='array' then
      v_result := jsonb_set(v_result, array[v_key], v_out_arr, true);
    end if;
  end loop;
  return v_result;
end;
$function$


revoke all on function private.zippe_merge_passenger_state(jsonb,jsonb) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.zippe_admin_save_state(p_module text, p_data jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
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


revoke execute on function public.zippe_admin_save_state(text,jsonb) from public, anon;

grant execute on function public.zippe_admin_save_state(text,jsonb) to authenticated;