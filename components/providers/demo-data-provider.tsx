"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { createClient } from "@/lib/supabase/client";
import type { CatalogOption, ZonaCatalogOption } from "@/lib/demo-data/catalogs";

export type DemoRole = "COORDINADOR" | "SUPERVISOR" | "JEFE" | "SOPORTE";
export type ContextoUsuario = { id: string; nombre: string; rol: DemoRole };
export type FeriadoInterno = { fecha: string; esFeriado: boolean; personalInterno: string[] };
export type Coordinacion = {
  id: string; fecha: string; ticket: string; cliente: string; tercerizadaId: string | null;
  cuadrillaId: string | null; horarioId: string | null; tecnologiaId: string; categoriaId: string; ubicacion: string;
  observaciones: string; zona: string | null; estadoId: string; orden: number; extrasIds: string[];
};
export type NuevaCoordinacion = Omit<Coordinacion, "id" | "orden">;
export type TipoCustodia = "CUSTODIA" | "POLICIA";
export type SolicitudCustodia = { id: string; fecha: string; tipo: TipoCustodia; cuadrillaId: string; horarioId: string };
export type NuevaSolicitudCustodia = Omit<SolicitudCustodia, "id">;
export type RangoCuadrilla = { fecha: string; cuadrillaId: string; cantidadTickets: number | null; noTrabaja: boolean };
export type CatalogoKey = "tercerizadas" | "cuadrillas" | "tecnologias" | "categorias" | "horarios" | "zonas" | "estados" | "extras";
export type CuadrillaCatalogo = CatalogOption & { tercerizadaId: string };
export type CatalogosDemo = {
  tercerizadas: CatalogOption[]; cuadrillas: CuadrillaCatalogo[]; tecnologias: CatalogOption[];
  categorias: CatalogOption[]; horarios: CatalogOption[]; zonas: ZonaCatalogOption[];
  estados: CatalogOption[]; extras: CatalogOption[];
};
export type UsuarioActual = { id: string; nombre: string; email: string };

const CATALOGOS_INICIALES: CatalogosDemo = {
  tercerizadas: [], cuadrillas: [], tecnologias: [], categorias: [], horarios: [],
  zonas: [], estados: [], extras: [],
};

type DemoContextValue = {
  coordinaciones: Coordinacion[]; fechasConCoordinaciones: string[]; custodias: SolicitudCustodia[]; feriados: FeriadoInterno[];
  diasLluviosos: string[]; marcarDiaLluvioso: (fecha: string, llovio: boolean) => Promise<void>;
  rangos: RangoCuadrilla[]; errorRangos: string | null;
  catalogos: CatalogosDemo; rolDemo: DemoRole; rolAutenticado: DemoRole; usuarioActual: UsuarioActual | null;
  usuarioEnContexto: ContextoUsuario | null; seleccionarUsuarioContexto: (usuario: ContextoUsuario | null) => void;
  ready: boolean; error: string | null;
  crearCoordinacion: (coordinacion: NuevaCoordinacion) => Promise<void>;
  actualizarCoordinacion: (id: string, coordinacion: NuevaCoordinacion) => Promise<void>;
  asignarCoordinaciones: (ids: string[], cuadrillaId: string) => Promise<void>;
  moverCoordinacionesAFecha: (ids: string[], fecha: string) => Promise<void>;
  moverCoordinacion: (id: string, tercerizadaId: string | null, cuadrillaId: string | null) => Promise<void>;
  eliminarCoordinacion: (id: string) => Promise<void>;
  reordenarCoordinaciones: (ids: string[]) => Promise<void>;
  crearSolicitudCustodia: (solicitud: NuevaSolicitudCustodia) => Promise<void>;
  eliminarSolicitudCustodia: (id: string) => Promise<void>;
  guardarRangos: (fecha: string, filas: Omit<RangoCuadrilla, "fecha">[]) => Promise<void>;
  guardarFeriado: (feriado: FeriadoInterno) => Promise<void>;
  quitarFeriado: (fecha: string) => Promise<void>;
  guardarCatalogo: (tipo: CatalogoKey, opciones: CatalogosDemo[CatalogoKey]) => Promise<void>;
};

const DemoContext = createContext<DemoContextValue | null>(null);

