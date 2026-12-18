import { randomInt } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requestOriginIsAllowed } from "@/lib/security/request-origin";

type Pregunta = { enunciado: string; opciones: string[]; correcta: number };
const ROLES = ["COORDINADOR", "SUPERVISOR", "JEFE"];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status });

async function actorDe(request: NextRequest) {
  const session = await createClient();
  const { data: { user }, error } = await session.auth.getUser();
  if (error || !user) return { response: json({ error: "Iniciá sesión para continuar." }, 401) };
  const { data: rol, error: rolError } = await session.rpc("mi_rol");
  if (rolError || !rol || !ROLES.includes(rol)) return { response: json({ error: "No tenés permiso para usar Trivia." }, 403) };
  let usuarioId = user.id;
  let rolEfectivo = rol;
  const contextId = request.headers.get("x-user-context");
  if (contextId) {
    if (rol !== "JEFE") return { response: json({ error: "Solo Jefatura puede cambiar el contexto de usuario." }, 403) };
    const admin = createAdminClient();
    const { data: profile, error: profileError } = await admin.from("usuarios").select("id,rol_id,activo").eq("id", contextId).maybeSingle();
    if (profileError) throw profileError;
    if (!profile?.activo) return { response: json({ error: "El usuario seleccionado no existe o está inactivo." }, 404) };
    const { data: profileRole, error: roleError } = await admin.from("roles").select("codigo").eq("id", profile.rol_id).single();
    if (roleError) throw roleError;
    if (!ROLES.includes(profileRole.codigo)) return { response: json({ error: "El rol seleccionado no puede jugar." }, 403) };
    usuarioId = contextId;
    rolEfectivo = profileRole.codigo;
  }
  return { usuarioId, rol, rolEfectivo };
}

