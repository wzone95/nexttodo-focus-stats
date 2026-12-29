// What the plugin keeps and counts: the settings, this device's timer, the records that sync and the readings from
// them, with the retry for writes the host turns down for coming too fast.
import type { FolderId, Json, TaskId } from "@nexttodo/plugin";
import { say } from "./text";

/** The modes that count down: a focus, and its two breaks; `watch` counts up instead. */
export type FocusMode = "focus" | "short" | "long";
export type Mode = FocusMode | "watch";
const FOCUS_MODES: FocusMode[] = ["focus", "short", "long"];

export type Lengths = Record<FocusMode, number> & { every: number };
export type TimelineLayout = "rail" | "cards";
export type Settings = Lengths & { window: boolean; timeline: TimelineLayout; folder: FolderId | null };
export const LIMITS: Record<keyof Lengths, { min: number; max: number; default: number }> = {
  focus: { min: 1, max: 180, default: 25 },
  short: { min: 1, max: 60, default: 5 },
  long: { min: 1, max: 60, default: 15 },
  every: { min: 2, max: 10, default: 4 },
};

export type Countdown = { id: string; mode: FocusMode; task: TaskId | null; left: number | null; endsAt: number | null; ms: number | null };
export type Stopwatch = { id: string; mode: "watch"; task: TaskId | null; from: number | null; spent: number };
export type Timer = Countdown | Stopwatch;
export type Done = { task: TaskId | null; at: number; ms: number | null };
export type Session = { task: TaskId | null; at: number; ms: number };
export type Round = { id: string; task: TaskId | null; at: number; ms: number; watch: boolean; part: boolean };

export function fresh(mode: Mode, task: TaskId | null): Timer {
  const id = crypto.randomUUID().slice(0, 8);
  return mode === "watch" ? { id, mode, task, from: null, spent: 0 } : { id, mode, task, left: null, endsAt: null, ms: null };
}

const isRecord = (v: Json | undefined): v is { [key: string]: Json } => typeof v === "object" && v !== null && !Array.isArray(v);
const taskOf = (v: Json | undefined): TaskId | null => (typeof v === "string" ? (v as TaskId) : null);
const msOf = (v: Json | undefined) => (typeof v === "number" ? v : null);
export const doneOf = (v: Json | undefined): Done | undefined => (isRecord(v) && typeof v.at === "number" ? { task: taskOf(v.task), at: v.at, ms: msOf(v.ms) } : undefined);
export const sessionOf = (v: Json | undefined): Session | undefined => (isRecord(v) && typeof v.at === "number" && typeof v.ms === "number" ? { task: taskOf(v.task), at: v.at, ms: v.ms } : undefined);
export const noteOf = (v: Json | undefined) => (typeof v === "string" ? v : undefined);

export function settingsOf(value: Json | undefined): Settings {
  const given = isRecord(value) ? value : {};
  const one = (key: keyof Lengths) => {
    const { min, max, default: none } = LIMITS[key], v = given[key];
    return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : none;
  };
  const timeline = given.timeline === "cards" ? "cards" : "rail";
  return { focus: one("focus"), short: one("short"), long: one("long"), every: one("every"), window: given.window === true, timeline, folder: typeof given.folder === "string" ? (given.folder as FolderId) : null };
}

export function timerOf(value: Json | undefined): Timer {
  if (isRecord(value) && typeof value.id === "string" && (value.left === null || typeof value.left === "number") && (value.endsAt === null || typeof value.endsAt === "number")) {
    const mode = FOCUS_MODES.find((m) => m === value.mode);
    if (mode) return { id: value.id, mode, task: taskOf(value.task), left: value.left, endsAt: value.endsAt, ms: msOf(value.ms) };
  }
  if (isRecord(value) && value.mode === "watch" && typeof value.id === "string" && (value.from === null || typeof value.from === "number") && typeof value.spent === "number") {
    return { id: value.id, mode: "watch", task: taskOf(value.task), from: value.from, spent: value.spent };
  }
  return fresh("watch", null);
}

export const state = {
  settings: settingsOf(undefined),
  timer: fresh("watch", null),
  /** The focuses done, the stopwatch sessions and the focuses given up partway, by their key; each written once. */
  done: new Map<string, Done>(),
  sessions: new Map<string, Session>(),
  parts: new Map<string, Session>(),
  /** The notes on today's rounds and the one going, by their key (`note:` and the round's id). */
  notes: new Map<string, string>(),
};

