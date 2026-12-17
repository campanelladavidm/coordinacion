const required = [
  "METABASE_URL",
  "GOOGLE_APPS_SCRIPT_URL",
  "GOOGLE_APPS_SCRIPT_TOKEN",
  "PENDIENTES_IMPORT_TOKEN",
];

for (const name of required) {
  if (!process.env[name]) throw new Error(`Falta configurar ${name}.`);
}

const partesFecha = new Intl.DateTimeFormat("en", {
  timeZone: "America/Argentina/Buenos_Aires",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).formatToParts(new Date());
const fechaPartes = Object.fromEntries(partesFecha.map(({ type, value }) => [type, value]));
const fecha = `${fechaPartes.year}-${fechaPartes.month}-${fechaPartes.day}`;

async function postJson(url, payload, label) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(120_000),
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`${label} respondió con un formato inválido (HTTP ${response.status}).`);
  }
  return { response, result };
}

console.log(`Consultando Metabase para ${fecha}...`);
const metaResponse = await fetch(process.env.METABASE_URL, {
  signal: AbortSignal.timeout(120_000),
});
if (!metaResponse.ok) throw new Error(`Metabase respondió HTTP ${metaResponse.status}.`);
const meta = await metaResponse.json();
const filas = meta?.data?.rows;
if (!Array.isArray(filas) || filas.length === 0) {
  throw new Error("Metabase no devolvió filas para importar.");
}
console.log(`Metabase devolvió ${filas.length} filas.`);

const appUrl = process.env.PENDIENTES_IMPORT_URL
  ?? "http://127.0.0.1:3000/api/pendientes/importar-meta";
const app = await postJson(appUrl, {
  token: process.env.PENDIENTES_IMPORT_TOKEN,
  fecha,
  filas,
}, "La app");
if (!app.response.ok || app.result?.ok !== true) {
  throw new Error(`La app rechazó la importación (HTTP ${app.response.status}): ${app.result?.error ?? "error desconocido"}`);
}
console.log(`Pendientes guardados en la app: ${app.result.registros} categorías.`);

const sheet = await postJson(process.env.GOOGLE_APPS_SCRIPT_URL, {
  token: process.env.GOOGLE_APPS_SCRIPT_TOKEN,
  fecha,
  filas,
}, "Google Sheets");
if (sheet.result?.ok === true) {
  console.log(`Google Sheets actualizado: ${sheet.result.registros} filas.`);
} else if (sheet.result?.error === "El reporte de hoy ya fue cargado") {
  console.log("Google Sheets ya tenía este día; se evitó duplicarlo. La app quedó actualizada.");
} else {
  throw new Error(`Google Sheets rechazó la carga (HTTP ${sheet.response.status}): ${sheet.result?.error ?? "error desconocido"}`);
}

console.log(`Importación finalizada para ${fecha}.`);
