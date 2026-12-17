-- 1) El cliente cancela o cambia su cita desde la página (con un código secreto por cita).
-- 2) Lista de espera para días llenos.
-- Los avisos al barbero usan mb_mandar_aviso (06_avisos.sql).

alter table mb_citas add column if not exists token uuid not null default gen_random_uuid();
create unique index if not exists mb_citas_token on mb_citas (token);
alter table mb_citas add column if not exists cancelada_por text;

-- "mañana, 3:00 pm" / "sáb 20, 3:00 pm"
create or replace function mb_txt_cuando(p_fecha date, p_inicio time) returns text
language sql stable set search_path = public as $$
  select case when p_fecha = (now() at time zone 'America/Bogota')::date then 'hoy'
              when p_fecha = (now() at time zone 'America/Bogota')::date + 1 then 'mañana'
              else (array['dom','lun','mar','mié','jue','vie','sáb'])[extract(dow from p_fecha)::int + 1] || ' ' || extract(day from p_fecha) end
         || ', ' || ltrim(to_char(p_inicio, 'HH12:MI'), '0') || case when p_inicio < '12:00' then ' am' else ' pm' end;
$$;

create table if not exists mb_espera (
  id bigserial primary key,
  fecha date not null,
  servicio_id int references mb_servicios(id) on delete set null,
  nombre text not null,
  celular text not null,
  estado text not null default 'esperando' check (estado in ('esperando', 'avisado')),
  creado timestamptz not null default now(),
  unique (fecha, celular)
);
alter table mb_espera enable row level security;
drop policy if exists mb_espera_admin on mb_espera;
create policy mb_espera_admin on mb_espera for all to authenticated using (mb_es_admin()) with check (mb_es_admin());
revoke all on mb_espera from anon;
grant select, insert, update, delete on mb_espera to authenticated;
grant usage, select on sequence mb_espera_id_seq to authenticated;

create or replace function mb_txt_espera(p_fecha date) returns text
language sql stable security definer set search_path = public as $$
  select case count(*) when 0 then '' when 1 then ' · 1 en lista de espera' else ' · ' || count(*) || ' en lista de espera' end
    from mb_espera where fecha = p_fecha and estado = 'esperando';
$$;
revoke all on function mb_txt_espera(date) from public, anon, authenticated;

-- Aviso de reserva nueva (o cita cambiada de hora)
create or replace function mb_aviso_reserva() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_nom text;
  v_antes text := nullif(current_setting('mb.mover', true), '');
begin
  if new.origen <> 'web' then return new; end if;
  select split_part(nombre, ' ', 1) into v_nom from mb_clientes where id = new.cliente_id;
  if v_antes is not null then
    perform mb_mandar_aviso('🔁 Cambiaron una cita: ' || mb_txt_cuando(new.fecha, new.inicio),
      coalesce(v_nom, 'Un cliente') || ' · ' || new.servicio_nombre || ' · antes era ' || v_antes, new.fecha);
  else
    perform mb_mandar_aviso('💈 Nueva reserva: ' || mb_txt_cuando(new.fecha, new.inicio),
      coalesce(v_nom, 'Un cliente') || ' · ' || new.servicio_nombre || ' · $' || to_char(new.precio, 'FM999G999'), new.fecha);
  end if;
  return new;
exception when others then
  return new;
end;
$$;
revoke all on function mb_aviso_reserva() from public, anon, authenticated;

