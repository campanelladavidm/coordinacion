"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeading } from "@/components/ui/page-heading";
import { useCoordinacionesDemo } from "@/components/providers/demo-data-provider";

type Question = { enunciado: string; opciones: string[]; correcta?: number };
type Trivia = { id: string; semana_inicio: string; tiempo_por_pregunta: number; estado: "BORRADOR" | "PUBLICADA"; preguntas: Question[]; premios: string[] };
type Attempt = { id: string; pregunta_inicio_at: string; pregunta_actual: number; respuestas: number[]; correctas: number; finalizado_at: string | null; premio: string | null; girado_at: string | null };
const emptyQuestion = (): Question => ({ enunciado: "", opciones: ["", "", "", ""], correcta: 0 });
function mostrarTexto(texto: string) {
  if (!/[ÃÂ]/.test(texto) || [...texto].some((character) => character.charCodeAt(0) > 255)) return texto;
  try { return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from([...texto].map((character) => character.charCodeAt(0)))); }
  catch { return texto; }
}

function mondayOf(value: Date) {
  const date = new Date(value.getFullYear(), value.getMonth(), value.getDate());
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function shiftWeek(value: string, days: number) {
  const date = new Date(`${value}T12:00:00`);
  date.setDate(date.getDate() + days);
  return mondayOf(date);
}
function visibleDate(value: string) {
  return new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`));
}

export function TriviaView() {
  const { rolAutenticado, usuarioEnContexto } = useCoordinacionesDemo();
  const esJefe = rolAutenticado === "JEFE";
  const contextoId = usuarioEnContexto?.id;
  const [modo, setModo] = useState<"jugar" | "armar">("jugar");
  const [week, setWeek] = useState("");
  const [trivia, setTrivia] = useState<Trivia | null>(null);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [questions, setQuestions] = useState<Question[]>(Array.from({ length: 10 }, emptyQuestion));
  const [prizes, setPrizes] = useState(["Merienda", "Café", "Salida anticipada", "Premio sorpresa"]);
  const [seconds, setSeconds] = useState(30);
  const [remaining, setRemaining] = useState(30);
  const [answer, setAnswer] = useState<number | null>(null);
  const [feedback, setFeedback] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [wheelRotation, setWheelRotation] = useState(0);
  const [freePrize, setFreePrize] = useState<string | null>(null);
  const [error, setError] = useState("");

  const api = useCallback(async (init?: RequestInit, query = "") => {
    const response = await fetch(`/api/trivia${query}`, { ...init, headers: { "Content-Type": "application/json", ...(contextoId ? { "x-user-context": contextoId } : {}), ...init?.headers } });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "No se pudo completar la operaciÃ³n.");
    return data;
  }, [contextoId]);

  const cargar = useCallback(async (selectedMode: "jugar" | "armar", selectedWeek: string) => {
    setLoading(true); setError(""); setFeedback("");
    try {
      const query = selectedMode === "armar" ? `?modo=admin&semana_inicio=${selectedWeek}` : "";
      const data = await api(undefined, query);
      setTrivia(data.trivia); setAttempt(data.intento);
      if (data.trivia) {
        setWeek(data.trivia.semana_inicio); setQuestions(data.trivia.preguntas); setPrizes(data.trivia.premios); setSeconds(data.trivia.tiempo_por_pregunta);
      } else if (selectedMode === "armar") {
        setQuestions(Array.from({ length: 10 }, emptyQuestion)); setPrizes(["Merienda", "Café", "Salida anticipada", "Premio sorpresa"]); setSeconds(30);
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo cargar Trivia."); }
    finally { setLoading(false); }
  }, [api]);

  useEffect(() => { setWeek(mondayOf(new Date())); }, []);
  useEffect(() => {
    if (modo === "armar" && !week) return;
    void cargar(modo, week);
  }, [cargar, modo, week]);

  useEffect(() => {
    if (!attempt || attempt.finalizado_at || !trivia || !trivia.id || modo !== "jugar") return;
    if (attempt.pregunta_actual >= 10) return;
    const tick = () => {
      const elapsed = (Date.now() - new Date(attempt.pregunta_inicio_at).getTime()) / 1000;
      const left = Math.max(0, Math.ceil(trivia.tiempo_por_pregunta - elapsed));
      setRemaining(left);
      if (left === 0) void submitAnswer(-1, true);
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
    // The attempt timestamp changes after every server-accepted answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt?.id, attempt?.pregunta_actual, attempt?.pregunta_inicio_at, attempt?.finalizado_at, trivia?.id, trivia?.tiempo_por_pregunta, modo]);

  const updateQuestion = (index: number, patch: Partial<Question>) => setQuestions((items) => items.map((item, i) => i === index ? { ...item, ...patch } : item));
  const updateOption = (index: number, option: number, value: string) => setQuestions((items) => items.map((item, i) => i === index ? { ...item, opciones: item.opciones.map((old, j) => j === option ? value : old) } : item));

  async function save(publish: boolean) {
    setSaving(true); setError("");
    try {
      const data = await api({ method: "POST", body: JSON.stringify({ accion: publish ? "publicar" : "guardar", semana_inicio: week, tiempo_por_pregunta: seconds, preguntas: questions, premios: prizes }) });
      setFeedback(publish ? "Trivia publicada para el equipo." : "Borrador guardado.");
      await cargar("armar", week);
      if (publish) setModo("jugar");
      return data;
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar la trivia."); }
    finally { setSaving(false); }
  }

  async function start() {
    if (!trivia) return;
    setSaving(true); setError("");
    try { const data = await api({ method: "POST", body: JSON.stringify({ accion: "iniciar", trivia_id: trivia.id }) }); setAttempt(data.intento); setFeedback(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo iniciar."); }
    finally { setSaving(false); }
  }

  async function submitAnswer(chosen: number, timeout = false) {
    if (!attempt || !trivia || attempt.finalizado_at || saving) return;
    setSaving(true); setAnswer(chosen); setError("");
    try {
      const data = await api({ method: "POST", body: JSON.stringify({ accion: "responder", trivia_id: trivia.id, intento_id: attempt.id, indice: attempt.pregunta_actual, respuesta: chosen }) });
      setAttempt(data.intento);
      setFeedback(timeout || data.vencida ? "Se terminÃ³ el tiempo para esta pregunta." : data.correcta ? "Â¡Correcto!" : `No era esa. La respuesta correcta era: ${trivia.preguntas[attempt.pregunta_actual].opciones[data.respuestaCorrecta]}`);
      setAnswer(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar la respuesta."); }
    finally { setSaving(false); }
  }

  async function spin(libre = false) {
    if ((!attempt && !libre) || spinning || !trivia) return;
    setError(""); setFeedback(""); setFreePrize(null); setSaving(true);
    try {
      const data = await api({ method: "POST", body: JSON.stringify({ accion: libre ? "girar_jefe" : "girar", trivia_id: trivia.id, ...(!libre && attempt ? { intento_id: attempt.id } : {}) }) });
      const prizeIndex = Math.max(0, wheelOptions.findIndex((prize) => prize === data.premio));
      const target = ((360 - prizeIndex * sectorSize) % 360 + 360) % 360;
      const current = ((wheelRotation % 360) + 360) % 360;
      const additionalTurn = (target - current + 360) % 360;
      setWheelRotation(wheelRotation + 1800 + additionalTurn);
      setSpinning(true);
      window.setTimeout(() => { if (libre) setFreePrize(data.premio); else setAttempt((prev) => prev ? { ...prev, premio: data.premio, girado_at: new Date().toISOString() } : prev); setFeedback(`Â¡Felicitaciones! Ganaste: ${data.premio}`); setSpinning(false); }, 3200);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo girar la ruleta."); }
    finally { setSaving(false); }
  }

  const question = trivia?.preguntas[attempt?.pregunta_actual ?? 0];
  const allCorrect = Boolean(attempt?.finalizado_at && attempt.correctas === 10);
  const wheelOptions = useMemo(() => trivia?.premios ?? prizes, [trivia?.premios, prizes]);
  const sectorSize = 360 / Math.max(2, wheelOptions.length);
  const wheelBackground = `conic-gradient(from calc(-${sectorSize / 2}deg + var(--wheel-rotation, 0deg)), ${wheelOptions.map((_, index) => `${index % 2 ? "#15476b" : "#2089c7"} ${index * sectorSize}deg ${(index + 1) * sectorSize}deg`).join(", ")})`;
  const renderWheel = (libre: boolean) => <div className="trivia-wheel-wrap">
    {libre ? <p className="trivia-wheel-note">Modo de prueba para Jefatura · podés girarla las veces que quieras</p> : null}
    <div className={`trivia-wheel ${spinning ? "spinning" : ""}`} style={{ "--wheel-sectors": wheelOptions.length, "--wheel-rotation": `${wheelRotation}deg`, background: wheelBackground } as React.CSSProperties}>
      <span className="trivia-wheel-pointer" aria-hidden="true" />
      <span className="trivia-wheel-center" aria-hidden="true">★</span>
    </div>
    <div className="trivia-wheel-prizes" aria-label="Premios disponibles">{wheelOptions.map((item, index) => <div className="trivia-wheel-prize" key={`${index}-${item}`}><span className={`trivia-wheel-swatch tone-${index % 2}`} aria-hidden="true" /><span>{mostrarTexto(item)}</span></div>)}</div>
    {libre && freePrize ? <div className="trivia-free-prize">Salió<strong>{mostrarTexto(freePrize)}</strong></div> : null}
    <button className="button button-primary" disabled={spinning || saving} onClick={() => void spin(libre)}>{spinning || saving ? "Girandoâ€¦" : libre && freePrize ? "Girar de nuevo" : "Girar ruleta"}</button>
  </div>;

  return <main className="trivia-page">
    <PageHeading eyebrow="ESPACIO DE EQUIPO" title="Trivia" description="Una trivia semanal para jugar y compartir un rato." />
    {esJefe ? <div className="trivia-mode-switch"><button className={modo === "jugar" ? "active" : ""} onClick={() => setModo("jugar")}>Jugar</button><button className={modo === "armar" ? "active" : ""} onClick={() => setModo("armar")}>Armar trivia</button></div> : null}
    {error ? <div className="trivia-alert error" role="alert">{error}</div> : null}
    {feedback ? <div className="trivia-alert success" role="status">{feedback}</div> : null}
    {loading ? <section className="panel trivia-loading"><span className="loading-spinner" aria-label="Cargando" /><p>Cargando Trivia</p></section> : modo === "armar" && esJefe ? <section className="panel trivia-builder">
      <div className="trivia-section-heading"><div><h2>Preparar la semana</h2><p>DefinÃ­ las preguntas, el tiempo y los premios disponibles.</p></div><span className={`trivia-status ${trivia?.estado === "PUBLICADA" ? "published" : "draft"}`}>{trivia?.estado === "PUBLICADA" ? "Publicada" : "Borrador"}</span></div>
      <div className="trivia-toolbar"><button className="button" onClick={() => setWeek((value) => shiftWeek(value, -7))}>â† Semana anterior</button><label>Semana del <input type="date" value={week} onChange={(e) => setWeek(mondayOf(new Date(`${e.target.value}T12:00:00`)))} /></label><button className="button" onClick={() => setWeek((value) => shiftWeek(value, 7))}>Semana siguiente â†’</button><label>Segundos por pregunta <input type="number" min={5} max={180} value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} /></label></div>
      <div className="trivia-questions">{questions.map((item, index) => <article className="trivia-question-editor" key={index}><header><span>Pregunta {String(index + 1).padStart(2, "0")}</span><small>ElegÃ­ la respuesta correcta</small></header><input className="trivia-question-title" value={item.enunciado} maxLength={300} onChange={(e) => updateQuestion(index, { enunciado: e.target.value })} placeholder="EscribÃ­ la pregunta..." />
        <div className="trivia-options-editor">{item.opciones.map((option, optionIndex) => <label key={optionIndex} className={item.correcta === optionIndex ? "correct" : ""}><input type="radio" name={`correcta-${index}`} checked={item.correcta === optionIndex} onChange={() => updateQuestion(index, { correcta: optionIndex })} aria-label={`Marcar opciÃ³n ${optionIndex + 1} como correcta`} /><input value={option} maxLength={120} onChange={(e) => updateOption(index, optionIndex, e.target.value)} placeholder={`OpciÃ³n ${optionIndex + 1}`} /></label>)}</div>
      </article>)}</div>
      <section className="trivia-prizes-editor"><div><h3>Premios de la ruleta</h3><p>Se sortea uno al azar cuando se responden todas correctamente.</p></div>{prizes.map((prize, index) => <div className="trivia-prize-row" key={index}><span>{index + 1}</span><input value={prize} maxLength={80} onChange={(e) => setPrizes((items) => items.map((item, i) => i === index ? e.target.value : item))} /><button className="button button-quiet" disabled={prizes.length <= 2} onClick={() => setPrizes((items) => items.filter((_, i) => i !== index))} aria-label="Quitar premio">Ã—</button></div>)}<button className="button" disabled={prizes.length >= 8} onClick={() => setPrizes((items) => [...items, ""])}>+ Agregar premio</button></section>
      <footer className="trivia-builder-footer"><span>Los participantes tienen un intento por semana.</span><div><button className="button" disabled={saving} onClick={() => void save(false)}>Guardar borrador</button><button className="button button-primary" disabled={saving} onClick={() => void save(true)}>{saving ? "Guardandoâ€¦" : "Publicar trivia"}</button></div></footer>
    </section> : <section className="panel trivia-player">
      {!trivia ? <div className="trivia-empty"><span className="trivia-empty-icon">âœ³</span><h2>Esta semana todavÃ­a no hay trivia</h2><p>Cuando Jefatura la publique, va a aparecer acÃ¡.</p>{esJefe ? <button className="button button-primary" onClick={() => setModo("armar")}>Preparar trivia</button> : null}</div> : <>
        <div className="trivia-section-heading"><div><span className="trivia-kicker">SEMANA DEL {visibleDate(trivia.semana_inicio).toLocaleUpperCase()}</span><h2>{esJefe ? "Ruleta de premios" : "Â¿Te animÃ¡s a jugar?"}</h2><p>{esJefe ? "ProbÃ¡ la ruleta libremente, sin afectar los intentos del equipo." : `10 preguntas Â· ${trivia.tiempo_por_pregunta} segundos por pregunta Â· 1 intento semanal`}</p></div><span className={`trivia-status ${trivia.estado === "PUBLICADA" ? "published" : "draft"}`}>{trivia.estado === "PUBLICADA" ? "Trivia publicada" : "Borrador de Jefatura"}</span></div>
        {esJefe ? renderWheel(true) : !attempt ? <div className="trivia-start"><p>RespondÃ© correctamente las 10 y vas a poder girar la ruleta de premios.</p><button className="button button-primary" disabled={saving} onClick={() => void start()}>Empezar trivia</button></div> : !attempt.finalizado_at && question ? <div className="trivia-live"><div className="trivia-live-meta"><span>Pregunta {attempt.pregunta_actual + 1} de 10</span><span className={remaining <= 5 ? "urgent" : ""}>{remaining}s</span></div><div className="trivia-progress"><span style={{ width: `${attempt.pregunta_actual * 10}%` }} /></div><h3>{question.enunciado}</h3><div className="trivia-answer-options">{question.opciones.map((option, index) => <button key={index} disabled={saving} className={answer === index ? "selected" : ""} onClick={() => void submitAnswer(index)}><span>{String.fromCharCode(65 + index)}</span>{option}</button>)}</div></div> : <div className="trivia-finished"><div className="trivia-score">{attempt.correctas}<span>/10</span></div><h2>{allCorrect ? "Â¡Completaste la trivia!" : "Trivia finalizada"}</h2><p>{allCorrect ? "Todas correctas. Ya podÃ©s probar suerte con la ruleta." : "Esta vez no se habilitÃ³ la ruleta. Â¡PodÃ©s volver a jugar la prÃ³xima semana!"}</p>{allCorrect ? attempt.premio ? <div className="trivia-won-prize">Premio obtenido<strong>{attempt.premio}</strong></div> : renderWheel(false) : null}</div>}
      </>}
    </section>}
  </main>;
}
