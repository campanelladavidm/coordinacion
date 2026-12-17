create table if not exists public.dias_lluviosos (
  fecha date primary key,
  created_at timestamptz not null default now()
);

alter table public.dias_lluviosos enable row level security;

create policy dias_lluviosos_lectura_autenticada on public.dias_lluviosos
for select to authenticated using (public.mi_rol() is not null);

create policy dias_lluviosos_escritura_roles_aplicacion on public.dias_lluviosos
for all to authenticated
using (public.rol_efectivo() in ('COORDINADOR', 'SUPERVISOR', 'JEFE'))
with check (public.rol_efectivo() in ('COORDINADOR', 'SUPERVISOR', 'JEFE'));

grant select, insert, update, delete on public.dias_lluviosos to authenticated;
