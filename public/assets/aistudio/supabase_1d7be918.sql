-- APPCC Ventilla · base de datos completa (se puede repetir). Ejecutar entero en Supabase > SQL Editor.
-- ANTES: Authentication > Users > Add user (p. ej. planta@tudominio.com, "Auto Confirm").
-- DESPUÉS de ejecutar: el último bloque autoriza ese usuario (cambia el email).
begin;

create table if not exists public.registros (
  id bigint generated always as identity primary key,
  point_id text not null,
  ts bigint not null,
  payload jsonb not null default '{}'::jsonb,
  instalacion_id text
);
alter table public.registros add column if not exists created_at timestamptz not null default now();
alter table public.registros add column if not exists updated_at timestamptz not null default now();
create index if not exists registros_point_id_idx on public.registros (point_id);
create index if not exists registros_ts_idx on public.registros (ts desc);
create or replace function public.appcc_set_updated_at() returns trigger language plpgsql as
$$ begin new.updated_at = now(); return new; end $$;
drop trigger if exists registros_updated_at on public.registros;
create trigger registros_updated_at before update on public.registros
  for each row execute function public.appcc_set_updated_at();
do $$ begin alter publication supabase_realtime add table public.registros;
exception when others then null; end $$;

create unique index if not exists registros_point_ts_uidx on public.registros (point_id, ts);
drop index if exists public.registros_point_id_uidx;

create table if not exists public.appcc_usuarios (user_id uuid primary key);
alter table public.appcc_usuarios enable row level security;
revoke all on public.appcc_usuarios from anon, authenticated;

create or replace function public.appcc_autorizado() returns boolean
language sql stable security definer set search_path = public as
$$ select exists(select 1 from public.appcc_usuarios where user_id = auth.uid()) $$;

alter table public.registros enable row level security;
do $$ declare p record; begin
  for p in select policyname from pg_policies where schemaname='public' and tablename='registros' loop
    execute format('drop policy %I on public.registros', p.policyname);
  end loop;
end $$;
revoke all on public.registros from anon, authenticated;
grant select, insert, update on public.registros to authenticated;

create policy appcc_leer on public.registros for select to authenticated
  using (public.appcc_autorizado());
create policy appcc_crear on public.registros for insert to authenticated
  with check (public.appcc_autorizado() and point_id <> 'factory_reset');
create policy appcc_editar on public.registros for update to authenticated
  using (public.appcc_autorizado())
  with check (public.appcc_autorizado() and point_id <> 'factory_reset');
-- Sin política ni permiso de borrado.

-- Historial: cada cambio guarda la versión anterior.
create table if not exists public.registros_historial (
  hid bigint generated always as identity primary key,
  operacion text not null,
  cambiado_en timestamptz not null default now(),
  cambiado_por uuid,
  anterior jsonb not null
);
alter table public.registros_historial enable row level security;
revoke all on public.registros_historial from anon, authenticated;

create or replace function public.appcc_guardar_historial() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.registros_historial(operacion, cambiado_por, anterior)
  values (tg_op, auth.uid(), to_jsonb(old));
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists registros_historial_trg on public.registros;
create trigger registros_historial_trg before update or delete on public.registros
  for each row execute function public.appcc_guardar_historial();

-- La vista de resumen respetaba los permisos del propietario, no los del usuario.
do $$ begin
  if to_regclass('public.v_registros_resumen') is not null then
    alter view public.v_registros_resumen set (security_invoker = on);
    revoke all on public.v_registros_resumen from anon, authenticated;
    grant select on public.v_registros_resumen to authenticated;
  end if;
end $$;

-- Quita PIN en claro guardados por versiones anteriores.
update public.registros set payload = payload - '_plainPinOnce' where payload ? '_plainPinOnce';

commit;

-- Autorizar el usuario de planta (cambia el email). Debe decir "INSERT 0 1".
insert into public.appcc_usuarios
select id from auth.users where email = 'planta@tudominio.com'
on conflict do nothing;