function lanzarError(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

function normalizarNombreCatalogo(nombre: string) {
  return nombre.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("es");
}

function extrasConHuaweiSiCorresponde(coordinacion: NuevaCoordinacion, catalogos: CatalogosDemo) {
  const zona = catalogos.zonas.find((item) => item.id === coordinacion.zona);
  const zonaEspecial = zona && ["favorita", "castrol"].includes(normalizarNombreCatalogo(zona.nombre));
  const huawei = catalogos.extras.find((item) => item.activo !== false && normalizarNombreCatalogo(item.nombre) === "huawei");
  const agregado = Boolean(zonaEspecial && huawei && !coordinacion.extrasIds.includes(huawei.id));
  return {
    extrasIds: agregado && huawei ? [...coordinacion.extrasIds, huawei.id] : coordinacion.extrasIds,
    agregado,
  };
}

function validarTicketDuplicado(coordinaciones: Coordinacion[], cuadrillas: CuadrillaCatalogo[], ticket: string, fecha: string, excluirId?: string) {
  const ticketNormalizado = ticket.trim().toLocaleUpperCase("es");
  const existente = coordinaciones.find((item) => item.id !== excluirId
    && item.fecha === fecha
    && item.ticket.trim().toLocaleUpperCase("es") === ticketNormalizado);
  if (existente) {
    const cuadrilla = existente.cuadrillaId
      ? cuadrillas.find((item) => item.id === existente.cuadrillaId)?.nombre ?? "desconocida"
      : "sin cuadrilla asignada";
    const fechaVisible = new Date(`${fecha}T00:00:00`).toLocaleDateString("es-AR");
    throw new Error(`El TK ${existente.ticket} ya fue coordinado el ${fechaVisible} en la cuadrilla ${cuadrilla}.`);
  }
}

function validarClienteDuplicado(coordinaciones: Coordinacion[], cuadrillas: CuadrillaCatalogo[], cliente: string, fecha: string, excluirId?: string) {
  const clienteNormalizado = cliente.trim().toLocaleUpperCase("es");
  const existente = coordinaciones.find((item) => item.id !== excluirId
    && item.fecha === fecha
    && item.cliente.trim().toLocaleUpperCase("es") === clienteNormalizado);
  if (existente) {
    const cuadrilla = existente.cuadrillaId
      ? cuadrillas.find((item) => item.id === existente.cuadrillaId)?.nombre ?? "desconocida"
      : "sin cuadrilla asignada";
    const fechaVisible = new Date(`${fecha}T00:00:00`).toLocaleDateString("es-AR");
    throw new Error(`El cliente ${existente.cliente} ya fue coordinado el ${fechaVisible} en la cuadrilla ${cuadrilla}.`);
  }
}

function validarTicketDuplicadoEnFilas(
  filas: { id: string; ticket: string; cliente: string; cuadrilla_id: string | null }[],
  cuadrillas: CuadrillaCatalogo[],
  ticket: string,
  fecha: string,
  excluirId?: string,
) {
  const ticketNormalizado = ticket.trim().toLocaleUpperCase("es");
  const existente = filas.find((item) => item.id !== excluirId
    && item.ticket.trim().toLocaleUpperCase("es") === ticketNormalizado);
  if (existente) {
    const nombreCuadrilla = existente.cuadrilla_id
      ? cuadrillas.find((item) => item.id === existente.cuadrilla_id)?.nombre ?? "desconocida"
      : "sin cuadrilla asignada";
    const fechaVisible = new Date(`${fecha}T00:00:00`).toLocaleDateString("es-AR");
    throw new Error(`El TK ${existente.ticket} ya fue coordinado el ${fechaVisible} en la cuadrilla ${nombreCuadrilla}.`);
  }
}

function validarClienteDuplicadoEnFilas(
  filas: { id: string; ticket: string; cliente: string; cuadrilla_id: string | null }[],
  cuadrillas: CuadrillaCatalogo[],
  cliente: string,
  fecha: string,
  excluirId?: string,
) {
  const clienteNormalizado = cliente.trim().toLocaleUpperCase("es");
  const existente = filas.find((item) => item.id !== excluirId
    && item.cliente.trim().toLocaleUpperCase("es") === clienteNormalizado);
  if (existente) {
    const nombreCuadrilla = existente.cuadrilla_id
      ? cuadrillas.find((item) => item.id === existente.cuadrilla_id)?.nombre ?? "desconocida"
      : "sin cuadrilla asignada";
    const fechaVisible = new Date(`${fecha}T00:00:00`).toLocaleDateString("es-AR");
    throw new Error(`El cliente ${existente.cliente} ya fue coordinado el ${fechaVisible} en la cuadrilla ${nombreCuadrilla}.`);
  }
}

function mapearCoordinacion(row: {
  id: string; fecha: string; ticket: string; cliente: string; tercerizada_id: string | null;
  cuadrilla_id: string | null; horario_id: string | null; tecnologia_id: string; categoria_id: string;
  observaciones: string | null; zona_id: string | null; estado_id: string; orden: number; ubicacion: string | null;
}, extrasIds: string[] = []): Coordinacion {
  return {
    id: row.id, fecha: row.fecha, ticket: row.ticket, cliente: row.cliente,
    tercerizadaId: row.tercerizada_id, cuadrillaId: row.cuadrilla_id, horarioId: row.horario_id,
    tecnologiaId: row.tecnologia_id, categoriaId: row.categoria_id, observaciones: row.observaciones ?? "",
    zona: row.zona_id, estadoId: row.estado_id, orden: row.orden, ubicacion: row.ubicacion ?? "", extrasIds,
  };
}

function mapearCustodia(row: { id: string; fecha: string; tipo: TipoCustodia; cuadrilla_id: string; horario_retiro: string }): SolicitudCustodia {
  return { id: row.id, fecha: row.fecha, tipo: row.tipo, cuadrillaId: row.cuadrilla_id, horarioId: row.horario_retiro };
}

export function DemoDataProvider({ children }: { children: ReactNode }) {
  const [coordinaciones, setCoordinaciones] = useState<Coordinacion[]>([]);
  const [fechasConCoordinaciones, setFechasConCoordinaciones] = useState<string[]>([]);
  const [custodias, setCustodias] = useState<SolicitudCustodia[]>([]);
  const [rangos, setRangos] = useState<RangoCuadrilla[]>([]);
  const [errorRangos, setErrorRangos] = useState<string | null>(null);
  const [feriados, setFeriados] = useState<FeriadoInterno[]>([]);
  const [diasLluviosos, setDiasLluviosos] = useState<string[]>([]);
  const [catalogos, setCatalogos] = useState<CatalogosDemo>(CATALOGOS_INICIALES);
  const [rolAutenticado, setRolAutenticado] = useState<DemoRole>("COORDINADOR");
  const [usuarioEnContexto, setUsuarioEnContexto] = useState<ContextoUsuario | null>(null);
  const rolDemo = usuarioEnContexto?.rol ?? rolAutenticado;
  const [usuarioActual, setUsuarioActual] = useState<UsuarioActual | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoExtraAviso, setAutoExtraAviso] = useState(0);

  useEffect(() => {
    if (!autoExtraAviso) return;
    const timeout = window.setTimeout(() => setAutoExtraAviso(0), 4500);
    return () => window.clearTimeout(timeout);
  }, [autoExtraAviso]);

  const cargarDatos = useCallback(async (usuarioId: string, email: string) => {
    const supabase = createClient();
    setReady(false);
    setError(null);
    try {
      const perfilQuery = await supabase.from("usuarios").select("id,nombre_completo,rol_id,activo").eq("id", usuarioId).maybeSingle();
      lanzarError(perfilQuery.error);
      if (!perfilQuery.data || !perfilQuery.data.activo) throw new Error("Tu perfil no está activo en Coordinaciones WN.");
      const rolQuery = await supabase.from("roles").select("codigo").eq("id", perfilQuery.data.rol_id).single();
      lanzarError(rolQuery.error);
      if (!rolQuery.data) throw new Error("El perfil no tiene un rol válido asignado.");
      const rolReal: DemoRole = rolQuery.data.codigo === "JEFE" || rolQuery.data.codigo === "SUPERVISOR" || rolQuery.data.codigo === "SOPORTE" ? rolQuery.data.codigo : "COORDINADOR";
      let contexto: ContextoUsuario | null = null;
      const contextoGuardado = rolReal === "JEFE" && typeof window !== "undefined" ? window.sessionStorage.getItem("coordi-usuario-contexto") : null;
      if (contextoGuardado && contextoGuardado !== usuarioId) {
        const perfilContexto = await supabase.from("usuarios").select("id,nombre_completo,rol_id,activo").eq("id", contextoGuardado).maybeSingle();
        if (perfilContexto.data?.activo) {
          const rolContexto = await supabase.from("roles").select("codigo").eq("id", perfilContexto.data.rol_id).single();
          if (!rolContexto.error && rolContexto.data) {
            const codigo = rolContexto.data.codigo;
            contexto = { id: perfilContexto.data.id, nombre: perfilContexto.data.nombre_completo || "Usuario", rol: codigo === "JEFE" || codigo === "SUPERVISOR" || codigo === "SOPORTE" ? codigo : "COORDINADOR" };
          }
        }
        if (!contexto) window.sessionStorage.removeItem("coordi-usuario-contexto");
      }

      if (rolReal === "SOPORTE") {
        const [fechasQ, feriadosQ, personalQ, relacionesPersonalQ, diasLluviososQ] = await Promise.all([
          supabase.rpc("fechas_con_coordinaciones_calendario"),
          supabase.from("feriados").select("fecha,es_feriado,creado_por,created_at,updated_at").order("fecha"),
          supabase.from("personal_interno").select("id,nombre,activo,orden,created_at"),
          supabase.from("feriado_personal").select("fecha,personal_id,orden").order("orden"),
          supabase.from("dias_lluviosos").select("fecha").order("fecha"),
        ]);
        [fechasQ, feriadosQ, personalQ, relacionesPersonalQ].forEach((query) => lanzarError(query.error));
        if (diasLluviososQ.error && diasLluviososQ.error.code !== "42P01") lanzarError(diasLluviososQ.error);
        const nombresPersonal = new Map((personalQ.data ?? []).map((item) => [item.id, item.nombre]));
        const personalPorFecha = new Map<string, string[]>();
        for (const relacion of relacionesPersonalQ.data ?? []) {
          const nombre = nombresPersonal.get(relacion.personal_id);
          if (nombre) personalPorFecha.set(relacion.fecha, [...(personalPorFecha.get(relacion.fecha) ?? []), nombre]);
        }
        setCatalogos(CATALOGOS_INICIALES);
        setCoordinaciones([]);
        setFechasConCoordinaciones((fechasQ.data ?? []).map((item) => item.fecha));
        setCustodias([]);
        setRangos([]);
        setErrorRangos(null);
        setFeriados((feriadosQ.data ?? []).map((row) => ({ fecha: row.fecha, esFeriado: row.es_feriado, personalInterno: personalPorFecha.get(row.fecha) ?? [] })));
        setDiasLluviosos((diasLluviososQ.data ?? []).map((row) => row.fecha));
        setRolAutenticado(rolReal);
        setUsuarioEnContexto(null);
        setUsuarioActual({ id: usuarioId, nombre: perfilQuery.data.nombre_completo || email.split("@")[0], email });
        setReady(true);
        return;
      }

      const [tercerizadasQ, cuadrillasQ, tecnologiasQ, categoriasQ, horariosQ, zonasQ, estadosQ, extrasQ,
        coordinacionesQ, relacionesExtrasQ, custodiasQ, feriadosQ, personalQ, relacionesPersonalQ, diasLluviososQ] = await Promise.all([
        supabase.from("tercerizadas").select("id,nombre,activo,orden").order("orden"),
        supabase.from("cuadrillas").select("id,nombre,tercerizada_id,zona_id,activo,orden").order("orden"),
        supabase.from("tecnologias").select("id,nombre,activo,orden").order("orden"),
        supabase.from("categorias").select("id,nombre,activo,orden").order("orden"),
        supabase.from("horarios").select("id,nombre,activo,orden").order("orden"),
        supabase.from("zonas").select("id,nombre,activo,orden,latitud,longitud").order("orden"),
        supabase.from("estados").select("id,nombre,activo,orden").order("orden"),
        supabase.from("extras").select("id,nombre,activo,orden").order("orden"),
        supabase.from("coordinaciones").select("id,fecha,ticket,cliente,tercerizada_id,cuadrilla_id,horario_id,tecnologia_id,categoria_id,observaciones,zona_id,estado_id,orden,ubicacion").order("fecha").order("created_at"),
        supabase.from("coordinacion_extras").select("coordinacion_id,extra_id"),
        supabase.from("custodias").select("id,fecha,tipo,cuadrilla_id,horario_retiro").order("fecha").order("created_at"),
        supabase.from("feriados").select("fecha,es_feriado,creado_por,created_at,updated_at").order("fecha"),
        supabase.from("personal_interno").select("id,nombre,activo,orden,created_at"),
        supabase.from("feriado_personal").select("fecha,personal_id,orden").order("orden"),
        supabase.from("dias_lluviosos").select("fecha").order("fecha"),
      ]);
      [tercerizadasQ, cuadrillasQ, tecnologiasQ, categoriasQ, horariosQ, zonasQ, estadosQ, extrasQ,
        coordinacionesQ, relacionesExtrasQ, custodiasQ, feriadosQ, personalQ, relacionesPersonalQ].forEach((query) => lanzarError(query.error));
      if (diasLluviososQ.error && diasLluviososQ.error.code !== "42P01") lanzarError(diasLluviososQ.error);

      const rangosQ = await supabase.from("rangos_cuadrilla").select("fecha,cuadrilla_id,cantidad_tickets,no_trabaja").order("fecha");
      if (rangosQ.error) {
        setRangos([]);
        setErrorRangos(rangosQ.error.code === "42P01"
          ? "La tabla de Rango todavía no existe. Aplicá la migración 202610120001_rangos_cuadrillas.sql en Supabase."
          : `No se pudieron cargar los rangos: ${rangosQ.error.message}`);
      } else {
        setRangos((rangosQ.data ?? []).map((rango) => ({
          fecha: rango.fecha, cuadrillaId: rango.cuadrilla_id,
          cantidadTickets: rango.cantidad_tickets, noTrabaja: rango.no_trabaja,
        })));
        setErrorRangos(null);
      }

      const coordinacionExtras = new Map<string, string[]>();
      for (const relacion of relacionesExtrasQ.data ?? []) {
        coordinacionExtras.set(relacion.coordinacion_id, [...(coordinacionExtras.get(relacion.coordinacion_id) ?? []), relacion.extra_id]);
      }
      const nombresPersonal = new Map((personalQ.data ?? []).map((item) => [item.id, item.nombre]));
      const personalPorFecha = new Map<string, string[]>();
      for (const relacion of relacionesPersonalQ.data ?? []) {
        const nombre = nombresPersonal.get(relacion.personal_id);
        if (nombre) personalPorFecha.set(relacion.fecha, [...(personalPorFecha.get(relacion.fecha) ?? []), nombre]);
      }

      setCatalogos({
        tercerizadas: (tercerizadasQ.data ?? []).map(({ id, nombre, activo }) => ({ id, nombre, activo })),
        cuadrillas: (cuadrillasQ.data ?? []).map(({ id, nombre, tercerizada_id, activo }) => ({ id, nombre, tercerizadaId: tercerizada_id ?? "", activo })),
        tecnologias: (tecnologiasQ.data ?? []).map(({ id, nombre, activo }) => ({ id, nombre, activo })),
        categorias: (categoriasQ.data ?? []).map(({ id, nombre, activo }) => ({ id, nombre, activo })),
        horarios: (horariosQ.data ?? []).map(({ id, nombre, activo }) => ({ id, nombre, activo })),
        zonas: (zonasQ.data ?? []).map(({ id, nombre, activo, latitud, longitud }) => ({ id, nombre, activo, latitud, longitud })),
        estados: (estadosQ.data ?? []).map(({ id, nombre, activo }) => ({ id, nombre, activo })),
        extras: (extrasQ.data ?? []).map(({ id, nombre, activo }) => ({ id, nombre, activo })),
      });
      setCoordinaciones((coordinacionesQ.data ?? []).map((row) => mapearCoordinacion(row, coordinacionExtras.get(row.id) ?? [])));
      setFechasConCoordinaciones([...new Set((coordinacionesQ.data ?? []).map((row) => row.fecha))]);
      setCustodias((custodiasQ.data ?? []).map(mapearCustodia));
      setFeriados((feriadosQ.data ?? []).map((row) => ({ fecha: row.fecha, esFeriado: row.es_feriado, personalInterno: personalPorFecha.get(row.fecha) ?? [] })));
      setDiasLluviosos((diasLluviososQ.data ?? []).map((row) => row.fecha));
      setRolAutenticado(rolReal);
      setUsuarioEnContexto(contexto);
      setUsuarioActual({ id: usuarioId, nombre: perfilQuery.data.nombre_completo || email.split("@")[0], email });
      setReady(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudieron cargar los datos de Supabase.");
      setReady(true);
    }
  }, []);

  useEffect(() => {
    const supabase = createClient();
    let vigente = true;
    const cargarUsuario = async (user: { id: string; email?: string } | null) => {
      if (!vigente) return;
      if (!user) {
        setUsuarioActual(null);
        setRolAutenticado("COORDINADOR");
        setUsuarioEnContexto(null);
        if (typeof window !== "undefined") window.sessionStorage.removeItem("coordi-usuario-contexto");
        setCoordinaciones([]); setFechasConCoordinaciones([]); setCustodias([]); setRangos([]); setErrorRangos(null); setFeriados([]);
        setReady(true);
        return;
      }
      await cargarDatos(user.id, user.email ?? "");
    };

    void supabase.auth.getUser().then(({ data }) => cargarUsuario(data.user));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      queueMicrotask(() => { void cargarUsuario(session?.user ?? null); });
    });
    return () => { vigente = false; subscription.unsubscribe(); };
  }, [cargarDatos]);

  const seleccionarUsuarioContexto = useCallback((usuario: ContextoUsuario | null) => {
    setUsuarioEnContexto(usuario);
    if (typeof window !== "undefined") {
      if (usuario) window.sessionStorage.setItem("coordi-usuario-contexto", usuario.id);
      else window.sessionStorage.removeItem("coordi-usuario-contexto");
    }
  }, []);

  const crearCoordinacion = useCallback(async (nueva: NuevaCoordinacion) => {
    validarTicketDuplicado(coordinaciones, catalogos.cuadrillas, nueva.ticket, nueva.fecha);
    validarClienteDuplicado(coordinaciones, catalogos.cuadrillas, nueva.cliente, nueva.fecha);
    const supabase = createClient();
    const { data: coordinacionesDelDia, error: consultaDuplicadosError } = await supabase
      .from("coordinaciones")
      .select("id,ticket,cliente,cuadrilla_id")
      .eq("fecha", nueva.fecha);
    lanzarError(consultaDuplicadosError);
    validarTicketDuplicadoEnFilas(coordinacionesDelDia ?? [], catalogos.cuadrillas, nueva.ticket, nueva.fecha);
    validarClienteDuplicadoEnFilas(coordinacionesDelDia ?? [], catalogos.cuadrillas, nueva.cliente, nueva.fecha);
    const { data: auth } = await supabase.auth.getUser();
    const extras = extrasConHuaweiSiCorresponde(nueva, catalogos);
    const orden = coordinaciones.filter((item) => item.fecha === nueva.fecha && item.tercerizadaId === nueva.tercerizadaId && item.cuadrillaId === nueva.cuadrillaId).reduce((mayor, item) => Math.max(mayor, item.orden), -1) + 1;
    const { data, error: insertError } = await supabase.from("coordinaciones").insert({
      fecha: nueva.fecha, ticket: nueva.ticket, cliente: nueva.cliente, tercerizada_id: nueva.tercerizadaId,
      cuadrilla_id: nueva.cuadrillaId, horario_id: nueva.horarioId, tecnologia_id: nueva.tecnologiaId,
      categoria_id: nueva.categoriaId, observaciones: nueva.observaciones || null, zona_id: nueva.zona, orden, ubicacion: nueva.ubicacion || null,
      estado_id: nueva.estadoId, creado_por: usuarioEnContexto?.id ?? auth.user?.id ?? null,
    }).select("id,fecha,ticket,cliente,tercerizada_id,cuadrilla_id,horario_id,tecnologia_id,categoria_id,observaciones,zona_id,estado_id,orden,ubicacion").single();
    lanzarError(insertError);
    if (!data) throw new Error("Supabase no devolvió la coordinación creada.");
    if (extras.extrasIds.length) {
      const { error: extrasError } = await supabase.from("coordinacion_extras").insert(extras.extrasIds.map((extraId) => ({ coordinacion_id: data.id, extra_id: extraId })));
      lanzarError(extrasError);
    }
    setCoordinaciones((actuales) => [...actuales, mapearCoordinacion(data, extras.extrasIds)]);
    if (extras.agregado) setAutoExtraAviso((actual) => actual + 1);
  }, [catalogos, coordinaciones, usuarioEnContexto]);

  const actualizarCoordinacion = useCallback(async (id: string, actualizacion: NuevaCoordinacion) => {
    validarTicketDuplicado(coordinaciones, catalogos.cuadrillas, actualizacion.ticket, actualizacion.fecha, id);
    validarClienteDuplicado(coordinaciones, catalogos.cuadrillas, actualizacion.cliente, actualizacion.fecha, id);
    const supabase = createClient();
    const { data: coordinacionesDelDia, error: consultaDuplicadosError } = await supabase
      .from("coordinaciones")
      .select("id,ticket,cliente,cuadrilla_id")
      .eq("fecha", actualizacion.fecha);
    lanzarError(consultaDuplicadosError);
    validarTicketDuplicadoEnFilas(coordinacionesDelDia ?? [], catalogos.cuadrillas, actualizacion.ticket, actualizacion.fecha, id);
    validarClienteDuplicadoEnFilas(coordinacionesDelDia ?? [], catalogos.cuadrillas, actualizacion.cliente, actualizacion.fecha, id);
    const anterior = coordinaciones.find((item) => item.id === id);
    const extras = extrasConHuaweiSiCorresponde(actualizacion, catalogos);
    const cambiaGrupo = anterior && (anterior.fecha !== actualizacion.fecha || anterior.tercerizadaId !== actualizacion.tercerizadaId || anterior.cuadrillaId !== actualizacion.cuadrillaId);
    const orden = cambiaGrupo
      ? coordinaciones.filter((item) => item.id !== id && item.fecha === actualizacion.fecha && item.tercerizadaId === actualizacion.tercerizadaId && item.cuadrillaId === actualizacion.cuadrillaId).reduce((mayor, item) => Math.max(mayor, item.orden), -1) + 1
      : anterior?.orden ?? 0;
    const { error: updateError } = await supabase.from("coordinaciones").update({
      fecha: actualizacion.fecha, ticket: actualizacion.ticket, cliente: actualizacion.cliente,
      tercerizada_id: actualizacion.tercerizadaId, cuadrilla_id: actualizacion.cuadrillaId,
      horario_id: actualizacion.horarioId, tecnologia_id: actualizacion.tecnologiaId,
      categoria_id: actualizacion.categoriaId, observaciones: actualizacion.observaciones || null,
      zona_id: actualizacion.zona, estado_id: actualizacion.estadoId, orden, ubicacion: actualizacion.ubicacion || null,
    }).eq("id", id);
    lanzarError(updateError);
    const { error: removeExtrasError } = await supabase.from("coordinacion_extras").delete().eq("coordinacion_id", id);
    lanzarError(removeExtrasError);
    if (extras.extrasIds.length) {
      const { error: extrasError } = await supabase.from("coordinacion_extras").insert(extras.extrasIds.map((extraId) => ({ coordinacion_id: id, extra_id: extraId })));
      lanzarError(extrasError);
    }
    setCoordinaciones((actuales) => actuales.map((item) => item.id === id ? { ...actualizacion, extrasIds: extras.extrasIds, id, orden } : item));
    if (extras.agregado) setAutoExtraAviso((actual) => actual + 1);
  }, [catalogos, coordinaciones]);

  const asignarCoordinaciones = useCallback(async (ids: string[], cuadrillaId: string) => {
    if (ids.length === 0) throw new Error("Seleccioná al menos un caso.");
    const cuadrilla = catalogos.cuadrillas.find((item) => item.id === cuadrillaId && item.activo !== false);
    if (!cuadrilla) throw new Error("La cuadrilla elegida ya no está disponible.");

    const seleccionadas = ids.map((id) => coordinaciones.find((item) => item.id === id));
    if (seleccionadas.some((item) => !item)) throw new Error("No se encontraron todos los casos seleccionados. Actualizá la página y volvé a seleccionar.");
    const fecha = seleccionadas[0]?.fecha;
    if (!fecha || seleccionadas.some((item) => item?.fecha !== fecha)) {
      throw new Error("Seleccioná casos del mismo día para moverlos juntos.");
    }

    const supabase = createClient();
    const { error: asignacionError } = await supabase.rpc("asignar_coordinaciones_a_cuadrilla", {
      p_ids: ids,
      p_cuadrilla_id: cuadrillaId,
    });
    lanzarError(asignacionError);

    const idsSeleccionados = new Set(ids);
    const existentes = coordinaciones
      .filter((item) => !idsSeleccionados.has(item.id) && item.fecha === fecha && (item.tercerizadaId ?? "") === cuadrilla.tercerizadaId && item.cuadrillaId === cuadrillaId)
      .sort((a, b) => a.orden - b.orden);
    const ordenInicial = existentes.reduce((mayor, item) => Math.max(mayor, item.orden), -1) + 1;
    const ordenes = new Map(ids.map((id, index) => [id, ordenInicial + index]));
    setCoordinaciones((actuales) => actuales.map((item) => idsSeleccionados.has(item.id)
      ? { ...item, tercerizadaId: cuadrilla.tercerizadaId || null, cuadrillaId, orden: ordenes.get(item.id) ?? item.orden }
      : item));
  }, [catalogos.cuadrillas, coordinaciones]);

  const moverCoordinacionesAFecha = useCallback(async (ids: string[], fecha: string) => {
    if (ids.length === 0) throw new Error("Seleccioná al menos un caso.");
    if (!fecha) throw new Error("Elegí una fecha de destino.");
    const supabase = createClient();
    const { data, error: moverError } = await supabase.rpc("mover_coordinaciones_a_fecha", {
      p_ids: ids,
      p_fecha: fecha,
    });
    lanzarError(moverError);
    const ordenes = new Map((data ?? []).map((fila) => [fila.coordinacion_id, fila.orden_nuevo] as const));
    const idsSeleccionados = new Set(ids);
    setCoordinaciones((actuales) => actuales.map((item) => idsSeleccionados.has(item.id)
      ? { ...item, fecha, orden: ordenes.get(item.id) ?? item.orden }
      : item));
  }, []);

  const moverCoordinacion = useCallback(async (id: string, tercerizadaId: string | null, cuadrillaId: string | null) => {
    const anterior = coordinaciones.find((item) => item.id === id);
    if (!anterior) throw new Error("No se encontró la coordinación que querés mover.");
    const orden = coordinaciones
      .filter((item) => item.id !== id && item.fecha === anterior.fecha && item.tercerizadaId === tercerizadaId && item.cuadrillaId === cuadrillaId)
      .reduce((mayor, item) => Math.max(mayor, item.orden), -1) + 1;
    const supabase = createClient();
    const { data, error: moverError } = await supabase.from("coordinaciones")
      .update({ tercerizada_id: tercerizadaId, cuadrilla_id: cuadrillaId, orden })
      .eq("id", id)
      .select("id")
      .maybeSingle();
    lanzarError(moverError);
    if (!data) throw new Error("No se encontró la coordinación o no tenés permiso para moverla.");
    setCoordinaciones((actuales) => actuales.map((item) => item.id === id ? { ...item, tercerizadaId, cuadrillaId, orden } : item));
  }, [coordinaciones]);

  const eliminarCoordinacion = useCallback(async (id: string) => {
    const supabase = createClient();
    const { data, error: deleteError } = await supabase.from("coordinaciones").delete().eq("id", id).select("id").maybeSingle();
    lanzarError(deleteError);
    if (!data) throw new Error("No se encontró la coordinación o no tenés permiso para eliminarla.");
    setCoordinaciones((actuales) => actuales.filter((item) => item.id !== id));
  }, []);

  const reordenarCoordinaciones = useCallback(async (ids: string[]) => {
    if (ids.length < 2) return;
    const supabase = createClient();
    const { error: ordenError } = await supabase.rpc("reordenar_coordinaciones", { p_ids: ids });
    lanzarError(ordenError);
    const ordenes = new Map(ids.map((id, index) => [id, index]));
    setCoordinaciones((actuales) => actuales.map((item) => ordenes.has(item.id) ? { ...item, orden: ordenes.get(item.id)! } : item));
  }, []);

  const crearSolicitudCustodia = useCallback(async (nueva: NuevaSolicitudCustodia) => {
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    const { data, error: insertError } = await supabase.from("custodias").insert({
      fecha: nueva.fecha, tipo: nueva.tipo, cuadrilla_id: nueva.cuadrillaId,
      horario_retiro: nueva.horarioId, creado_por: usuarioEnContexto?.id ?? auth.user?.id ?? null,
    }).select("id,fecha,tipo,cuadrilla_id,horario_retiro").single();
    lanzarError(insertError);
    if (!data) throw new Error("Supabase no devolvió la solicitud creada.");
    setCustodias((actuales) => [mapearCustodia(data), ...actuales]);
  }, [usuarioEnContexto]);

  const eliminarSolicitudCustodia = useCallback(async (id: string) => {
    const supabase = createClient();
    const { data, error: deleteError } = await supabase.from("custodias").delete().eq("id", id).select("id").maybeSingle();
    lanzarError(deleteError);
    if (!data) throw new Error("No se encontró la solicitud o no tenés permiso para eliminarla.");
    setCustodias((actuales) => actuales.filter((solicitud) => solicitud.id !== id));
  }, []);

  const guardarRangos = useCallback(async (fecha: string, filas: Omit<RangoCuadrilla, "fecha">[]) => {
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new Error("Iniciá sesión para guardar el rango.");
    const filasConfiguradas = filas.filter((fila) => fila.noTrabaja || fila.cantidadTickets !== null);
    const filasSinRango = filas.filter((fila) => !fila.noTrabaja && fila.cantidadTickets === null);
    const filasParaGuardar = filasConfiguradas.map((fila) => ({
      fecha,
      cuadrilla_id: fila.cuadrillaId,
      cantidad_tickets: fila.noTrabaja ? null : fila.cantidadTickets,
      no_trabaja: fila.noTrabaja,
      actualizado_por: usuarioEnContexto?.id ?? auth.user.id,
    }));
    if (filasParaGuardar.length > 0) {
      const { error: guardarError } = await supabase.from("rangos_cuadrilla").upsert(filasParaGuardar, { onConflict: "fecha,cuadrilla_id" });
      lanzarError(guardarError);
    }
    const idsSinRango = filasSinRango.map((fila) => fila.cuadrillaId);
    if (idsSinRango.length > 0) {
      const { error: eliminarError } = await supabase.from("rangos_cuadrilla").delete().eq("fecha", fecha).in("cuadrilla_id", idsSinRango);
      lanzarError(eliminarError);
    }
    const idsActualizados = new Set(filas.map((fila) => fila.cuadrillaId));
    setRangos((actuales) => [
      ...actuales.filter((rango) => rango.fecha !== fecha || !idsActualizados.has(rango.cuadrillaId)),
      ...filasConfiguradas.map((fila) => ({ ...fila, cantidadTickets: fila.noTrabaja ? null : fila.cantidadTickets, fecha })),
    ]);
    setErrorRangos(null);
  }, [usuarioEnContexto]);

  const guardarFeriado = useCallback(async (feriado: FeriadoInterno) => {
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    const nombres = [...new Set(feriado.personalInterno.map((nombre) => nombre.trim()).filter(Boolean))];
    if (!feriado.esFeriado && nombres.length === 0) {
      const { error: deleteError } = await supabase.from("feriados").delete().eq("fecha", feriado.fecha);
      lanzarError(deleteError);
      setFeriados((actuales) => actuales.filter((item) => item.fecha !== feriado.fecha));
      return;
    }
    const { error: feriadoError } = await supabase.from("feriados").upsert({ fecha: feriado.fecha, es_feriado: feriado.esFeriado, creado_por: usuarioEnContexto?.id ?? auth.user?.id ?? null });
    lanzarError(feriadoError);
    const { data: personal, error: personalError } = nombres.length
      ? await supabase.from("personal_interno").upsert(nombres.map((nombre, orden) => ({ nombre, orden })), { onConflict: "nombre" }).select("id,nombre")
      : { data: [], error: null };
    lanzarError(personalError);
    const { error: limpiarError } = await supabase.from("feriado_personal").delete().eq("fecha", feriado.fecha);
    lanzarError(limpiarError);
    if (personal?.length) {
      const { error: asociacionError } = await supabase.from("feriado_personal").insert(personal.map((item, orden) => ({ fecha: feriado.fecha, personal_id: item.id, orden })));
      lanzarError(asociacionError);
    }
    setFeriados((actuales) => [...actuales.filter((item) => item.fecha !== feriado.fecha), { ...feriado, personalInterno: nombres }].sort((a, b) => a.fecha.localeCompare(b.fecha)));
  }, [usuarioEnContexto]);

  const quitarFeriado = useCallback(async (fecha: string) => {
    const supabase = createClient();
    const { error: deleteError } = await supabase.from("feriados").delete().eq("fecha", fecha);
    lanzarError(deleteError);
    setFeriados((actuales) => actuales.filter((item) => item.fecha !== fecha));
  }, []);

  const marcarDiaLluvioso = useCallback(async (fecha: string, llovio: boolean) => {
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new Error("Iniciá sesión para guardar la marca de lluvia.");
    if (llovio) {
      const { error: insertError } = await supabase.from("dias_lluviosos").upsert({ fecha }, { onConflict: "fecha" });
      lanzarError(insertError);
      setDiasLluviosos((actuales) => [...new Set([...actuales, fecha])].sort());
      return;
    }
    const { error: deleteError } = await supabase.from("dias_lluviosos").delete().eq("fecha", fecha);
    lanzarError(deleteError);
    setDiasLluviosos((actuales) => actuales.filter((item) => item !== fecha));
  }, []);

  const guardarCatalogo = useCallback(async (tipo: CatalogoKey, opciones: CatalogosDemo[CatalogoKey]) => {
    const supabase = createClient();
    const anteriores = catalogos[tipo] as CatalogOption[];
    const opcionesActivasAnteriores = anteriores.filter((opcion) => opcion.activo !== false);
    const nuevas = opciones as CatalogOption[];
    const idsNuevos = new Set(nuevas.map((opcion) => opcion.id));
    const eliminados = opcionesActivasAnteriores.map((opcion) => opcion.id).filter((id) => !idsNuevos.has(id));
    const cuadrillasArchivadas = tipo === "tercerizadas"
      ? catalogos.cuadrillas.filter((cuadrilla) => cuadrilla.activo !== false && eliminados.includes(cuadrilla.tercerizadaId)).map((cuadrilla) => cuadrilla.id)
      : [];
    const filas = tipo === "cuadrillas"
      ? (opciones as CuadrillaCatalogo[]).map((opcion, orden) => ({ id: opcion.id, nombre: opcion.nombre, tercerizada_id: opcion.tercerizadaId, activo: true, orden: (orden + 1) * 10 }))
      : tipo === "zonas"
        ? (opciones as ZonaCatalogOption[]).map((opcion, orden) => ({ id: opcion.id, nombre: opcion.nombre, activo: true, orden: (orden + 1) * 10, latitud: opcion.latitud, longitud: opcion.longitud }))
        : nuevas.map((opcion, orden) => ({ id: opcion.id, nombre: opcion.nombre, activo: true, orden: (orden + 1) * 10 }));

    const { error: saveError } = await supabase.from(tipo).upsert(filas as never[], { onConflict: "id" });
    lanzarError(saveError);
    if (cuadrillasArchivadas.length) {
      const { error: archiveCrewsError } = await supabase.from("cuadrillas").update({ activo: false }).in("id", cuadrillasArchivadas);
      lanzarError(archiveCrewsError);
    }
    if (eliminados.length) {
      const { error: archiveError } = await supabase.from(tipo).update({ activo: false } as never).in("id", eliminados);
      lanzarError(archiveError);
    }

    setCatalogos((actuales) => {
      const actualesTipo = actuales[tipo] as CatalogOption[];
      const archivadas = actualesTipo
        .filter((opcion) => opcion.activo === false || eliminados.includes(opcion.id))
        .map((opcion) => ({ ...opcion, activo: false }));
      const idsArchivados = new Set(archivadas.map((opcion) => opcion.id));
      const activas = nuevas.map((opcion) => ({ ...opcion, activo: true }));
      const actualizados = {
        ...actuales,
        [tipo]: [...activas, ...archivadas.filter((opcion) => !idsNuevos.has(opcion.id))],
      } as CatalogosDemo;
      if (tipo === "tercerizadas" && cuadrillasArchivadas.length) {
        actualizados.cuadrillas = actuales.cuadrillas.map((cuadrilla) => idsArchivados.has(cuadrilla.id) || cuadrillasArchivadas.includes(cuadrilla.id)
          ? { ...cuadrilla, activo: false }
          : cuadrilla);
      }
      return actualizados;
    });
  }, [catalogos]);

  const value = useMemo(() => ({
    coordinaciones, fechasConCoordinaciones, custodias, rangos, errorRangos, feriados, diasLluviosos, marcarDiaLluvioso, catalogos, rolDemo, rolAutenticado, usuarioActual, usuarioEnContexto, seleccionarUsuarioContexto,
    ready, error, crearCoordinacion, actualizarCoordinacion, asignarCoordinaciones, moverCoordinacionesAFecha, moverCoordinacion, eliminarCoordinacion, reordenarCoordinaciones, crearSolicitudCustodia, eliminarSolicitudCustodia,
    guardarRangos, guardarFeriado, quitarFeriado, guardarCatalogo,
  }), [coordinaciones, fechasConCoordinaciones, custodias, rangos, errorRangos, feriados, diasLluviosos, marcarDiaLluvioso, catalogos, rolDemo, rolAutenticado, usuarioActual, usuarioEnContexto, seleccionarUsuarioContexto, ready, error,
    crearCoordinacion, actualizarCoordinacion, asignarCoordinaciones, moverCoordinacionesAFecha, moverCoordinacion, eliminarCoordinacion, reordenarCoordinaciones, crearSolicitudCustodia, eliminarSolicitudCustodia, guardarRangos, guardarFeriado, quitarFeriado, guardarCatalogo]);

  return <DemoContext.Provider value={value}>
    {children}
    {autoExtraAviso > 0 && typeof document !== "undefined" && createPortal(<div className="automatic-extra-toast" role="status" aria-live="polite">
      <span className="automatic-extra-toast-icon" aria-hidden="true">✓</span>
      <span className="automatic-extra-toast-copy"><strong>Extra agregado</strong><span>Se agregó el extra “Huawei” de forma automática.</span></span>
      <button className="automatic-extra-toast-close" type="button" onClick={() => setAutoExtraAviso(0)} aria-label="Cerrar aviso">×</button>
    </div>, document.body)}
  </DemoContext.Provider>;
}

export function useCoordinacionesDemo() {
  const context = useContext(DemoContext);
  if (!context) throw new Error("useCoordinacionesDemo debe usarse dentro de DemoDataProvider.");
  return context;
}
