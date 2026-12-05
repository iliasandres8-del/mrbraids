-- Resumen de cada cliente para el panel (respeta las reglas: solo el barbero lo ve)
create or replace view mb_resumen_clientes with (security_invoker = true) as
select k.id, k.nombre, k.celular, k.acepta_wa, k.nota, k.creado,
  count(c.id) filter (where c.estado = 'atendida') as visitas,
  max(c.fecha) filter (where c.estado = 'atendida') as ultima,
  min(c.fecha) filter (where c.estado = 'confirmada' and c.fecha >= (now() at time zone 'America/Bogota')::date) as proxima,
  count(c.id) filter (where c.estado = 'no_vino') as faltas
from mb_clientes k
left join mb_citas c on c.cliente_id = k.id
group by k.id;

grant select on mb_resumen_clientes to authenticated;

-- correo del barbero que puede entrar al panel (cambiar por el de Stiver)
insert into mb_admins (email) values ('iliasandres8@gmail.com') on conflict do nothing;

select 'listo' as resultado;
