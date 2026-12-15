create or replace function public.mover_coordinaciones_a_fecha(
  p_ids uuid[],
  p_fecha date
)
returns table(coordinacion_id uuid, orden_nuevo integer)
language plpgsql
security invoker
set search_path = public
as $$
declare
  cantidad_ids integer;
  cantidad_unicos integer;
  cantidad_encontrada integer;
  fecha_origen date;
  ticket_existente text;
  cliente_existente text;
  cuadrilla_existente text;
  cantidad_actualizada integer;
begin
  if coalesce(public.mi_rol(), '') not in ('COORDINADOR', 'SUPERVISOR', 'JEFE') then
    raise exception 'No tenés permisos para cambiar la fecha de las coordinaciones.';
  end if;

  if p_fecha is null then
    raise exception 'Elegí una fecha de destino.';
  end if;

  cantidad_ids := coalesce(cardinality(p_ids), 0);
  if cantidad_ids = 0 then
    raise exception 'Seleccioná al menos un caso.';
  end if;

  select count(distinct id) into cantidad_unicos
  from unnest(p_ids) as seleccion(id);
  if cantidad_unicos <> cantidad_ids then
    raise exception 'La selección contiene casos repetidos o inválidos.';
  end if;

  select count(*) into cantidad_encontrada
  from public.coordinaciones
  where coordinaciones.id = any(p_ids);
  if cantidad_encontrada <> cantidad_ids then
    raise exception 'No se encontraron todos los casos seleccionados.';
  end if;

  select min(fecha) into fecha_origen
  from public.coordinaciones
  where coordinaciones.id = any(p_ids);
  if exists (
    select 1 from public.coordinaciones
    where coordinaciones.id = any(p_ids) and fecha <> fecha_origen
  ) then
    raise exception 'Solo se pueden cambiar juntos casos del mismo día.';
  end if;

  if fecha_origen = p_fecha then
    return query
    select coordinaciones.id, coordinaciones.orden
    from public.coordinaciones
    where coordinaciones.id = any(p_ids);
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_fecha::text || ':' || upper(btrim(coordinacion.ticket)), 0))
  from public.coordinaciones as coordinacion
  where coordinacion.id = any(p_ids)
  order by upper(btrim(coordinacion.ticket)), coordinacion.id;

  select upper(btrim(ticket)) into ticket_existente
  from public.coordinaciones
  where coordinaciones.id = any(p_ids)
  group by upper(btrim(ticket))
  having count(*) > 1
  limit 1;
  if found then
    raise exception 'La selección tiene tickets repetidos: %.', ticket_existente;
  end if;

  select upper(btrim(cliente)) into cliente_existente
  from public.coordinaciones
  where coordinaciones.id = any(p_ids) and nullif(btrim(cliente), '') is not null
  group by upper(btrim(cliente))
  having count(*) > 1
  limit 1;
  if found then
    raise exception 'La selección tiene clientes repetidos: %.', cliente_existente;
  end if;

  select destino.ticket, cuadrilla.nombre
  into ticket_existente, cuadrilla_existente
  from public.coordinaciones as seleccionada
  join public.coordinaciones as destino
    on destino.fecha = p_fecha
    and upper(btrim(destino.ticket)) = upper(btrim(seleccionada.ticket))
    and not (destino.id = any(p_ids))
  left join public.cuadrillas as cuadrilla on cuadrilla.id = destino.cuadrilla_id
  where seleccionada.id = any(p_ids)
  limit 1;
  if found then
    raise exception 'El TK % ya fue coordinado el % en la cuadrilla %.',
      ticket_existente, p_fecha, coalesce(cuadrilla_existente, 'sin cuadrilla asignada');
  end if;

  select destino.cliente, cuadrilla.nombre
  into cliente_existente, cuadrilla_existente
  from public.coordinaciones as seleccionada
  join public.coordinaciones as destino
    on destino.fecha = p_fecha
    and nullif(btrim(seleccionada.cliente), '') is not null
    and upper(btrim(destino.cliente)) = upper(btrim(seleccionada.cliente))
    and not (destino.id = any(p_ids))
  left join public.cuadrillas as cuadrilla on cuadrilla.id = destino.cuadrilla_id
  where seleccionada.id = any(p_ids)
  limit 1;
  if found then
    raise exception 'El cliente % ya fue coordinado el % en la cuadrilla %.',
      cliente_existente, p_fecha, coalesce(cuadrilla_existente, 'sin cuadrilla asignada');
  end if;

  return query
  with seleccionadas as (
    select coordinacion.id, coordinacion.tercerizada_id, coordinacion.cuadrilla_id,
      row_number() over (
        partition by coordinacion.tercerizada_id, coordinacion.cuadrilla_id
        order by coordinacion.orden, coordinacion.id
      )::integer as posicion
    from public.coordinaciones as coordinacion
    where coordinacion.id = any(p_ids)
  ),
  maximos as (
    select coordinacion.tercerizada_id, coordinacion.cuadrilla_id, max(coordinacion.orden) as max_orden
    from public.coordinaciones as coordinacion
    where coordinacion.fecha = p_fecha and not (coordinacion.id = any(p_ids))
    group by coordinacion.tercerizada_id, coordinacion.cuadrilla_id
  )
  update public.coordinaciones as coordinacion
  set fecha = p_fecha,
      orden = coalesce(maximos.max_orden, -1) + seleccionadas.posicion
  from seleccionadas
  left join maximos
    on maximos.tercerizada_id is not distinct from seleccionadas.tercerizada_id
    and maximos.cuadrilla_id is not distinct from seleccionadas.cuadrilla_id
  where coordinacion.id = seleccionadas.id
  returning coordinacion.id, coordinacion.orden;

  get diagnostics cantidad_actualizada = row_count;
  if cantidad_actualizada <> cantidad_ids then
    raise exception 'No se pudieron cambiar todos los casos; ninguno quedó modificado.';
  end if;
end;
$$;

revoke all on function public.mover_coordinaciones_a_fecha(uuid[], date) from public, anon;
grant execute on function public.mover_coordinaciones_a_fecha(uuid[], date) to authenticated;
