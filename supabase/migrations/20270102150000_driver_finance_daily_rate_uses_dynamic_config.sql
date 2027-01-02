do $migration$
declare
  v_signature regprocedure := 'public.zippe_public_driver_finance_track(text,numeric,text,text,boolean,numeric,numeric,numeric)'::regprocedure;
  v_definition text;
  v_old text := 'to_jsonb(round((v_day_fees / v_day_gross) * 100,3))';
  v_new text := 'to_jsonb(round(p_rate_percent,3))';
  v_anchor text := '  update public.zippe_driver_finance_expenses
  set estimate_baseline=v_baseline,';
  v_insert text := '  -- Keep the displayed daily rate aligned with the dynamic rate configured for the driver.
  if coalesce((v_daily_gross->>p_day_key)::numeric,0) > 0 then
    v_daily_rates := jsonb_set(v_daily_rates,array[p_day_key],to_jsonb(round(p_rate_percent,3)),true);
  end if;

' || '  update public.zippe_driver_finance_expenses
  set estimate_baseline=v_baseline,';
begin
  v_definition := pg_get_functiondef(v_signature);

  if position(v_old in v_definition) = 0 then
    raise exception 'Expected daily effective-rate expression was not found; migration stopped.';
  end if;

  v_definition := replace(v_definition, v_old, v_new);

  if position(v_anchor in v_definition) = 0 then
    raise exception 'Expected finance update block was not found; migration stopped.';
  end if;

  v_definition := replace(v_definition, v_anchor, v_insert);
  execute v_definition;
end
$migration$;

-- Correct today's already-recorded daily rate to the current configured rate.
update public.zippe_driver_finance_expenses
set daily_rate_percent = jsonb_set(
  coalesce(daily_rate_percent,'{}'::jsonb),
  array[to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM-DD')],
  to_jsonb(estimate_rate_percent),
  true
),
updated_at = now()
where estimate_month = to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM')
  and estimate_rate_percent is not null
  and coalesce(daily_gross,'{}'::jsonb) ? to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM-DD')
  and coalesce(daily_rate_percent,'{}'::jsonb) ? to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM-DD');