/** The day of `time` on this device, `YYYY-MM-DD`. */
export function dayOf(time: number) {
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export const length = (mode: FocusMode) => state.settings[mode] * 60_000;
export const running = () => (state.timer.mode === "watch" ? state.timer.from !== null : state.timer.endsAt !== null);
/** Started and not over: running or paused. */
export const going = () => running() || (state.timer.mode === "watch" ? state.timer.spent > 0 : state.timer.left !== null);
export const elapsed = () => (state.timer.mode === "watch" ? state.timer.spent + (state.timer.from !== null ? Math.max(0, Date.now() - state.timer.from) : 0) : 0);
export const left = ({ endsAt, left, mode }: Countdown) => (endsAt !== null ? Math.max(0, endsAt - Date.now()) : (left ?? length(mode)));

const mmss = (total: number) => `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
const hhmmss = (total: number) => {
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}` : mmss(total);
};

/** The clock, the small line under it and the bar's fill, all read from one moment. */
export type Reading = { clock: string; phase: string; progress: number | null };

export function reading(now = Date.now()): Reading {
  const t = say(), timer = state.timer;
  if (timer.mode === "watch") {
    const ms = timer.spent + (timer.from !== null ? Math.max(0, now - timer.from) : 0), seconds = Math.floor(ms / 1000);
    return { clock: hhmmss(seconds), phase: ms > 0 ? `${t.watch} · ${t.passed(t.span(seconds * 1000))}` : t.watch, progress: null };
  }
  const total = timer.ms ?? length(timer.mode);
  const remaining = timer.endsAt !== null ? Math.max(0, timer.endsAt - now) : (timer.left ?? length(timer.mode));
  const seconds = Math.ceil(remaining / 1000), minutes = Math.round(total / 60_000), passed = Math.max(0, Math.round(total / 1000) - seconds);
  const phase = !going() ? `${t[timer.mode]} · ${minutes} ${t.minutes}` : `${t[timer.mode]} ${minutes} ${t.minutes} · ${t.passed(t.span(passed * 1000))}`;
  return { clock: mmss(seconds), phase, progress: total ? Math.min(1, Math.max(0, (total - remaining) / total)) : 0 };
}

export const clock = (now = Date.now()) => reading(now).clock;

