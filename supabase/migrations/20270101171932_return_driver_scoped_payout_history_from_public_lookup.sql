create or replace function public.zippe_public_driver_lookup(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner_id uuid := '9879ef96-1d89-4932-8273-63c614679e49';
  fleet_data jsonb;
  bonus_data jsonb;
  driver_data jsonb;
  driver_id text;
  extras_data jsonb;
  payout_settings_data jsonb;
  payout_receipts_data jsonb;
begin
  if length(trim(coalesce(p_token, ''))) < 5
     or length(trim(p_token)) > 30 then
    return null;
  end if;

  select data into fleet_data
  from public.zippe_app_state
  where owner_id = v_owner_id
    and module = 'fleet';

  select data into bonus_data
  from public.zippe_app_state
  where owner_id = v_owner_id
    and module = 'driver_bonus';

  select d.value into driver_data
  from jsonb_array_elements(
    case
      when jsonb_typeof(fleet_data->'drivers') = 'array'
      then fleet_data->'drivers'
      else '[]'::jsonb
    end
  ) as d(value)
  where upper(trim(d.value->>'token')) = upper(trim(p_token))
    and coalesce((d.value->>'active')::boolean, false) = true
  limit 1;

  if driver_data is null then
    return null;
  end if;

  driver_id := driver_data->>'id';

  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
    into extras_data
  from jsonb_each(
    case
      when jsonb_typeof(bonus_data->'driverExtras') = 'object'
      then bonus_data->'driverExtras'
      else '{}'::jsonb
    end
  ) as e(key, value)
  where e.key = driver_id;

  payout_settings_data := case
    when jsonb_typeof(fleet_data->'payoutSettings') = 'object'
    then fleet_data->'payoutSettings'
    else '{}'::jsonb
  end;

  select coalesce(
    jsonb_agg(r.value - 'fileData'),
    '[]'::jsonb
  )
  into payout_receipts_data
  from jsonb_array_elements(
    case
      when jsonb_typeof(fleet_data->'payoutReceipts') = 'array'
      then fleet_data->'payoutReceipts'
      else '[]'::jsonb
    end
  ) as r(value)
  where r.value->>'driverId' = driver_id;

  return jsonb_build_object(
    'driver', driver_data,
    'fleetSettings', jsonb_build_object(
      'tier1RatePercent', fleet_data->'tier1RatePercent',
      'tier2RatePercent', fleet_data->'tier2RatePercent',
      'tier3RatePercent', fleet_data->'tier3RatePercent',
      'meta14Percent', fleet_data->'meta14Percent',
      'meta13Percent', fleet_data->'meta13Percent',
      'maxDropTolerancePercent', fleet_data->'maxDropTolerancePercent'
    ),
    'payoutSettings', jsonb_build_object(
      'releaseDay1', coalesce(payout_settings_data->'releaseDay1', '15'::jsonb),
      'releaseTime1', coalesce(payout_settings_data->'releaseTime1', '"08:00"'::jsonb),
      'releaseDay2', coalesce(payout_settings_data->'releaseDay2', '30'::jsonb),
      'releaseTime2', coalesce(payout_settings_data->'releaseTime2', '"08:00"'::jsonb),
      'deadlineDays', coalesce(payout_settings_data->'deadlineDays', '3'::jsonb),
      'payoutBases', jsonb_build_object(
        driver_id,
        coalesce(payout_settings_data #> array['payoutBases', driver_id], '{}'::jsonb)
      ),
      'payoutClosures', jsonb_build_object(
        driver_id,
        coalesce(payout_settings_data #> array['payoutClosures', driver_id], '{}'::jsonb)
      ),
      'manualReleases', coalesce((
        select jsonb_object_agg(e.key, e.value)
        from jsonb_each(
          case
            when jsonb_typeof(payout_settings_data->'manualReleases') = 'object'
            then payout_settings_data->'manualReleases'
            else '{}'::jsonb
          end
        ) as e(key, value)
        where split_part(e.key, '|', 1) = driver_id
      ), '{}'::jsonb),
      'previewReleases', coalesce((
        select jsonb_object_agg(e.key, e.value)
        from jsonb_each(
          case
            when jsonb_typeof(payout_settings_data->'previewReleases') = 'object'
            then payout_settings_data->'previewReleases'
            else '{}'::jsonb
          end
        ) as e(key, value)
        where split_part(e.key, '|', 1) = driver_id
      ), '{}'::jsonb)
    ),
    'payoutReceipts', coalesce(payout_receipts_data, '[]'::jsonb),
    'campaigns', coalesce((
      select jsonb_agg(c.value)
      from jsonb_array_elements(
        case
          when jsonb_typeof(bonus_data->'campaigns') = 'array'
          then bonus_data->'campaigns'
          else '[]'::jsonb
        end
      ) as c(value)
      where coalesce((c.value->>'active')::boolean, false) = true
        and (
          coalesce(c.value->>'targetMode', 'all') <> 'selected'
          or coalesce(c.value->'targetDriverIds', '[]'::jsonb) ? driver_id
        )
    ), '[]'::jsonb),
    'driverExtras', extras_data,
    'payoutRequests', coalesce((
      select jsonb_agg(p.value)
      from jsonb_array_elements(
        case
          when jsonb_typeof(bonus_data->'payoutRequests') = 'array'
          then bonus_data->'payoutRequests'
          else '[]'::jsonb
        end
      ) as p(value)
      where p.value->>'driverId' = driver_id
    ), '[]'::jsonb)
  );
end;
$function$;
