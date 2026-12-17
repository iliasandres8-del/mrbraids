-- Avisos push al celular del barbero cada vez que alguien reserva desde la página.
-- La llave privada VAPID se guarda aparte en el Vault con el nombre 'vapid_d' (no va en el repo):
--   select vault.create_secret('<llave>', 'vapid_d');
create extension if not exists pg_net;

create table if not exists mb_push (
  endpoint text primary key,
  p256dh text not null,
  auth text not null,
  equipo text,
  creado timestamptz not null default now()
);
alter table mb_push enable row level security;
drop policy if exists mb_push_admin on mb_push;
create policy mb_push_admin on mb_push for all to authenticated using (mb_es_admin()) with check (mb_es_admin());
revoke all on mb_push from anon;
grant select, insert, update, delete on mb_push to authenticated;

create or replace function mb_mandar_aviso(p_titulo text, p_cuerpo text, p_fecha date default null) returns bigint
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_d text := (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_d' limit 1);
  v_subs jsonb;
begin
  if v_d is null then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth)), '[]')
    into v_subs from (select * from mb_push order by creado desc limit 10) p;
  if jsonb_array_length(v_subs) = 0 then return null; end if;
  return net.http_post(
    url := 'https://mrbraids.pages.dev/api/aviso',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := jsonb_build_object('vapid_d', v_d, 'subs', v_subs, 'titulo', p_titulo, 'cuerpo', p_cuerpo, 'fecha', p_fecha::text),
    timeout_milliseconds := 10000);
end;
$$;
revoke all on function mb_mandar_aviso(text, text, date) from public, anon, authenticated;

create or replace function mb_aviso_reserva() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_nom text;
  v_dia text;
  v_hora text;
  v_hoy date := (now() at time zone 'America/Bogota')::date;
begin
  if new.origen <> 'web' then return new; end if;
  select split_part(nombre, ' ', 1) into v_nom from mb_clientes where id = new.cliente_id;
  v_dia := case when new.fecha = v_hoy then 'hoy'
                when new.fecha = v_hoy + 1 then 'mañana'
                else (array['dom','lun','mar','mié','jue','vie','sáb'])[extract(dow from new.fecha)::int + 1] || ' ' || extract(day from new.fecha) end;
  v_hora := ltrim(to_char(new.inicio, 'HH12:MI'), '0') || case when new.inicio < '12:00' then ' am' else ' pm' end;
  perform mb_mandar_aviso('💈 Nueva reserva: ' || v_dia || ', ' || v_hora,
    coalesce(v_nom, 'Un cliente') || ' · ' || new.servicio_nombre || ' · $' || to_char(new.precio, 'FM999G999'),
    new.fecha);
  return new;
exception when others then
  return new; -- un aviso fallido nunca debe tumbar una reserva
end;
$$;
revoke all on function mb_aviso_reserva() from public, anon, authenticated;

-- Botón "Mandar prueba" del panel (solo admins).
create or replace function mb_aviso_prueba() returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not mb_es_admin() then raise exception 'Sin permiso'; end if;
  return mb_mandar_aviso('💈 Prueba de avisos', 'Así te va a llegar cada reserva nueva.', null) is not null;
end;
$$;
revoke all on function mb_aviso_prueba() from public, anon;
grant execute on function mb_aviso_prueba() to authenticated;

drop trigger if exists mb_aviso_reserva on mb_citas;
create trigger mb_aviso_reserva after insert on mb_citas for each row execute function mb_aviso_reserva();

select 'avisos listos' as resultado;