-- Reservar y devolver el código de la cita
create or replace function mb_reservar_cita(p_servicio int, p_fecha date, p_inicio time, p_nombre text, p_celular text, p_acepta boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  v := mb_reservar(p_servicio, p_fecha, p_inicio, p_nombre, p_celular, p_acepta);
  return v || jsonb_build_object('token', (select token from mb_citas where id = (v->>'id')::bigint));
end;
$$;
revoke all on function mb_reservar_cita(int, date, time, text, text, boolean) from public;
grant execute on function mb_reservar_cita(int, date, time, text, text, boolean) to anon, authenticated;

-- Las citas que el cliente tiene guardadas en su celular
create or replace function mb_mis_citas(p_tokens uuid[])
returns table (token uuid, servicio_id int, servicio_nombre text, fecha date, inicio time, precio int, estado text, se_puede_cambiar boolean)
language sql stable security definer set search_path = public as $$
  select c.token, c.servicio_id, c.servicio_nombre, c.fecha, c.inicio, c.precio, c.estado,
         (c.fecha + c.inicio) - make_interval(mins => coalesce((select (valor->>'cancelar_min')::int from mb_config where clave = 'reservas'), 15))
           > (now() at time zone 'America/Bogota')
    from mb_citas c
   where c.token = any (p_tokens[1:10])
     and c.fecha >= (now() at time zone 'America/Bogota')::date
   order by c.fecha, c.inicio;
$$;
revoke all on function mb_mis_citas(uuid[]) from public;
grant execute on function mb_mis_citas(uuid[]) to anon, authenticated;

create or replace function mb_cita_por_token(p_token uuid) returns mb_citas
language plpgsql security definer set search_path = public as $$
declare c mb_citas; v_min int;
begin
  select * into c from mb_citas where token = p_token for update;
  if not found then raise exception 'No encontramos esa cita.'; end if;
  if c.estado <> 'confirmada' then raise exception 'Esa cita ya no está activa.'; end if;
  v_min := coalesce((select (valor->>'cancelar_min')::int from mb_config where clave = 'reservas'), 15);
  if (c.fecha + c.inicio) - make_interval(mins => v_min) <= (now() at time zone 'America/Bogota') then
    raise exception 'Ya es muy tarde para cambiarla en línea (hasta % min antes). Escríbele al barbero.', v_min; end if;
  return c;
end;
$$;
revoke all on function mb_cita_por_token(uuid) from public, anon, authenticated;

create or replace function mb_cancelar_cita(p_token uuid) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare c mb_citas; v_nom text;
begin
  c := mb_cita_por_token(p_token);
  update mb_citas set estado = 'cancelada', cancelada_por = 'cliente' where id = c.id;
  select split_part(nombre, ' ', 1) into v_nom from mb_clientes where id = c.cliente_id;
  begin
    perform mb_mandar_aviso('❌ Cancelaron: ' || mb_txt_cuando(c.fecha, c.inicio),
      coalesce(v_nom, 'Un cliente') || ' · ' || c.servicio_nombre || ' · la hora quedó libre' || mb_txt_espera(c.fecha), c.fecha);
  exception when others then null;
  end;
  return true;
end;
$$;
revoke all on function mb_cancelar_cita(uuid) from public;
grant execute on function mb_cancelar_cita(uuid) to anon, authenticated;

-- Cambiar de hora: cancela la vieja y reserva la nueva en un solo paso (si la nueva falla, no cambia nada)
create or replace function mb_mover_cita(p_token uuid, p_fecha date, p_inicio time) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c mb_citas; k mb_clientes; v jsonb;
begin
  c := mb_cita_por_token(p_token);
  select * into k from mb_clientes where id = c.cliente_id;
  if not found then raise exception 'No encontramos tus datos. Haz una reserva nueva.'; end if;
  update mb_citas set estado = 'cancelada', cancelada_por = 'cambio' where id = c.id;
  perform set_config('mb.mover', mb_txt_cuando(c.fecha, c.inicio) || mb_txt_espera(c.fecha), true);
  v := mb_reservar(c.servicio_id, p_fecha, p_inicio, k.nombre, k.celular, k.acepta_wa);
  perform set_config('mb.mover', '', true);
  return v || jsonb_build_object('token', (select token from mb_citas where id = (v->>'id')::bigint));
end;
$$;
revoke all on function mb_mover_cita(uuid, date, time) from public;
grant execute on function mb_mover_cita(uuid, date, time) to anon, authenticated;

-- Anotarse en la lista de espera de un día
create or replace function mb_anotar_espera(p_fecha date, p_servicio int, p_nombre text, p_celular text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_nom text := left(btrim(coalesce(p_nombre, '')), 60);
  v_cel text := regexp_replace(coalesce(p_celular, ''), '\D', '', 'g');
  v_hoy date := (now() at time zone 'America/Bogota')::date;
  v_serv text;
begin
  if length(v_cel) = 12 and v_cel like '57%' then v_cel := substr(v_cel, 3); end if;
  if length(v_nom) < 2 then raise exception 'Escribe tu nombre.'; end if;
  if v_cel !~ '^3\d{9}$' then raise exception 'Escribe tu celular de 10 dígitos.'; end if;
  if p_fecha < v_hoy or p_fecha > v_hoy + 30 then raise exception 'Escoge un día de las próximas semanas.'; end if;
  if (select count(*) from mb_espera where celular = v_cel and fecha >= v_hoy) >= 3 then
    raise exception 'Ya estás en 3 listas de espera.'; end if;
  insert into mb_espera (fecha, servicio_id, nombre, celular) values (p_fecha, p_servicio, v_nom, v_cel)
  on conflict (fecha, celular) do update set nombre = excluded.nombre, servicio_id = excluded.servicio_id, estado = 'esperando';
  select nombre into v_serv from mb_servicios where id = p_servicio;
  begin
    perform mb_mandar_aviso('📝 Lista de espera: ' || (array['dom','lun','mar','mié','jue','vie','sáb'])[extract(dow from p_fecha)::int + 1] || ' ' || extract(day from p_fecha),
      split_part(v_nom, ' ', 1) || coalesce(' · ' || v_serv, '') || ' quiere un cupo si alguien cancela', p_fecha);
  exception when others then null;
  end;
  return true;
end;
$$;
revoke all on function mb_anotar_espera(date, int, text, text) from public;
grant execute on function mb_anotar_espera(date, int, text, text) to anon, authenticated;

select 'mis citas y lista de espera listas' as resultado;
