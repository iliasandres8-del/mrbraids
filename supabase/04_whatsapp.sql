-- Mensajes automáticos de WhatsApp (API oficial de Meta, WhatsApp Cloud API).
-- Cada 10 minutos pg_cron corre mb_wa_tick(): busca a quién le toca mensaje y lo manda con pg_net.
-- El token de Meta NO va aquí: se guarda en Vault con el nombre 'wa_token' (lo pone Andrés a mano).
-- Queda apagado ("activo": false) y en modo prueba hasta que Meta apruebe todo.

create extension if not exists pg_net;
create extension if not exists pg_cron;

insert into mb_config (clave, valor) values ('whatsapp', '{
  "activo": false,
  "prueba": true,
  "prueba_cel": "",
  "phone_id": "",
  "idioma": "es",
  "link_reservas": "https://iliasandres8-del.github.io/mrbraids/",
  "link_resena": "",
  "hora_desde": 9,
  "hora_hasta": 19,
  "max_por_vuelta": 15
}'::jsonb) on conflict (clave) do nothing;

create table if not exists mb_mensajes (
  id bigserial primary key,
  tipo text not null check (tipo in ('recordatorio','te_extranamos','resena','cumple')),
  cliente_id bigint references mb_clientes(id) on delete set null,
  cita_id bigint references mb_citas(id) on delete set null,
  celular text not null,
  prueba boolean not null default false,
  estado text not null default 'enviando' check (estado in ('enviando','enviado','error')),
  request_id bigint,
  respuesta text,
  creado timestamptz not null default now()
);
create unique index if not exists mb_mensajes_cita_tipo on mb_mensajes (cita_id, tipo) where cita_id is not null;
create index if not exists mb_mensajes_cliente on mb_mensajes (cliente_id, tipo, creado desc);

alter table mb_mensajes enable row level security;
drop policy if exists mb_mensajes_admin on mb_mensajes;
create policy mb_mensajes_admin on mb_mensajes for select to authenticated using (mb_es_admin());
grant select on mb_mensajes to authenticated;

-- Manda una plantilla aprobada. Devuelve el id de la petición de pg_net.
create or replace function mb_wa_mandar(p_cel text, p_plantilla text, p_params text[])
returns bigint language plpgsql security definer set search_path = public, extensions as $$
declare
  w jsonb := (select valor from mb_config where clave = 'whatsapp');
  v_token text := (select decrypted_secret from vault.decrypted_secrets where name = 'wa_token' limit 1);
  v_params jsonb := coalesce((select jsonb_agg(jsonb_build_object('type','text','text',x)) from unnest(p_params) x), '[]'::jsonb);
  v_body jsonb;
begin
  if v_token is null or coalesce(w->>'phone_id','') = '' then
    raise exception 'Falta el token (Vault: wa_token) o el phone_id de WhatsApp.';
  end if;
  v_body := jsonb_build_object(
    'messaging_product','whatsapp',
    'to', '57' || p_cel,
    'type','template',
    'template', jsonb_build_object(
      'name', p_plantilla,
      'language', jsonb_build_object('code', coalesce(w->>'idioma','es')),
      'components', case when jsonb_array_length(v_params) = 0 then '[]'::jsonb
                    else jsonb_build_array(jsonb_build_object('type','body','parameters', v_params)) end));
  return net.http_post(
    url := 'https://graph.facebook.com/v21.0/' || (w->>'phone_id') || '/messages',
    body := v_body,
    headers := jsonb_build_object('Authorization','Bearer ' || v_token, 'Content-Type','application/json'),
    timeout_milliseconds := 10000);
end $$;
revoke all on function mb_wa_mandar(text, text, text[]) from public, anon, authenticated;

create or replace function mb_wa_tick() returns int
language plpgsql security definer set search_path = public, extensions as $$
declare
  w jsonb := (select valor from mb_config where clave = 'whatsapp');
  m jsonb := (select valor from mb_config where clave = 'mensajes');
  ahora timestamp := (now() at time zone 'America/Bogota');
  hoy date := ahora::date;
  hora int := extract(hour from ahora);
  prueba boolean := coalesce((w->>'prueba')::boolean, true);
  cel_prueba text := regexp_replace(coalesce(w->>'prueba_cel',''), '\D', '', 'g');
  tope int := coalesce((w->>'max_por_vuelta')::int, 15);
  horas_rec int := coalesce((m->>'horas_recordatorio')::int, 2);
  dias int := coalesce((m->>'dias_extranamos')::int, 28);
  hay_franja boolean := hora >= coalesce((w->>'hora_desde')::int, 9) and hora < coalesce((w->>'hora_hasta')::int, 19);
  r record;
  n int := 0;
  destino text;
