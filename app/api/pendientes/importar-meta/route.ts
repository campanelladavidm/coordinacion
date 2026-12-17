import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PENDIENTE_CATEGORIAS, type PendienteCategoria } from "@/lib/pendientes-catalogo";

export const runtime = "nodejs";

const CATEGORY_IDS = new Set<string>(PENDIENTE_CATEGORIAS.map(({ id }) => id));

const CATEGORY_ALIASES: Record<string, PendienteCategoria> = {
  "instalaciones wireless": "instalaciones_wireless",
  "instalaciones fibra": "instalaciones_fibra",
  "cambio de tecnologia": "cambio_tecnologia",
  "anti-baja retencion": "anti_baja_retencion",
  "instalaciones + iptv": "instalaciones_iptv",
  "instalaciones iptv in situ": "iptv_insitu",
  "garantia de instalacion critica": "garantias_criticas",
  "instalaciones fibra home max": "home_max",
  "instalaciones fibra gamer": "gamer",
  traslados: "traslado_externo",
  "garantia de instalacion no critica": "garantias_no_criticas",
};

function normalizeCategory(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLowerCase();
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

export async function POST(request: NextRequest) {
  const expectedToken = process.env.PENDIENTES_IMPORT_TOKEN;
  if (!expectedToken) {
    return NextResponse.json({ error: "La importación automática no está configurada." }, { status: 503 });
  }

  try {
    const body = await request.json() as { token?: unknown; fecha?: unknown; filas?: unknown };
    if (typeof body.token !== "string" || body.token.length !== expectedToken.length || body.token !== expectedToken) {
      return NextResponse.json({ error: "No autorizado." }, { status: 401 });
    }
    if (!validDate(body.fecha) || !Array.isArray(body.filas)) {
      return NextResponse.json({ error: "Se requiere una fecha válida y una lista de filas." }, { status: 400 });
    }

    const cantidades = new Map<PendienteCategoria, number>();
    for (const fila of body.filas) {
      if (!Array.isArray(fila) || fila.length < 2 || typeof fila[0] !== "string") {
        return NextResponse.json({ error: "El formato de las filas no es válido." }, { status: 400 });
      }
      const categoria = CATEGORY_ALIASES[normalizeCategory(fila[0])];
      const cantidad = typeof fila[1] === "number" ? fila[1] : Number(fila[1]);
      if (!categoria || !CATEGORY_IDS.has(categoria)) {
        return NextResponse.json({ error: `Categoría de Meta no reconocida: ${fila[0]}.` }, { status: 400 });
      }
      if (!Number.isSafeInteger(cantidad) || cantidad < 0) {
        return NextResponse.json({ error: `Cantidad no válida para ${fila[0]}.` }, { status: 400 });
      }
      const acumulada = (cantidades.get(categoria) ?? 0) + cantidad;
      if (!Number.isSafeInteger(acumulada)) {
        return NextResponse.json({ error: `La cantidad total no es válida para ${fila[0]}.` }, { status: 400 });
      }
      cantidades.set(categoria, acumulada);
    }
    if (cantidades.size !== PENDIENTE_CATEGORIAS.length) {
      const faltantes = PENDIENTE_CATEGORIAS.filter(({ id }) => !cantidades.has(id)).map(({ label }) => label);
      return NextResponse.json({ error: `Faltan categorías en el reporte: ${faltantes.join(", ")}.` }, { status: 400 });
    }

    const registros = PENDIENTE_CATEGORIAS.map(({ id }) => ({
      fecha: body.fecha as string,
      categoria: id,
      cantidad: cantidades.get(id)!,
      creado_por: null,
      origen: "meta" as const,
      updated_at: new Date().toISOString(),
    }));
    const admin = createAdminClient();
    const { error } = await admin.from("pendientes_diarios").upsert(registros, { onConflict: "fecha,categoria" });
    if (error) throw error;
    return NextResponse.json({ ok: true, fecha: body.fecha, registros: registros.length });
  } catch (error) {
    console.error("Error al importar pendientes de Meta:", error);
    return NextResponse.json({ error: "No se pudieron guardar los pendientes importados." }, { status: 500 });
  }
}
