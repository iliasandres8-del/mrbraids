-- Mr. Braids: base de datos de reservas (proyecto mrbraids)
create table if not exists mb_admins (email text primary key);

create table if not exists mb_servicios (
  id serial primary key,
  nombre text not null,
  duracion_min int not null check (duracion_min between 5 and 240),
  precio int not null check (precio >= 0),
  orden int not null default 0,
  activo boolean not null default true
);

create table if not exists mb_horario (
  dia int primary key check (dia between 0 and 6),
  abre time,
  cierra time,
  activo boolean not null default true
);

create table if not exists mb_descansos (
  id serial primary key,
  dia int not null check (dia between 0 and 6),
  inicio time not null,
  fin time not null
);

create table if not exists mb_bloqueos (
  id bigserial primary key,
  fecha date not null,
  inicio time not null,
  fin time not null,
  motivo text,
  creado timestamptz not null default now()
);

create table if not exists mb_clientes (
  id bigserial primary key,
  nombre text not null,
  celular text not null unique,
  acepta_wa boolean not null default false,
  acepta_wa_fecha timestamptz,
  cumple date,
  nota text,
  creado timestamptz not null default now()
);

create table if not exists mb_citas (
  id bigserial primary key,
  cliente_id bigint references mb_clientes(id) on delete set null,
  servicio_id int references mb_servicios(id),
  servicio_nombre text not null,
  fecha date not null,
  inicio time not null,
  fin time not null,
  precio int not null default 0,
  estado text not null default 'confirmada' check (estado in ('confirmada','atendida','no_vino','cancelada')),
  origen text not null default 'web' check (origen in ('web','manual')),
  creado timestamptz not null default now()
);
create index if not exists mb_citas_fecha on mb_citas (fecha, inicio);

create table if not exists mb_gastos (
  id bigserial primary key,
  fecha date not null default current_date,
  concepto text not null,
  valor int not null check (valor > 0),
  creado timestamptz not null default now()
);

create table if not exists mb_config (
  clave text primary key,
  valor jsonb not null
);

create or replace function mb_es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from mb_admins where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

alter table mb_admins enable row level security;
alter table mb_servicios enable row level security;
alter table mb_horario enable row level security;
alter table mb_descansos enable row level security;
alter table mb_bloqueos enable row level security;
alter table mb_clientes enable row level security;
alter table mb_citas enable row level security;
alter table mb_gastos enable row level security;
alter table mb_config enable row level security;

create policy mb_serv_leer on mb_servicios for select to anon, authenticated using (activo or mb_es_admin());
create policy mb_hor_leer on mb_horario for select to anon, authenticated using (true);
create policy mb_desc_leer on mb_descansos for select to anon, authenticated using (true);
create policy mb_config_publica on mb_config for select to anon, authenticated using (clave in ('reservas','negocio'));

create policy mb_serv_admin on mb_servicios for all to authenticated using (mb_es_admin()) with check (mb_es_admin());
create policy mb_hor_admin on mb_horario for all to authenticated using (mb_es_admin()) with check (mb_es_admin());
create policy mb_desc_admin on mb_descansos for all to authenticated using (mb_es_admin()) with check (mb_es_admin());
create policy mb_bloq_admin on mb_bloqueos for all to authenticated using (mb_es_admin()) with check (mb_es_admin());
create policy mb_cli_admin on mb_clientes for all to authenticated using (mb_es_admin()) with check (mb_es_admin());
create policy mb_citas_admin on mb_citas for all to authenticated using (mb_es_admin()) with check (mb_es_admin());
create policy mb_gastos_admin on mb_gastos for all to authenticated using (mb_es_admin()) with check (mb_es_admin());
create policy mb_config_admin on mb_config for all to authenticated using (mb_es_admin()) with check (mb_es_admin());
create policy mb_admins_admin on mb_admins for select to authenticated using (mb_es_admin());

-- permisos de la API (el proyecto no da acceso automático a tablas nuevas)
grant usage on schema public to anon, authenticated;
grant select on mb_servicios, mb_horario, mb_descansos, mb_config to anon;
grant select, insert, update, delete on mb_servicios, mb_horario, mb_descansos, mb_bloqueos, mb_clientes, mb_citas, mb_gastos, mb_config to authenticated;
grant select on mb_admins to authenticated;
grant usage, select on all sequences in schema public to authenticated;

create or replace function mb_ocupado(p_desde date, p_dias int default 14)
returns table (fecha date, inicio time, fin time)
language sql stable security definer set search_path = public as $$
  select c.fecha, c.inicio, c.fin from mb_citas c
   where c.fecha between p_desde and p_desde + least(greatest(p_dias, 0), 60)
     and c.estado in ('confirmada', 'atendida')
  union all
  select b.fecha, b.inicio, b.fin from mb_bloqueos b
   where b.fecha between p_desde and p_desde + least(greatest(p_dias, 0), 60);
$$;

create or replace function mb_reservar(p_servicio int, p_fecha date, p_inicio time, p_nombre text, p_celular text, p_acepta boolean)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s mb_servicios;
  h mb_horario;
  v_fin time;
  v_cel text := regexp_replace(coalesce(p_celular, ''), '\D', '', 'g');
  v_nom text := left(btrim(coalesce(p_nombre, '')), 60);
  v_cli bigint;
  v_id bigint;
  v_ahora timestamp := (now() at time zone 'America/Bogota');
