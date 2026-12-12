-- Acceso de Stiver al panel y limpieza de la cita de prueba.
insert into mb_admins (email) values ('stiverbonoli4@gmail.com') on conflict do nothing;

delete from mb_citas where cliente_id in (select id from mb_clientes where celular = '3000000001');
delete from mb_clientes where celular = '3000000001';

select email from mb_admins;
