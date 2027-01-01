create or replace function public.zippe_public_driver_lookup_with_payout(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner_id uuid := '9879ef96-1d89-4932-8273-63c614679e49';
  v_fleet jsonb;
  v_result jsonb;
  v_driver_id text;
  v_payout_settings jsonb;
  v_payout_receipts jsonb;
begin
  if length(trim(coalesce(p_token, ''))) < 5
     or length(trim(p_token)) > 30 then
    return null;
  end if;

  v_result := public.zippe_public_driver_lookup(p_token);
  if v_result is null then
    return null;
  end if;

  v_driver_id := v_result->'driver'->>'id';

  select data into v_fleet
  from public.zippe_app_state
  where owner_id = v_owner_id
    and module = 'fleet';

  v_payout_settings := case
    when jsonb_typeof(v_fleet->'payoutSettings') = 'object'
    then v_fleet->'payoutSettings'
    else '{}'::jsonb
  end;

  select coalesce(
    jsonb_agg(r.value - 'fileData' order by coalesce(r.value->>'submittedAt', '') desc),
    '[]'::jsonb
  )
  into v_payout_receipts
  from jsonb_array_elements(
    case
      when jsonb_typeof(v_fleet->'payoutReceipts') = 'array'
      then v_fleet->'payoutReceipts'
      else '[]'::jsonb
    end
  ) as r(value)
  where r.value->>'driverId' = v_driver_id;

  return v_result || jsonb_build_object(
    'payoutSettings', jsonb_build_object(
      'releaseDay1', coalesce(v_payout_settings->'releaseDay1', '15'::jsonb),
      'releaseTime1', coalesce(v_payout_settings->'releaseTime1', '"08:00"'::jsonb),
      'releaseDay2', coalesce(v_payout_settings->'releaseDay2', '30'::jsonb),
      'releaseTime2', coalesce(v_payout_settings->'releaseTime2', '"08:00"'::jsonb),
      'deadlineDays', coalesce(v_payout_settings->'deadlineDays', '3'::jsonb),
      'payoutBases', jsonb_build_object(
        v_driver_id,
        coalesce(v_payout_settings #> array['payoutBases', v_driver_id], '{}'::jsonb)
      ),
      'payoutClosures', jsonb_build_object(
        v_driver_id,
        coalesce(v_payout_settings #> array['payoutClosures', v_driver_id], '{}'::jsonb)
      ),
      'manualReleases', coalesce((
        select jsonb_object_agg(e.key, e.value)
        from jsonb_each(
          case
            when jsonb_typeof(v_payout_settings->'manualReleases') = 'object'
            then v_payout_settings->'manualReleases'
            else '{}'::jsonb
          end
        ) as e(key, value)
        where split_part(e.key, '|', 1) = v_driver_id
      ), '{}'::jsonb),
      'previewReleases', coalesce((
        select jsonb_object_agg(e.key, e.value)
        from jsonb_each(
          case
            when jsonb_typeof(v_payout_settings->'previewReleases') = 'object'
            then v_payout_settings->'previewReleases'
            else '{}'::jsonb
          end
        ) as e(key, value)
        where split_part(e.key, '|', 1) = v_driver_id
      ), '{}'::jsonb)
    ),
    'payoutReceipts', coalesce(v_payout_receipts, '[]'::jsonb)
  );
end;
$function$;