begin
  if coalesce((select (valor->>'activas')::boolean from mb_config where clave = 'reservas'), true) = false then
    raise exception 'Las reservas en línea están cerradas por ahora. Escríbele al barbero.'; end if;
  if length(v_nom) < 2 then raise exception 'Escribe tu nombre.'; end if;
  if v_cel ~ '^57\d{10}$' then v_cel := substr(v_cel, 3); end if;
  if v_cel !~ '^3\d{9}$' then raise exception 'Escribe un celular de 10 dígitos que empiece por 3.'; end if;
  select * into s from mb_servicios where id = p_servicio and activo;
  if not found then raise exception 'Ese servicio no está disponible.'; end if;
  if p_fecha < v_ahora::date or p_fecha > v_ahora::date + 30 then raise exception 'Escoge un día dentro de los próximos 30 días.'; end if;
  if (p_fecha + p_inicio) < v_ahora + interval '15 minutes' then raise exception 'Esa hora ya pasó. Escoge otra.'; end if;
  select * into h from mb_horario where dia = extract(dow from p_fecha)::int;
  if not found or not h.activo or h.abre is null then raise exception 'Ese día no se atiende.'; end if;
  v_fin := p_inicio + make_interval(mins => s.duracion_min);
  if p_inicio < h.abre or v_fin > h.cierra or v_fin <= p_inicio then raise exception 'Esa hora está fuera del horario.'; end if;
  if exists (select 1 from mb_descansos d where d.dia = h.dia and p_inicio < d.fin and v_fin > d.inicio) then
    raise exception 'Esa hora cae en el descanso. Escoge otra.'; end if;
  perform pg_advisory_xact_lock(hashtext('mb_citas_' || p_fecha::text));
  if exists (select 1 from mb_ocupado(p_fecha, 0) o where o.fecha = p_fecha and p_inicio < o.fin and v_fin > o.inicio) then
    raise exception 'Esa hora se acaba de ocupar. Escoge otra.'; end if;
  insert into mb_clientes (nombre, celular, acepta_wa, acepta_wa_fecha)
    values (v_nom, v_cel, coalesce(p_acepta, false), case when p_acepta then now() end)
  on conflict (celular) do update set nombre = excluded.nombre,
    acepta_wa = mb_clientes.acepta_wa or excluded.acepta_wa,
    acepta_wa_fecha = coalesce(mb_clientes.acepta_wa_fecha, excluded.acepta_wa_fecha)
  returning id into v_cli;
  if (select count(*) from mb_citas where cliente_id = v_cli and estado = 'confirmada' and fecha >= v_ahora::date) >= 3 then
    raise exception 'Ya tienes 3 citas pendientes. Escríbele al barbero para reservar más.'; end if;
  insert into mb_citas (cliente_id, servicio_id, servicio_nombre, fecha, inicio, fin, precio, origen)
    values (v_cli, s.id, s.nombre, p_fecha, p_inicio, v_fin, s.precio, 'web')
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'servicio', s.nombre, 'fecha', p_fecha, 'inicio', p_inicio, 'fin', v_fin, 'precio', s.precio);
end;
$$;

revoke all on function mb_reservar(int, date, time, text, text, boolean) from public;
grant execute on function mb_reservar(int, date, time, text, text, boolean) to anon, authenticated;
grant execute on function mb_ocupado(date, int) to anon, authenticated;
grant execute on function mb_es_admin() to anon, authenticated;

insert into mb_servicios (nombre, duracion_min, precio, orden) values
 ('Corte', 40, 20000, 1), ('Corte con Barba', 40, 24000, 2), ('Corte con Barba y Cejas', 40, 26000, 3),
 ('Corte con Cejas', 40, 22000, 4), ('Corte Niño', 40, 20000, 5), ('Barba', 10, 4000, 6), ('Cejas', 5, 3000, 7);
insert into mb_horario (dia, abre, cierra, activo) values
 (0, '08:00', '23:00', true), (1, '07:00', '18:00', true), (2, null, null, false), (3, '16:00', '21:00', true),
 (4, '10:00', '21:00', true), (5, '11:00', '20:00', true), (6, '10:00', '21:00', true)
on conflict (dia) do nothing;
insert into mb_descansos (dia, inicio, fin) values (5, '15:40', '16:20'), (6, '16:00', '16:40');
insert into mb_config (clave, valor) values
 ('mensajes', '{"recordatorio": true, "te_extranamos": true, "resena": true, "cumple": false, "dias_extranamos": 28, "horas_recordatorio": 2}'),
 ('reservas', '{"activas": true, "cancelar_min": 15, "dias_adelante": 30, "paso_min": 20}'),
 ('negocio', '{"nombre": "Mr. Braids", "barbero": "Stiver", "direccion": "Casa 23, Manzana 1, Calle 75 — Conjunto Manantiales del Sevilla, Cra. 12 #74, Soledad", "lat": 10.903081, "lng": -74.8137597}')
on conflict (clave) do nothing;

select 'listo' as resultado, (select count(*) from mb_servicios) as servicios, (select count(*) from mb_horario) as dias;