begin
  -- 1) Actualizar el estado de lo que ya se mandó con la respuesta de Meta.
  update mb_mensajes x set
    estado = case when h.status_code between 200 and 299 then 'enviado' else 'error' end,
    respuesta = left(coalesce(h.content, h.error_msg, ''), 500)
  from net._http_response h
  where x.estado = 'enviando' and x.request_id = h.id;

  if not coalesce((w->>'activo')::boolean, false) then return 0; end if;
  if prueba then
    if cel_prueba ~ '^57' then cel_prueba := substr(cel_prueba, 3); end if;
    if cel_prueba !~ '^3\d{9}$' then return 0; end if;
  end if;

  -- 2) Recordatorio: citas confirmadas que empiezan dentro de las próximas N horas.
  if coalesce((m->>'recordatorio')::boolean, false) then
    for r in
      select c.id cita, k.id cliente, k.celular, split_part(k.nombre,' ',1) nombre, c.inicio, c.servicio_nombre
      from mb_citas c join mb_clientes k on k.id = c.cliente_id
      where c.estado = 'confirmada' and k.acepta_wa and k.celular ~ '^3\d{9}$'
        and (c.fecha + c.inicio) > ahora
        and (c.fecha + c.inicio) <= ahora + make_interval(hours => horas_rec)
        and not exists (select 1 from mb_mensajes x where x.cita_id = c.id and x.tipo = 'recordatorio')
      order by c.fecha, c.inicio limit tope
    loop
      destino := case when prueba then cel_prueba else r.celular end;
      insert into mb_mensajes (tipo, cliente_id, cita_id, celular, prueba, request_id)
      values ('recordatorio', r.cliente, r.cita, destino, prueba,
              mb_wa_mandar(destino, 'mb_recordatorio', array[r.nombre, to_char(r.inicio, 'HH12:MI AM'), r.servicio_nombre]));
      n := n + 1;
    end loop;
  end if;

  if not hay_franja then return n; end if;

  -- 3) Reseña: citas atendidas hoy que terminaron hace más de 30 minutos (una vez por cliente).
  if coalesce((m->>'resena')::boolean, false) and coalesce(w->>'link_resena','') <> '' then
    for r in
      select c.id cita, k.id cliente, k.celular, split_part(k.nombre,' ',1) nombre
      from mb_citas c join mb_clientes k on k.id = c.cliente_id
      where c.estado = 'atendida' and c.fecha = hoy and (c.fecha + c.fin) < ahora - interval '30 minutes'
        and k.acepta_wa and k.celular ~ '^3\d{9}$'
        and not exists (select 1 from mb_mensajes x where x.cliente_id = k.id and x.tipo = 'resena')
      limit tope
    loop
      destino := case when prueba then cel_prueba else r.celular end;
      insert into mb_mensajes (tipo, cliente_id, cita_id, celular, prueba, request_id)
      values ('resena', r.cliente, r.cita, destino, prueba,
              mb_wa_mandar(destino, 'mb_resena', array[r.nombre, w->>'link_resena']));
      n := n + 1;
    end loop;
  end if;

  -- 4) "Te extrañamos": clientes que llevan N días sin venir y no tienen cita pendiente.
  if coalesce((m->>'te_extranamos')::boolean, false) then
    for r in
      select k.id cliente, k.celular, split_part(k.nombre,' ',1) nombre
      from mb_clientes k
      where k.acepta_wa and k.celular ~ '^3\d{9}$'
        and (select max(fecha) from mb_citas c where c.cliente_id = k.id and c.estado = 'atendida') <= hoy - dias
        and not exists (select 1 from mb_citas c where c.cliente_id = k.id and c.estado = 'confirmada' and c.fecha >= hoy)
        and not exists (select 1 from mb_mensajes x where x.cliente_id = k.id and x.tipo = 'te_extranamos'
                        and x.creado > now() - make_interval(days => dias))
      limit tope
    loop
      destino := case when prueba then cel_prueba else r.celular end;
      insert into mb_mensajes (tipo, cliente_id, celular, prueba, request_id)
      values ('te_extranamos', r.cliente, destino, prueba,
              mb_wa_mandar(destino, 'mb_te_extranamos', array[r.nombre, w->>'link_reservas']));
      n := n + 1;
    end loop;
  end if;

  return n;
end $$;
revoke all on function mb_wa_tick() from public, anon, authenticated;

-- Correr cada 10 minutos.
select cron.unschedule('mb_wa_tick') where exists (select 1 from cron.job where jobname = 'mb_wa_tick');
select cron.schedule('mb_wa_tick', '*/10 * * * *', 'select public.mb_wa_tick()');

select jobname, schedule from cron.job;
