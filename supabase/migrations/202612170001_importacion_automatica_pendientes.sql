alter table public.pendientes_diarios
  alter column creado_por drop not null;

alter table public.pendientes_diarios
  add column if not exists origen text not null default 'manual'
    check (origen in ('manual', 'meta'));