/** `HH:MM` of `time`, on this device. */
export function timeOf(time: number) {
  const d = new Date(time);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** How many focuses were done on the day `time` is in. */
export const doneOn = (time: number) => {
  const on = dayOf(time);
  return [...state.done.values()].filter((d) => dayOf(d.at) === on).length;
};
/** The break after the focus that is its day's `n`th. */
export const restAfter = (n: number): FocusMode => (n % state.settings.every === 0 ? "long" : "short");

/** The rounds that ended on `day`, the latest first. */
export function roundsOn(day: string): Round[] {
  const done = [...state.done].map(([key, d]): Round => ({ id: key.slice("done:".length), task: d.task, at: d.at, ms: d.ms ?? length("focus"), watch: false, part: false }));
  const watched = [...state.sessions].map(([key, s]): Round => ({ id: key.slice("watch:".length), ...s, watch: true, part: false }));
  const parts = [...state.parts].map(([key, p]): Round => ({ id: key.slice("part:".length), ...p, watch: false, part: true }));
  return [...done, ...watched, ...parts].filter((r) => dayOf(r.at) === day).sort((a, b) => b.at - a.at);
}

export const roundsToday = () => roundsOn(dayOf(Date.now()));
export const noteOn = (round: string) => state.notes.get(`note:${round}`) ?? "";

/** The round the note box is for: the focus or the stopwatch going, or in a break, the one that ended last today. */
export function noteRound(): string | null {
  const { timer } = state;
  if (timer.mode === "focus" || timer.mode === "watch") return going() ? timer.id : null;
  return roundsToday()[0]?.id ?? null;
}

/** Keeps `text` as the note on `round`, under a key of its own so the round's record stays written once. */
export async function keepNote(round: string, text: string) {
  const key = `note:${round}`, note = text.trim();
  if (note === noteOn(round)) return;
  if (note) state.notes.set(key, note);
  else state.notes.delete(key);
  await putStored(key, note || null);
}

/** Another day's notes on its rounds, read once when that day is first shown. */
const pastNotes = new Map<string, Map<string, string>>();

export async function notesOn(day: string): Promise<Map<string, string>> {
  if (day === dayOf(Date.now())) return state.notes;
  const read = pastNotes.get(day);
  if (read) return read;
  const wanted = new Set(roundsOn(day).map((r) => `note:${r.id}`));
  const entries = await Promise.all((await nt.storage.keys()).filter((k) => wanted.has(k)).map(async (k) => [k, noteOf(await nt.storage.get(k))] as const));
  const notes = new Map(entries.filter((e): e is [string, string] => e[1] !== undefined));
  pastNotes.set(day, notes);
  return notes;
}

/** The key a repeating task completion's moment is kept under: `repeat:<task id>|<done>|<due>|<again>`. */
export const repeatKey = (c: { task_id: TaskId; done: string; due: string; again: number }) => `repeat:${c.task_id}|${c.done}|${c.due}|${c.again}`;

/** The moments repeating tasks were done, read again when the day's completions changed, a `repeat:` key was written
 * here, or a few seconds passed (the background on another frame may have kept one meanwhile). */
const repeatCache = new Map<string, { sig: string; at: number; times: Map<string, number> }>();
export const clearRepeatCache = () => repeatCache.clear();

export async function repeatTimesOn(day: string, sig: string): Promise<Map<string, number>> {
  const hit = repeatCache.get(day);
  if (hit && hit.sig === sig && Date.now() - hit.at < 3000) return hit.times;
  const times = new Map<string, number>();
  await Promise.all(
    (await nt.storage.keys())
      .filter((k) => (k.startsWith("repeat:") || k.startsWith("doneAt:")) && k.split("|")[1] === day)
      .map(async (k) => {
        const at = await nt.storage.get(k);
        if (typeof at === "number" && dayOf(at) === day) times.set(k.slice(k.indexOf(":") + 1), at);
      }),
  );
  repeatCache.set(day, { sig, at: Date.now(), times });
  return times;
}

/** Whether NextTodo turned a write down for coming too fast: 60 writes a minute for a plugin, all frames together. */
export const tooFast = (e: unknown) => {
  const { name, code } = (e ?? {}) as { name?: string; code?: string };
  return name === "NtError" && code === "too_fast";
};

/** Notes anything but a write coming too fast in the console, rather than ending the page. */
export const later = (e: unknown) => void (tooFast(e) || console.warn(e));

/** Runs `fn` again later under `key` unless one is already waiting: used where the host says too fast. */
const timers = new Map<string, ReturnType<typeof setTimeout>>();
export function retry(key: string, ms: number, fn: () => Promise<void>) {
  if (!timers.has(key)) timers.set(key, setTimeout(() => { timers.delete(key); void fn().catch(later); }, ms));
}
export function cancelRetry(key: string) {
  const timer = timers.get(key);
  if (timer === undefined) return;
  clearTimeout(timer);
  timers.delete(key);
}

/** Writes that met that limit, the latest value for each key: asked for again when the minute lets them. */
const waitingWrites = new Map<string, Json | null>();

async function writeStored(key: string, value: Json | null) {
  if (value === null) await nt.storage.remove(key);
  else await nt.storage.set(key, value);
  if (key.startsWith("repeat:")) repeatCache.delete(key.split("|")[1]);
}

export async function putStored(key: string, value: Json | null): Promise<void> {
  try {
    await writeStored(key, value);
    waitingWrites.delete(key);
  } catch (e) {
    if (!tooFast(e)) return void later(e);
    waitingWrites.set(key, value);
    retry("writes", 2000, flushWrites);
  }
}

async function flushWrites() {
  for (const [key, value] of [...waitingWrites]) {
    if (waitingWrites.get(key) !== value) continue;
    try {
      await writeStored(key, value);
      if (waitingWrites.get(key) === value) waitingWrites.delete(key);
    } catch (e) {
      if (tooFast(e)) break;
      waitingWrites.delete(key);
      later(e);
    }
  }
  if (waitingWrites.size) retry("writes", 3000, flushWrites);
}

/** Where this device's timer is kept: here alone, not carried to the other devices by sync. */
export const TIMER = "timer";

/** The timer on this device: from its own store, taking over once the timer older versions kept in the synced data. */
export async function readTimer(): Promise<Timer> {
  try {
    const local = await nt.device.storage.get(TIMER);
    if (local !== undefined) return timerOf(local);
    const legacy = await nt.storage.get(TIMER);
    if (legacy !== undefined) {
      const timer = timerOf(legacy);
      await nt.device.storage.set(TIMER, timer);
      await putStored(TIMER, null);
      return timer;
    }
  } catch (e) {
    later(e);
  }
  return timerOf(undefined);
}

/** Keeps the timer on this device alone. */
export async function keepTimer(value: Timer): Promise<void> {
  try {
    await nt.device.storage.set(TIMER, value);
  } catch (e) {
    later(e);
  }
}
