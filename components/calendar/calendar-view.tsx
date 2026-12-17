"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import esLocale from "@fullcalendar/core/locales/es";
import type { DayCellContentArg, DayCellMountArg } from "@fullcalendar/core";
import { useCoordinacionesDemo } from "@/components/providers/demo-data-provider";
import { ZoneActivityMap } from "@/components/calendar/zone-activity-map";
import { ProductosCuadrillasModal } from "@/components/calendar/productos-cuadrillas-modal";

type UsuarioAviso = { id: string; nombre: string };
type Aviso = { id: string; texto: string; desde: string; hasta: string; creado_por: string; creadorNombre: string };
type FilaRadar = { fecha: string; zona_id: string | null; zona: string; cantidad: number };
type FilaCategoriaRadar = { fecha: string; categoria_id: string; categoria: string; cantidad: number };
const fechaHoy = () => {
  const ahora = new Date();
  return `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, "0")}-${String(ahora.getDate()).padStart(2, "0")}`;
};
function fechaDeCelda(fecha: Date) {
  return String(fecha.getFullYear()) + "-" + String(fecha.getMonth() + 1).padStart(2, "0") + "-" + String(fecha.getDate()).padStart(2, "0");
}
function tituloDelMes(fecha: Date) {
  const mes = new Intl.DateTimeFormat("es-AR", { month: "long" }).format(fecha);
  return `${mes.charAt(0).toLocaleUpperCase("es-AR")}${mes.slice(1)} ${fecha.getFullYear()}`;
}
function inicioDeSemanaActual(fecha = new Date()) {
  const lunes = new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate());
  lunes.setDate(lunes.getDate() - ((lunes.getDay() + 6) % 7));
  return lunes;
}
function fechaIso(fecha: Date) {
  return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, "0")}-${String(fecha.getDate()).padStart(2, "0")}`;
}
function etiquetaSemana(lunes: Date) {
  const domingo = new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() + 6);
  const inicio = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long" }).format(lunes);
  const fin = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", year: "numeric" }).format(domingo);
  return `${inicio} al ${fin}`;
}

export function CalendarView() {
  const router = useRouter();
  const { fechasConCoordinaciones, feriados, diasLluviosos, marcarDiaLluvioso, ready, error, usuarioActual, usuarioEnContexto, rolDemo, catalogos } = useCoordinacionesDemo();
  const soloCalendario = rolDemo === "SOPORTE";
  const [usuarios, setUsuarios] = useState<UsuarioAviso[]>([]);
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const [modal, setModal] = useState(false);
  const [texto, setTexto] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [destinatarios, setDestinatarios] = useState<string[]>([]);
  const [todoElEquipo, setTodoElEquipo] = useState(true);
  const [destinatariosAbiertos, setDestinatariosAbiertos] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [errorAviso, setErrorAviso] = useState("");
  const [cerrando, setCerrando] = useState<string | null>(null);
  const [indiceAviso, setIndiceAviso] = useState(0);
  const [radarAbierto, setRadarAbierto] = useState(false);
  const [productosCuadrillasAbierto, setProductosCuadrillasAbierto] = useState(false);
  const [radarCargando, setRadarCargando] = useState(false);
  const [radarError, setRadarError] = useState("");
  const [radarFilas, setRadarFilas] = useState<FilaRadar[]>([]);
  const [radarCategorias, setRadarCategorias] = useState<FilaCategoriaRadar[]>([]);
  const [radarInicio, setRadarInicio] = useState<Date | null>(null);
  const [zonaBuscada, setZonaBuscada] = useState("");
  const [categoriaBuscada, setCategoriaBuscada] = useState("");
  const [mesMovil, setMesMovil] = useState(() => new Date(2026, 9, 1));
  const [hoyIso, setHoyIso] = useState("");
  const usuarioId = usuarioEnContexto?.id ?? usuarioActual?.id;

  const cargarAvisos = useCallback(async () => {
    if (!usuarioId) return;
    try {
      const response = await fetch("/api/avisos", { cache: "no-store", headers: usuarioEnContexto ? { "x-user-context": usuarioEnContexto.id } : {} });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "No se pudieron cargar los avisos.");
      setErrorAviso("");
      setAvisos(data.avisos ?? []);
      setIndiceAviso(0);
      setUsuarios(data.usuarios ?? []);
    } catch (cause) {
      setErrorAviso(cause instanceof Error ? cause.message : "No se pudieron cargar los avisos.");
    }
  }, [usuarioId, usuarioEnContexto]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void cargarAvisos(); }, 0);
    return () => window.clearTimeout(timer);
  }, [cargarAvisos]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const ahora = new Date();
      setMesMovil(new Date(ahora.getFullYear(), ahora.getMonth(), 1));
      setHoyIso(fechaHoy());
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!radarAbierto) return;
    const cerrarConEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setRadarAbierto(false); };
    window.addEventListener("keydown", cerrarConEscape);
    return () => window.removeEventListener("keydown", cerrarConEscape);
  }, [radarAbierto]);

  function abrirFormulario() {
    const hoy = fechaHoy();
    setDesde(hoy); setHasta(hoy); setTexto(""); setDestinatarios([]); setTodoElEquipo(true); setDestinatariosAbiertos(false); setErrorAviso(""); setModal(true);
  }

  async function abrirRadar() {
    const lunes = inicioDeSemanaActual();
    setRadarInicio(lunes);
    setZonaBuscada("");
    setCategoriaBuscada("");
    setRadarFilas([]);
    setRadarCategorias([]);
    setRadarError("");
    setRadarAbierto(true);
    setRadarCargando(true);
    try {
      const supabase = createClient();
      const [zonasResultado, categoriasResultado] = await Promise.all([
        supabase.rpc("radar_semanal", { p_semana_inicio: fechaIso(lunes) }),
        supabase.rpc("radar_categorias_semanal", { p_semana_inicio: fechaIso(lunes) }),
      ]);
      if (zonasResultado.error) throw zonasResultado.error;
      if (categoriasResultado.error) throw categoriasResultado.error;
      const filasZonas = (zonasResultado.data ?? []).map((fila) => ({ ...fila, cantidad: Number(fila.cantidad) || 0 }));
      const filasCategorias = (categoriasResultado.data ?? []).map((fila) => ({ ...fila, cantidad: Number(fila.cantidad) || 0 }));
      setRadarFilas(filasZonas);
      setRadarCategorias(filasCategorias);
      const zonaConMasActividad = Array.from(new Map(filasZonas.filter((fila) => fila.zona_id).map((fila) => [fila.zona_id!, fila.zona])).entries())
        .map(([id, nombre]) => ({ id, nombre, cantidad: filasZonas.filter((fila) => fila.zona_id === id).reduce((total, fila) => total + fila.cantidad, 0) }))
        .sort((a, b) => b.cantidad - a.cantidad)[0];
      const categoriaConMasActividad = Array.from(new Map(filasCategorias.map((fila) => [fila.categoria_id, fila.categoria])).entries())
        .map(([id, nombre]) => ({ id, nombre, cantidad: filasCategorias.filter((fila) => fila.categoria_id === id).reduce((total, fila) => total + fila.cantidad, 0) }))
        .sort((a, b) => b.cantidad - a.cantidad)[0];
      setZonaBuscada(zonaConMasActividad?.nombre ?? "");
      setCategoriaBuscada(categoriaConMasActividad?.nombre ?? "");
    } catch (cause) {
      setRadarError(cause instanceof Error ? cause.message : "No se pudo cargar el radar semanal.");
    } finally {
      setRadarCargando(false);
    }
  }

  function quitarAvisoDeLaVista(id: string) {
    const restantes = avisos.filter((aviso) => aviso.id !== id);
    setAvisos(restantes);
    setIndiceAviso((actual) => Math.max(0, Math.min(actual, restantes.length - 1)));
  }

  async function crearAviso(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setGuardando(true); setErrorAviso("");
    try {
      const response = await fetch("/api/avisos", {
        method: "POST", headers: { "Content-Type": "application/json", ...(usuarioEnContexto ? { "x-user-context": usuarioEnContexto.id } : {}) },
        body: JSON.stringify({ texto: texto.trim(), desde, hasta, destinatarios: todoElEquipo ? usuarios.map((usuario) => usuario.id) : destinatarios }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "No se pudo guardar el aviso.");
      setTexto(""); setModal(false); setDesde(fechaHoy()); setHasta(fechaHoy()); setDestinatarios([]); setTodoElEquipo(true);
      await cargarAvisos();
    } catch (cause) {
      setErrorAviso(cause instanceof Error ? cause.message : "No se pudo guardar el aviso.");
    } finally { setGuardando(false); }
  }

  async function ocultarDefinitivamente(id: string) {
    setCerrando(id);
    try {
      const response = await fetch("/api/avisos", { method: "PATCH", headers: { "Content-Type": "application/json", ...(usuarioEnContexto ? { "x-user-context": usuarioEnContexto.id } : {}) }, body: JSON.stringify({ id }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "No se pudo cerrar el aviso.");
      quitarAvisoDeLaVista(id);
    } catch (cause) { setErrorAviso(cause instanceof Error ? cause.message : "No se pudo cerrar el aviso."); }
    finally { setCerrando(null); }
  }

  function renderDayCell(info: DayCellContentArg) { return info.dayNumberText; }
  function classesForDay(info: DayCellContentArg) {
    const fecha = fechaDeCelda(info.date);
    const classes: string[] = [];
    if (fechasConCoordinaciones.includes(fecha)) classes.push("has-coordinaciones");
    if (feriados.some((feriado) => feriado.fecha === fecha && feriado.esFeriado)) classes.push("is-holiday");
    if (diasLluviosos.includes(fecha)) classes.push("is-rainy");
    return classes;
  }
  function contenidoAdicionalDeDia(info: DayCellMountArg) {
    const fecha = fechaDeCelda(info.date);
    const feriado = feriados.find((item) => item.fecha === fecha);
    const frame = info.el.querySelector<HTMLElement>(".fc-daygrid-day-frame");
    if (frame) {
      const control = document.createElement("label");
      control.className = "calendar-rain-control";
      control.setAttribute("aria-label", `Marcar lluvia el ${new Intl.DateTimeFormat("es-AR", { dateStyle: "full" }).format(info.date)}`);
      control.title = "Marcar día lluvioso";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.className = "coordination-select-checkbox calendar-rain-checkbox";
      checkbox.checked = diasLluviosos.includes(fecha);
      checkbox.disabled = soloCalendario || !ready;
      checkbox.setAttribute("aria-label", `Llovió el ${new Intl.DateTimeFormat("es-AR", { dateStyle: "full" }).format(info.date)}`);
      const gota = document.createElement("span");
      gota.className = "calendar-rain-drop";
      gota.textContent = "💧";
      gota.setAttribute("aria-hidden", "true");
      control.append(checkbox, gota);
      for (const eventName of ["pointerdown", "mousedown", "touchstart", "click"]) {
        control.addEventListener(eventName, (event) => event.stopPropagation());
      }
      checkbox.addEventListener("change", async () => {
        const nuevoValor = checkbox.checked;
        checkbox.disabled = true;
        try {
          await marcarDiaLluvioso(fecha, nuevoValor);
          info.el.classList.toggle("is-rainy", nuevoValor);
        } catch (cause) {
          checkbox.checked = !nuevoValor;
          window.alert(cause instanceof Error ? cause.message : "No se pudo guardar la marca de lluvia.");
        } finally {
          checkbox.disabled = soloCalendario || !ready;
        }
      });
      frame.appendChild(control);
    }
    if (frame && feriado?.personalInterno.length) {
      const personal = document.createElement("div"); personal.className = "calendar-day-staff";
      feriado.personalInterno.forEach((nombre) => { const etiqueta = document.createElement("span"); etiqueta.textContent = nombre; personal.appendChild(etiqueta); });
      frame.appendChild(personal);
    }
  }

  const avisoActual = avisos[Math.min(indiceAviso, avisos.length - 1)];
  const destinatarioLabel = todoElEquipo
    ? "Todo el equipo"
    : destinatarios.map((id) => usuarios.find((usuario) => usuario.id === id)?.nombre).filter(Boolean).join(", ") || "Seleccioná usuarios";

  const offsetMesMovil = (new Date(mesMovil.getFullYear(), mesMovil.getMonth(), 1).getDay() + 6) % 7;
  const diasEnMesMovil = new Date(mesMovil.getFullYear(), mesMovil.getMonth() + 1, 0).getDate();
  const cantidadDiasMovil = Math.ceil((offsetMesMovil + diasEnMesMovil) / 7) * 7;
  const diasMovil = Array.from({ length: cantidadDiasMovil }, (_, index) => new Date(mesMovil.getFullYear(), mesMovil.getMonth(), index - offsetMesMovil + 1));
  const tituloMesMovil = tituloDelMes(mesMovil);
  const diasRadar = radarInicio ? Array.from({ length: 7 }, (_, indice) => new Date(radarInicio.getFullYear(), radarInicio.getMonth(), radarInicio.getDate() + indice)) : [];
  const zonasRadar = Array.from(new Map(radarFilas.filter((fila) => fila.zona_id).map((fila) => [fila.zona_id!, fila.zona])).entries()).map(([id, nombre]) => {
    const zona = catalogos.zonas.find((item) => item.id === id);
    return { id, nombre, cantidad: radarFilas.filter((fila) => fila.zona_id === id).reduce((total, fila) => total + fila.cantidad, 0), latitud: zona?.latitud ?? null, longitud: zona?.longitud ?? null };
  });
  const zonasDestacadas = [...zonasRadar].filter((zona) => zona.cantidad > 0).sort((a, b) => b.cantidad - a.cantidad).slice(0, 5);
  const zonaSeleccionada = zonasRadar.find((zona) => zona.nombre.toLocaleLowerCase("es-AR") === zonaBuscada.trim().toLocaleLowerCase("es-AR"));
  const zonaDias = zonaSeleccionada ? diasRadar.map((dia) => ({ dia, fecha: fechaIso(dia), cantidad: radarFilas.find((fila) => fila.zona_id === zonaSeleccionada.id && fila.fecha === fechaIso(dia))?.cantidad ?? 0 })) : [];
  const categoriasRadar = Array.from(new Map(radarCategorias.map((fila) => [fila.categoria_id, fila.categoria])).entries()).map(([id, nombre]) => ({ id, nombre, cantidad: radarCategorias.filter((fila) => fila.categoria_id === id).reduce((total, fila) => total + fila.cantidad, 0) }));
  const categoriasDestacadas = [...categoriasRadar].filter((categoria) => categoria.cantidad > 0).sort((a, b) => b.cantidad - a.cantidad).slice(0, 5);
  const categoriaSeleccionada = categoriasRadar.find((categoria) => categoria.nombre.toLocaleLowerCase("es-AR") === categoriaBuscada.trim().toLocaleLowerCase("es-AR"));
  const categoriaDias = categoriaSeleccionada ? diasRadar.map((dia) => ({ dia, fecha: fechaIso(dia), cantidad: radarCategorias.find((fila) => fila.categoria_id === categoriaSeleccionada.id && fila.fecha === fechaIso(dia))?.cantidad ?? 0 })) : [];
  const maximoZona = Math.max(1, ...zonasDestacadas.map((zona) => zona.cantidad));
  const maximoCategoria = Math.max(1, ...categoriasDestacadas.map((categoria) => categoria.cantidad));
  const zonasConCoordenadas = zonasRadar.filter((zona) => zona.latitud !== null && zona.longitud !== null);
  const puntosMapa = zonasConCoordenadas.map((zona) => ({ id: zona.id, name: zona.nombre, latitude: zona.latitud!, longitude: zona.longitud!, count: zona.cantidad }));
  const totalZonaSeleccionada = zonaDias.reduce((total, dia) => total + dia.cantidad, 0);
  const totalCategoriaSeleccionada = categoriaDias.reduce((total, dia) => total + dia.cantidad, 0);

  return (
    <div className="panel calendar-panel">
      <div className="calendar-wrap">
        <div className="calendar-mobile-view">
          <div className="calendar-mobile-heading"><h2>{tituloMesMovil}</h2></div>
          <div className="calendar-mobile-controls">
            <div className="calendar-mobile-month-nav"><button type="button" aria-label="Mes anterior" onClick={() => setMesMovil(new Date(mesMovil.getFullYear(), mesMovil.getMonth() - 1, 1))}>‹</button><button type="button" aria-label="Mes siguiente" onClick={() => setMesMovil(new Date(mesMovil.getFullYear(), mesMovil.getMonth() + 1, 1))}>›</button><button type="button" onClick={() => setMesMovil(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>Hoy</button><button type="button" className="calendar-mobile-radar" onClick={() => void abrirRadar()}>Radar semanal</button><button type="button" className="calendar-mobile-products" onClick={() => setProductosCuadrillasAbierto(true)}>Productos y cuadrillas</button><button type="button" className="calendar-mobile-new-notice" onClick={abrirFormulario}>Nuevo aviso</button></div>
          </div><div className="calendar-mobile-grid" role="grid" aria-label={`Calendario de ${tituloMesMovil}`}>
            {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((dia) => <div key={dia} className="calendar-mobile-weekday" role="columnheader">{dia}</div>)}
            {diasMovil.map((dia) => {
              const iso = fechaDeCelda(dia);
              const feriado = feriados.find((item) => item.fecha === iso);
              const tieneCoordinaciones = fechasConCoordinaciones.includes(iso);
              const llovio = diasLluviosos.includes(iso);
              const clases = ["calendar-mobile-day", dia.getMonth() !== mesMovil.getMonth() ? "is-outside" : "", iso === hoyIso ? "is-today" : "", feriado?.esFeriado ? "is-holiday" : "", tieneCoordinaciones ? "has-coordinaciones" : "", llovio ? "is-rainy" : ""].filter(Boolean).join(" ");
              const etiqueta = new Intl.DateTimeFormat("es-AR", { dateStyle: "full" }).format(dia);
              return <div key={iso} role="gridcell" className={`${clases} calendar-mobile-day-cell`} aria-label={`${etiqueta}${tieneCoordinaciones ? ", tiene coordinaciones" : ""}${feriado?.esFeriado ? ", feriado" : ""}${llovio ? ", llovió" : ""}`}>
                <button type="button" className="calendar-mobile-day-open" aria-label={`Abrir coordinaciones del ${etiqueta}`} aria-current={iso === hoyIso ? "date" : undefined} aria-disabled={soloCalendario || undefined} onClick={() => { if (!soloCalendario) router.push(`/coordinaciones/${iso}`); }}><span>{dia.getDate()}</span>{(tieneCoordinaciones || feriado?.esFeriado) && <i aria-hidden="true" />}</button>
                <label className="calendar-mobile-rain-control" title="Marcar día lluvioso"><input className="coordination-select-checkbox calendar-rain-checkbox" type="checkbox" checked={llovio} disabled={soloCalendario || !ready} aria-label={`Llovió el ${etiqueta}`} onPointerDown={(event) => event.stopPropagation()} onMouseDown={(event) => event.stopPropagation()} onTouchStart={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()} onChange={async (event) => { const control = event.currentTarget; const nuevoValor = control.checked; control.disabled = true; try { await marcarDiaLluvioso(iso, nuevoValor); } catch (cause) { control.checked = !nuevoValor; window.alert(cause instanceof Error ? cause.message : "No se pudo guardar la marca de lluvia."); } finally { control.disabled = soloCalendario || !ready; } }} />{llovio && <span aria-hidden="true">💧</span>}</label>
              </div>;
            })}
          </div>
        </div>
        <div className="calendar-desktop-view">{ready ? <FullCalendar plugins={[dayGridPlugin, interactionPlugin]} initialView="dayGridMonth" locale={esLocale} firstDay={1} height="parent" expandRows headerToolbar={{ left: "prev,next today radarSemanal", center: "title", right: "productosCuadrillas nuevoAviso" }} titleFormat={(arg) => tituloDelMes(new Date(arg.date.year, arg.date.month, 1))} customButtons={{ productosCuadrillas: { text: "Productos y cuadrillas", click: () => setProductosCuadrillasAbierto(true) }, nuevoAviso: { text: "Nuevo aviso", click: abrirFormulario }, radarSemanal: { text: "Radar semanal", click: () => void abrirRadar() } }} buttonText={{ today: "Hoy" }} dayCellContent={renderDayCell} dayCellClassNames={classesForDay} dayCellDidMount={contenidoAdicionalDeDia} dateClick={soloCalendario ? undefined : (info) => { const target = info.jsEvent.target; if (target instanceof Element && target.closest(".calendar-rain-control")) return; router.push("/coordinaciones/" + info.dateStr); }} fixedWeekCount={false} /> : <div className="calendar-loading-state" role="status"><span className="empty-state-spinner" aria-hidden="true" />Cargando calendario…</div>}</div>
      </div>
      <div className="calendar-footer">
        <div className="calendar-note">{error ? `Error de conexión: ${error}` : ready ? "Datos guardados en Supabase." : "Cargando calendario…"}</div>
        <div className="calendar-legend" aria-label="Leyenda del calendario">
          <span><i className="calendar-legend-dot calendar-legend-holiday" />Feriados</span>
          <span><i className="calendar-legend-dot calendar-legend-coordinations" />Día con coordinaciones</span>
          <span><i className="calendar-legend-dot calendar-legend-empty" />Día sin coordinaciones</span>
          <span><i className="calendar-legend-dot calendar-legend-today" />Hoy</span>
        </div>
      </div>

      <ProductosCuadrillasModal open={productosCuadrillasAbierto} onClose={() => setProductosCuadrillasAbierto(false)} contextUserId={usuarioEnContexto?.id}/>

      {radarAbierto && <div className="radar-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setRadarAbierto(false); }}><section className="radar-modal" role="dialog" aria-modal="true" aria-labelledby="radar-title"><header className="radar-heading"><div><p className="eyebrow">PLANIFICACIÓN SEMANAL</p><h2 id="radar-title">Radar semanal</h2><p className="radar-subtitle">Semana actual · {radarInicio ? etiquetaSemana(radarInicio) : ""}</p></div><button type="button" className="radar-close" aria-label="Cerrar radar" onClick={() => setRadarAbierto(false)}>×</button></header>
        {radarCargando ? <div className="radar-message" role="status">Actualizando datos de esta semana…</div> : radarError ? <div className="radar-message radar-error" role="alert">No se pudo cargar el radar. {radarError}</div> : <>
          <div className="radar-content-grid"><section className="radar-section"><h3>Zonas con más actividad</h3><p>Las cinco zonas con más coordinaciones en la semana.</p>{zonasDestacadas.length ? <ol className="radar-zone-list">{zonasDestacadas.map((zona, indice) => <li key={zona.id} className={zona.id === zonaSeleccionada?.id ? "is-selected" : ""}><span className="radar-rank">{indice + 1}</span><span className="radar-rank-name">{zona.nombre}</span><i><b style={{ width: `${Math.max(5, zona.cantidad / maximoZona * 100)}%` }} /></i><strong>{zona.cantidad}</strong></li>)}</ol> : <div className="radar-empty">Todavía no hay coordinaciones cargadas para esta semana.</div>}</section>
          <section className="radar-section"><h3>Buscar una zona</h3><p>Consultá la actividad de cualquier zona.</p><input className="radar-search" list="radar-zonas" value={zonaBuscada} onChange={(event) => setZonaBuscada(event.target.value)} placeholder="Buscá una zona, por ejemplo Guaymallén" /><datalist id="radar-zonas">{zonasRadar.map((zona) => <option key={zona.id} value={zona.nombre} />)}</datalist>{zonaSeleccionada ? <div className="radar-zone-detail"><div className="radar-selected-heading"><strong><i />{zonaSeleccionada.nombre}</strong><span>Total semanal: {totalZonaSeleccionada}</span></div><div className="radar-week-strip">{zonaDias.map(({ fecha, dia, cantidad }) => <div key={fecha}><span>{new Intl.DateTimeFormat("es-AR", { weekday: "short" }).format(dia)}</span><small>{new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short" }).format(dia)}</small><strong>{cantidad}</strong></div>)}</div></div> : <div className="radar-hint">Elegí una zona para ver su actividad día por día.</div>}</section></div>
          <ZoneActivityMap points={puntosMapa} selectedZoneId={zonaSeleccionada?.id ?? null} onSelectZone={(id) => { const zona = zonasRadar.find((item) => item.id === id); if (zona) setZonaBuscada(zona.nombre); }} />
          <div className="radar-content-grid"><section className="radar-section"><h3>Categorías con más actividad</h3><p>Las cinco categorías con más coordinaciones en la semana.</p>{categoriasDestacadas.length ? <ol className="radar-zone-list">{categoriasDestacadas.map((categoria, indice) => <li key={categoria.id} className={categoria.id === categoriaSeleccionada?.id ? "is-selected" : ""}><span className="radar-rank">{indice + 1}</span><span className="radar-rank-name">{categoria.nombre}</span><i><b style={{ width: `${Math.max(5, categoria.cantidad / maximoCategoria * 100)}%` }} /></i><strong>{categoria.cantidad}</strong></li>)}</ol> : <div className="radar-empty">Todavía no hay coordinaciones cargadas para esta semana.</div>}</section>
          <section className="radar-section"><h3>Buscar una categoría</h3><p>Consultá la actividad de cualquier categoría.</p><input className="radar-search" list="radar-categorias" value={categoriaBuscada} onChange={(event) => setCategoriaBuscada(event.target.value)} placeholder="Buscá una categoría" /><datalist id="radar-categorias">{categoriasRadar.map((categoria) => <option key={categoria.id} value={categoria.nombre} />)}</datalist>{categoriaSeleccionada ? <div className="radar-zone-detail"><div className="radar-selected-heading"><strong><i />{categoriaSeleccionada.nombre}</strong><span>Total semanal: {totalCategoriaSeleccionada}</span></div><div className="radar-week-strip">{categoriaDias.map(({ fecha, dia, cantidad }) => <div key={fecha}><span>{new Intl.DateTimeFormat("es-AR", { weekday: "short" }).format(dia)}</span><small>{new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short" }).format(dia)}</small><strong>{cantidad}</strong></div>)}</div></div> : <div className="radar-hint">Elegí una categoría para ver su actividad día por día.</div>}</section></div>
        </>}
      </section></div>}

      {avisoActual && <aside className="calendar-alert" key={avisoActual.id} role="status"><p>{avisoActual.texto}</p><span className="calendar-alert-author">{avisoActual.creadorNombre}</span><div className="calendar-alert-controls">{avisos.length > 1 && <button type="button" aria-label="Aviso anterior" title="Aviso anterior" onClick={() => setIndiceAviso((actual) => (actual - 1 + avisos.length) % avisos.length)}>‹</button>}<span className="calendar-alert-counter">{indiceAviso + 1} de {avisos.length}</span>{avisos.length > 1 && <button type="button" aria-label="Aviso siguiente" title="Aviso siguiente" onClick={() => setIndiceAviso((actual) => (actual + 1) % avisos.length)}>›</button>}<button type="button" aria-label="Ocultar hasta volver a entrar al calendario" title="Ocultar hasta volver a entrar al calendario" onClick={() => quitarAvisoDeLaVista(avisoActual.id)}>−</button><button type="button" aria-label="Cerrar aviso hasta su fecha de vencimiento" title="Cerrar definitivamente hasta su vencimiento" disabled={cerrando === avisoActual.id} onClick={() => void ocultarDefinitivamente(avisoActual.id)}>×</button></div></aside>}

      {modal && <div className="notice-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(false); }}><section className="notice-modal" role="dialog" aria-modal="true" aria-labelledby="notice-title"><div className="notice-modal-heading"><div><p>AVISOS DEL CALENDARIO</p><h2 id="notice-title">Nuevo aviso</h2></div><button type="button" aria-label="Cerrar" onClick={() => setModal(false)}>×</button></div><form onSubmit={crearAviso}>
        <label className="notice-field">Texto del aviso<textarea value={texto} onChange={(event) => setTexto(event.target.value)} maxLength={200} rows={3} required placeholder="Escribí el aviso para el equipo…" /><span>{texto.length}/200</span></label>
        <div className="notice-date-grid"><label className="notice-field">Disponible desde<input type="date" value={desde} onChange={(event) => setDesde(event.target.value)} required /></label><label className="notice-field">Disponible hasta<input type="date" min={desde} value={hasta} onChange={(event) => setHasta(event.target.value)} required /></label></div>
        <fieldset className="notice-recipients"><legend>Destinatarios</legend><div className="notice-recipient-picker" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDestinatariosAbiertos(false); }}><button type="button" className="notice-recipient-trigger" aria-haspopup="listbox" aria-expanded={destinatariosAbiertos} onClick={() => setDestinatariosAbiertos((abierto) => !abierto)}><span>{destinatarioLabel}</span><span aria-hidden="true">▾</span></button>{destinatariosAbiertos && <div className="notice-recipient-menu" role="listbox" aria-label="Elegir destinatarios" aria-multiselectable="true"><button type="button" role="option" aria-selected={todoElEquipo} className={todoElEquipo ? "is-selected" : ""} onClick={() => { setTodoElEquipo(true); setDestinatarios([]); }}>Todo el equipo</button>{usuarios.map((usuario) => { const seleccionado = !todoElEquipo && destinatarios.includes(usuario.id); return <button type="button" role="option" aria-selected={seleccionado} className={seleccionado ? "is-selected" : ""} key={usuario.id} onClick={() => { setTodoElEquipo(false); setDestinatarios((actuales) => actuales.includes(usuario.id) ? actuales.filter((id) => id !== usuario.id) : [...actuales, usuario.id]); }}>{usuario.nombre}</button>; })}</div>}</div></fieldset>
        {errorAviso && <p className="notice-error" role="alert">{errorAviso}</p>}<div className="notice-modal-footer"><button type="button" className="button button-ghost" onClick={() => setModal(false)}>Cancelar</button><button type="submit" className="button button-primary" disabled={guardando || !texto.trim() || (!todoElEquipo && destinatarios.length === 0) || hasta < desde}>{guardando ? "Guardando…" : "Publicar aviso"}</button></div>
      </form></section></div>}
      {!modal && errorAviso && <div className="notice-load-error" role="alert">{errorAviso}</div>}
    </div>
  );
}
