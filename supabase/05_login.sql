-- Solo los correos de mb_admins pueden tener cuenta en el panel.
-- Cualquier otro intento de registro se rechaza en la misma base.
create or replace function public.mb_solo_admins() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.mb_admins where lower(email) = lower(new.email)) then
    raise exception 'Este correo no tiene acceso al panel de Mr. Braids.';
  end if;
  return new;
end $$;
revoke all on function public.mb_solo_admins() from public, anon, authenticated;

drop trigger if exists mb_solo_admins on auth.users;
create trigger mb_solo_admins before insert on auth.users
for each row execute function public.mb_solo_admins();

-- Quiénes tienen cuenta hoy (para revisar que no sobre nadie).
select email, created_at, last_sign_in_at, (encrypted_password is not null and encrypted_password <> '') as tiene_clave
from auth.users order by created_at;
