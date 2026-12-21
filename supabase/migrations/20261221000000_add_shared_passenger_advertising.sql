-- Publicidade compartilhada da Área do Passageiro Zippê Pass.
-- A leitura é pública; a publicação e o envio de banners ficam restritos
-- ao usuário administrativo que já possui o módulo fleet no estado da aplicação.

create table if not exists public.zippe_public_ads (
  id smallint primary key default 1 check (id = 1),
  config jsonb not null default '{"type":"off"}'::jsonb,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now(),
  constraint zippe_public_ads_config_object check (jsonb_typeof(config) = 'object')
);

alter table public.zippe_public_ads enable row level security;
grant select on public.zippe_public_ads to anon, authenticated;
grant insert, update on public.zippe_public_ads to authenticated;

drop policy if exists "Publicidade visível para todos" on public.zippe_public_ads;
create policy "Publicidade visível para todos"
  on public.zippe_public_ads for select to anon, authenticated
  using (true);

drop policy if exists "Administradores Zippê podem publicar publicidade" on public.zippe_public_ads;
create policy "Administradores Zippê podem publicar publicidade"
  on public.zippe_public_ads for all to authenticated
  using (
    exists (
      select 1 from public.zippe_app_state s
      where s.owner_id = auth.uid() and s.module = 'fleet'
    )
  )
  with check (
    exists (
      select 1 from public.zippe_app_state s
      where s.owner_id = auth.uid() and s.module = 'fleet'
    )
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('zippe-public-ads', 'zippe-public-ads', true, 4194304, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Banners Zippê públicos podem ser vistos" on storage.objects;
create policy "Banners Zippê públicos podem ser vistos"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'zippe-public-ads');

drop policy if exists "Administradores Zippê podem enviar banners" on storage.objects;
create policy "Administradores Zippê podem enviar banners"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'zippe-public-ads'
    and exists (
      select 1 from public.zippe_app_state s
      where s.owner_id = auth.uid() and s.module = 'fleet'
    )
  );

drop policy if exists "Administradores Zippê podem atualizar banners" on storage.objects;
create policy "Administradores Zippê podem atualizar banners"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'zippe-public-ads'
    and exists (
      select 1 from public.zippe_app_state s
      where s.owner_id = auth.uid() and s.module = 'fleet'
    )
  )
  with check (
    bucket_id = 'zippe-public-ads'
    and exists (
      select 1 from public.zippe_app_state s
      where s.owner_id = auth.uid() and s.module = 'fleet'
    )
  );

drop policy if exists "Administradores Zippê podem remover banners" on storage.objects;
create policy "Administradores Zippê podem remover banners"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'zippe-public-ads'
    and exists (
      select 1 from public.zippe_app_state s
      where s.owner_id = auth.uid() and s.module = 'fleet'
    )
  );