function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "No se pudo completar la operación de Trivia.";
  return json({ error: message }, message.includes("SUPABASE_SECRET_KEY") ? 503 : 500);
}
function esFecha(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function validarTrivia(body: Record<string, unknown>) {
  const preguntas = body.preguntas as Pregunta[];
  const premios = body.premios as string[];
  if (!esFecha(body.semana_inicio) || new Date(`${body.semana_inicio}T00:00:00Z`).getUTCDay() !== 1) throw new Error("La semana debe comenzar un lunes.");
  if (!Array.isArray(preguntas) || preguntas.length !== 10 || preguntas.some((p) => !p || typeof p.enunciado !== "string" || !p.enunciado.trim() || p.enunciado.length > 300 || !Array.isArray(p.opciones) || p.opciones.length !== 4 || p.opciones.some((o) => typeof o !== "string" || !o.trim() || o.length > 120) || !Number.isInteger(p.correcta) || p.correcta < 0 || p.correcta > 3)) throw new Error("Completá las 10 preguntas con cuatro opciones y una respuesta correcta.");
  if (!Array.isArray(premios) || premios.length < 2 || premios.length > 8 || premios.some((p) => typeof p !== "string" || !p.trim() || p.length > 80)) throw new Error("La ruleta debe tener entre 2 y 8 premios.");
  const tiempo = Number(body.tiempo_por_pregunta);
  if (!Number.isInteger(tiempo) || tiempo < 5 || tiempo > 180) throw new Error("El tiempo debe estar entre 5 y 180 segundos.");
  return { preguntas, premios: premios.map((p) => p.trim()), tiempo };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await actorDe(request);
    if ("response" in auth) return auth.response;
    const admin = createAdminClient();
    const week = request.nextUrl.searchParams.get("semana_inicio") ?? "";
    const adminMode = request.nextUrl.searchParams.get("modo") === "admin";
    if (adminMode && auth.rol !== "JEFE") return json({ error: "Solo Jefatura puede administrar la trivia." }, 403);
    if (week && !esFecha(week)) return json({ error: "La semana seleccionada no es válida." }, 400);
    let query = admin.from("trivias_semanales").select("*");
    if (week) query = query.eq("semana_inicio", week);
    else {
      if (auth.rol !== "JEFE") query = query.eq("estado", "PUBLICADA");
      query = query.lte("semana_inicio", new Date().toISOString().slice(0, 10)).order("semana_inicio", { ascending: false }).limit(1);
    }
    const { data: trivia, error } = await query.maybeSingle();
    if (error) throw error;
    if (!trivia) return json({ trivia: null, intento: null });
    const { data: intento, error: attemptError } = await admin.from("trivia_intentos").select("id,pregunta_inicio_at,pregunta_actual,respuestas,correctas,finalizado_at,premio,girado_at").eq("trivia_id", trivia.id).eq("usuario_id", auth.usuarioId).maybeSingle();
    if (attemptError) throw attemptError;
    if (adminMode) return json({ trivia, intento, canEdit: true });
    const preguntas = (trivia.preguntas as Pregunta[]).map(({ enunciado, opciones }) => ({ enunciado, opciones }));
    return json({ trivia: { id: trivia.id, semana_inicio: trivia.semana_inicio, tiempo_por_pregunta: trivia.tiempo_por_pregunta, estado: trivia.estado, preguntas, premios: trivia.premios }, intento });
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: NextRequest) {
  if (!requestOriginIsAllowed(request)) return json({ error: "Origen de solicitud no permitido." }, 403);
  try {
    const auth = await actorDe(request);
    if ("response" in auth) return auth.response;
    const body = await request.json() as Record<string, any>;
    const admin = createAdminClient();
    if (body.accion === "guardar" || body.accion === "publicar") {
      if (auth.rol !== "JEFE") return json({ error: "Solo Jefatura puede configurar la trivia." }, 403);
      const { preguntas, premios, tiempo } = validarTrivia(body);
      const { data: existing, error: existingError } = await admin.from("trivias_semanales").select("id,estado").eq("semana_inicio", body.semana_inicio).maybeSingle();
      if (existingError) throw existingError;
      if (existing?.estado === "PUBLICADA") {
        const { count, error } = await admin.from("trivia_intentos").select("id", { count: "exact", head: true }).eq("trivia_id", existing.id);
        if (error) throw error;
        if ((count ?? 0) > 0) return json({ error: "Ya hay participantes; no se puede modificar una trivia publicada que alguien empezó." }, 409);
      }
      const row = { semana_inicio: body.semana_inicio as string, tiempo_por_pregunta: tiempo, estado: (body.accion === "publicar" ? "PUBLICADA" : "BORRADOR") as "PUBLICADA" | "BORRADOR", preguntas: preguntas as unknown as import("@/types/database").Json, premios: premios as import("@/types/database").Json, creado_por: auth.usuarioId, updated_at: new Date().toISOString() };
      const { data, error } = await admin.from("trivias_semanales").upsert(row, { onConflict: "semana_inicio" }).select("id,semana_inicio,estado").single();
      if (error) throw error;
      return json({ trivia: data });
    }
    if (!uuid.test(body.trivia_id ?? "")) return json({ error: "La trivia no es válida." }, 400);
    const { data: trivia, error: triviaError } = await admin.from("trivias_semanales").select("id,estado,preguntas,tiempo_por_pregunta,premios").eq("id", body.trivia_id).single();
    if (triviaError) throw triviaError;
    const freeSpin = body.accion === "girar_jefe" && auth.rol === "JEFE";
    if (trivia.estado !== "PUBLICADA" && !freeSpin) return json({ error: "Esta trivia todavía no está publicada." }, 409);
    if (body.accion === "girar_jefe") {
      if (auth.rol !== "JEFE") return json({ error: "Solo Jefatura puede girar sin responder la trivia." }, 403);
      const prizes = trivia.premios as string[];
      if (!Array.isArray(prizes) || prizes.length < 2) return json({ error: "Primero configurá al menos dos premios para la ruleta." }, 409);
      return json({ premio: prizes[randomInt(prizes.length)] });
    }
    if (body.accion === "iniciar") {
      const { data: current, error } = await admin.from("trivia_intentos").select("*").eq("trivia_id", trivia.id).eq("usuario_id", auth.usuarioId).maybeSingle();
      if (error) throw error;
      if (current) return json({ intento: current });
      const { data, error: insertError } = await admin.from("trivia_intentos").insert({ trivia_id: trivia.id, usuario_id: auth.usuarioId }).select("*").single();
      if (insertError) {
        const { data: raced } = await admin.from("trivia_intentos").select("*").eq("trivia_id", trivia.id).eq("usuario_id", auth.usuarioId).maybeSingle();
        if (raced) return json({ intento: raced });
        throw insertError;
      }
      return json({ intento: data });
    }
    if (!uuid.test(body.intento_id ?? "")) return json({ error: "El intento no es válido." }, 400);
    const { data: intento, error: attemptError } = await admin.from("trivia_intentos").select("*").eq("id", body.intento_id).eq("usuario_id", auth.usuarioId).single();
    if (attemptError) throw attemptError;
    if (body.accion === "responder") {
      if (intento.finalizado_at || intento.pregunta_actual >= 10) return json({ error: "Este intento ya terminó." }, 409);
      const currentIndex = intento.pregunta_actual;
      if (body.indice !== currentIndex) return json({ error: "La respuesta llegó fuera de turno. Actualizá la trivia." }, 409);
      const elapsed = (Date.now() - new Date(intento.pregunta_inicio_at).getTime()) / 1000;
      const timedOut = elapsed > trivia.tiempo_por_pregunta + 2;
      const answer = timedOut ? -1 : Number(body.respuesta);
      if (!Number.isInteger(answer) || answer < -1 || answer > 3) return json({ error: "La opción elegida no es válida." }, 400);
      const questions = trivia.preguntas as Pregunta[];
      const correct = answer === questions[currentIndex].correcta;
      const answers = [...(intento.respuestas as number[]), answer];
      const next = currentIndex + 1;
      const finished = next === 10;
      const patch = { respuestas: answers as unknown as import("@/types/database").Json, correctas: intento.correctas + (correct ? 1 : 0), pregunta_actual: next, pregunta_inicio_at: new Date().toISOString(), ...(finished ? { finalizado_at: new Date().toISOString() } : {}) };
      const { data: updated, error } = await admin.from("trivia_intentos").update(patch).eq("id", intento.id).eq("pregunta_actual", currentIndex).select("*").maybeSingle();
      if (error) throw error;
      if (!updated) return json({ error: "La respuesta ya fue registrada. Actualizá la trivia." }, 409);
      return json({ intento: updated, correcta: correct, respuestaCorrecta: questions[currentIndex].correcta, vencida: timedOut });
    }
    if (body.accion === "girar") {
      if (!intento.finalizado_at || intento.correctas !== 10) return json({ error: "Respondé las 10 preguntas correctamente para habilitar la ruleta." }, 409);
      if (intento.premio) return json({ premio: intento.premio, repetido: true });
      const prizes = trivia.premios as string[];
      const prize = prizes[randomInt(prizes.length)];
      const { data: updated, error } = await admin.from("trivia_intentos").update({ premio: prize, girado_at: new Date().toISOString() }).eq("id", intento.id).is("girado_at", null).select("premio").maybeSingle();
      if (error) throw error;
      if (!updated) {
        const { data: saved, error: savedError } = await admin.from("trivia_intentos").select("premio").eq("id", intento.id).single();
        if (savedError) throw savedError;
        return json({ premio: saved.premio, repetido: true });
      }
      return json({ premio: updated.premio });
    }
    return json({ error: "La acción solicitada no existe." }, 400);
  } catch (error) { return errorResponse(error); }
}
