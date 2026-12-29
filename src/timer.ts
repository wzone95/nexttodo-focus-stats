// What the timer does: start, pause, end, give up and switch; keep the timer on this device, the notification at its
// end and the card up to date; and run the clock in every frame.
import type { Badge, Json, TaskId } from "@nexttodo/plugin";
import { say } from "./text";
import { cancelRetry, clearRepeatCache, dayOf, doneOf, doneOn, elapsed, fresh, going, keepTimer, later, left, length, noteOf, putStored, readTimer, restAfter, retry, roundsToday, running, sessionOf, settingsOf, state, TIMER, timerOf, tooFast, type Countdown, type Done, type Mode, type Timer } from "./store";

let draw: () => unknown = () => {};

/** Says `text` where the timer is on show: in the background, no one is looking at it. */
const toast = async (text: string) => {
  if (nt.context.place !== "background") await nt.ui.toast(text);
};

/** This device's notification at the end of the timer as it is now: one while it runs, none otherwise. */
async function remind(): Promise<void> {
  if (!nt.context.can.notify) return;
  try {
    const { timer, settings } = state;
    const endsAt = timer.mode === "watch" ? null : timer.endsAt, t = say();
    const [title, body] = timer.mode === "focus" ? [t.focusEnd, t.restBody(settings[restAfter(doneOn(endsAt ?? Date.now()) + 1)])] : [t.restEnd, t.restEndBody];
    const waiting = (await nt.notify.list()).find((n) => n.id === "end");
    if (endsAt === null || endsAt <= Date.now()) {
      if (waiting && waiting.at !== endsAt) await nt.notify.cancel("end");
    } else {
      // Where the user turned it on and the device can, the window comes to the front too.
      const front = settings.window && nt.context.can.notifyWindow;
      const same = waiting && waiting.at === endsAt && waiting.title === title && waiting.body === body && (waiting.window ?? false) === front;
      if (!same) await nt.notify.schedule({ id: "end", at: endsAt, title, body, ...(front && { window: true }) });
    }
    cancelRetry("remind");
  } catch (e) {
    if (tooFast(e)) retry("remind", 2000, remind);
    else later(e);
  }
}

/** The timer as last kept on this device: written one at a time, the last state winning when changes come together. */
let savedTimer = "", timerWriting = 0, timerQueue = Promise.resolve();
/** Bumped on every change made here, so a read started before it doesn't put the older timer back. */
let timerRev = 0;

function persistTimer(): Promise<void> {
  const value = state.timer, json = JSON.stringify(value);
  if (json === savedTimer) return timerQueue;
  savedTimer = json;
  timerWriting++;
  timerQueue = timerQueue.then(() => keepTimer(value)).finally(() => { timerWriting--; });
  return timerQueue;
}

let cardDue: ReturnType<typeof setTimeout> | undefined;

/** Puts up the card a moment after the last change: a run of quick switching asks once, as it ends up. */
function cardSoon() {
  if (cardDue !== undefined) clearTimeout(cardDue);
  cardDue = setTimeout(() => { cardDue = undefined; void putCard().catch(later); }, 400);
}

async function save(next: Timer) {
  state.timer = next;
  timerRev++;
  await persistTimer();
  await remind();
  await draw();
  cardSoon();
}

/** Goes on with the timer paused; one not started yet starts under a new id, its session's own. */
export function start() {
  const timer = going() ? state.timer : fresh(state.timer.mode, state.timer.task);
  if (timer.mode === "watch") return save({ ...timer, from: Date.now() });
  const ms = left(timer);
  // From its beginning, a countdown keeps its whole length, which a later change of the settings doesn't change.
  return save({ ...timer, endsAt: Date.now() + ms, ms: timer.left === null ? ms : timer.ms });
}
export function pause() {
  const timer = state.timer;
  return save(timer.mode === "watch" ? { ...timer, spent: elapsed(), from: null } : { ...timer, left: left(timer), endsAt: null });
}

/** Puts `next` in place of the timer, keeping what the timer going has run first, from a minute on: the stopwatch's
 * session, or a focus given up partway (`part:<id>`), which counts as focus time, not as a pomodoro. */
async function replace(next: Timer, saveTime = true) {
  const timer = state.timer, watch = timer.mode === "watch";
  // A focus that has run out is ended by `finish`, not here.
  const rest = timer.mode === "watch" ? 0 : left(timer);
  const ms = watch ? elapsed() : rest > 0 && timer.mode === "focus" && going() ? (timer.ms ?? length("focus")) - rest : 0;
  const key = `${watch ? "watch" : "part"}:${timer.id}`, kept = watch ? state.sessions : state.parts;
  const keep = saveTime && ms >= 60_000 && !kept.has(key);
  if (keep) {
    const record = { task: timer.task, at: Date.now(), ms };
    kept.set(key, record);
    await putStored(key, record);
  }
  await save(next);
  if (keep) await toast(watch ? say().sessionEnd(say().span(ms)) : say().partSaved(say().span(ms)));
}

/** Whether the timer going may be given up: the user agrees, and it is still the one asked about. */
async function agreed() {
  if (!going()) return true;
  const { id, mode } = state.timer, t = say();
  return (await nt.ui.confirm(mode === "watch" ? t.stopWatch : mode === "focus" ? t.stop : t.stopBreak)) && state.timer.id === id;
}

/** Ends the stopwatch, keeping the session it was; a focus from the start; a break given up, for the next focus. */
export const reset = () => replace(fresh(state.timer.mode === "watch" ? "watch" : "focus", state.timer.task));

/** Ends the round going and records it; under a minute nothing is kept, asked first. Returns whether it ended. */
export async function finishRound(): Promise<boolean> {
  const timer = state.timer;
  if (!going()) return false;
  // A countdown that just ran out is ended by `finish`, not here.
  if (timer.mode !== "watch" && left(timer) <= 0) return false;
  const t = say();
  if (timer.mode === "watch") {
    if (elapsed() < 60_000 && !(await nt.ui.confirm(t.watchShort))) return false;
    await replace(fresh("watch", timer.task));
    return true;
  }
  if (timer.mode === "focus") {
    const ms = Math.max(0, (timer.ms ?? length("focus")) - left(timer));
    if (ms < 60_000 && !(await nt.ui.confirm(t.focusShort))) return false;
    await replace(fresh("focus", timer.task));
    return true;
  }
  await replace(fresh("focus", timer.task));
  return true;
}

/** Gives up the round going without keeping any of it, once the user agrees. */
export async function abandonRound(): Promise<boolean> {
  const timer = state.timer;
  if (!going()) return false;
  if (timer.mode !== "watch" && left(timer) <= 0) return false;
  if (!(await nt.ui.confirm(say().abandonAsk))) return false;
  if (state.timer.id !== timer.id) return false;
  await replace(fresh(timer.mode === "watch" ? "watch" : "focus", timer.task), false);
  return true;
}

/** Another mode, from the start, once the user agrees to give up the timer going. */
export async function switchTo(mode: Mode) {
  if (!(await agreed())) return void draw();
  await replace(fresh(mode, state.timer.task));
}

export const focusOn = (task: TaskId | null) => save({ ...state.timer, task });

/** A focus on `task` running, as its menu item asks: resuming one paused on it; otherwise, with nothing going, a new
 * one. A timer going keeps its task: another task asks first to end or give it up. */
export async function startOn(task: TaskId) {
  const same = state.timer.mode === "focus" && state.timer.task === task;
  if (same && running()) return;
  if (!same) {
    if (going()) return void (await toast(say().taskLocked));
    await replace(fresh("focus", task));
  }
  await start();
}

let finishing = false;
/** Whether the data changed while a time was ending here, to be read again after. */
let changed = false;

/** Whether `now`, the timer as kept, is still the one that ran out here: not paused, put off or ended since. */
const ranOut = (now: Timer): now is Countdown & { endsAt: number } => now.mode !== "watch" && now.id === state.timer.id && now.endsAt !== null && now.endsAt <= Date.now();
const isRecord = (v: Json | undefined): v is { [key: string]: Json } => typeof v === "object" && v !== null && !Array.isArray(v);

/** The timer as kept, gone on from what this frame had. */
async function takeUp(now: Timer) {
  state.timer = now;
  timerRev++;
  await remind();
  await draw();
}

/** Ends the time that ran out, unless another device has gone on since; a focus is kept as done under its timer's id. */
async function finish() {
  if (finishing) return;
  finishing = true;
  try {
    const ended = await readTimer();
    if (!ranOut(ended)) return await takeUp(ended);
    let next = fresh("focus", ended.task);
    if (ended.mode === "focus") {
      const key = `done:${ended.id}`, record: Done = { task: ended.task, at: ended.endsAt, ms: ended.ms ?? length("focus") };
      state.done.set(key, record);
      await putStored(key, record);
      const rest = restAfter(doneOn(record.at));
      // Seen ending only after its break would be over too, no page having been open: on to the next focus.
      if (Date.now() - record.at < length(rest)) next = fresh(rest, ended.task);
    }
    // Moved on meanwhile by another page here, its break started say, which this would undo.
    const now = await readTimer();
    if (!ranOut(now)) return await takeUp(now);
    await save(next);
    if (ended.mode === "focus") await showCounts();
    if (Date.now() - ended.endsAt < 60_000) await toast(ended.mode === "focus" ? say().focusEnd : say().restEnd);
  } finally {
    finishing = false;
    if (changed) void load().catch(later);
  }
}

/** Whether the countdown running has come to its end. */
const over = () => state.timer.mode !== "watch" && running() && left(state.timer) === 0;

/** What the card was last made of, for every device to see that there is nothing to write; `day` is the day it is of. */
const MADE = "card";

/** Puts up the card, for the widgets, the panel and other plugins' pages, should it differ: today's focus alone. */
export async function putCard() {
  const rounds = roundsToday(), now = dayOf(Date.now());
  const pomodoros = rounds.filter((r) => !r.watch && !r.part).length, ms = rounds.reduce((sum, r) => sum + r.ms, 0);
  const of = JSON.stringify([pomodoros, ms]), made = await nt.storage.get(MADE);
  if (isRecord(made) && typeof made.day === "string" && (made.day > now || (made.day === now && made.of === of))) return;
  const t = say(), value = rounds.length ? t.span(ms) : t.zero;
  const date = new Intl.DateTimeFormat(nt.context.language === "zh" ? "zh-CN" : "en-US", { month: "short", day: "numeric" }).format(new Date());
  const summary = rounds.length ? `${t.cardToday(t.span(ms))}${pomodoros ? t.cardCount(pomodoros) : ""}` : t.none;
  try {
    await nt.cards.set("today", {
      title: t.card,
      value,
      text: [date, summary].join(" · "),
      html: `<div class="card"><div class="now"><div class="what"><b>${t.today}</b></div><div class="time"><span>${value}</span></div></div><small class="sum">${summary}</small></div>`,
    });
  } catch (e) {
    // Turned down for writing too fast: the card is put up again on the next change, and the mark left unwritten.
    return void later(e);
  }
  await putStored(MADE, { day: now, of });
}

/** In the background: ends the time that ran out on this device, sets its notification, and keeps the card up to date. */
export async function keepUp() {
  await read();
  if (over()) return finish();
  await remind();
  await putCard();
}

/** How long until the background is to end the countdown running, in milliseconds. */
export const endsIn = () => (state.timer.mode !== "watch" && running() ? left(state.timer) + 2000 : Infinity);

/** Does as the button of the card tapped says, `action`, by the timer as it is now. */
export async function tapped(action: string) {
  const [what, id] = action.split(" ");
  await read();
  if (over()) return finish();
  if (what === "start" && !running()) await start();
  else if (what === "pause" && running()) await pause();
  else if (what === "reset" && state.timer.id === id) await reset();
  else await putCard(); // Not as the card had it.
}

const badge = (n: number): Badge => ({ text: `🍅 ${n}`, color: "neutral" });

/** Puts on each task how many focuses it has had where its badge says another number, in one write. */
export async function showCounts() {
  const tasks = new Set((await nt.data()).tasks.map((t) => t.id));
  const shown = new Map((await nt.badges.list()).map(({ task, badge }) => [task, badge.text]));
  const counts = new Map<TaskId, number>();
  for (const { task } of state.done.values()) if (task && tasks.has(task)) counts.set(task, (counts.get(task) ?? 0) + 1);
  const changed = [...counts].filter(([task, n]) => shown.get(task) !== badge(n).text);
  if (!changed.length) return;
  try {
    await nt.badges.set(Object.fromEntries(changed.map(([task, n]) => [task, badge(n)])));
  } catch (e) {
    later(e);
  }
}

/** What is kept under those of `keys` starting with `prefix`, as `of` reads it: what is `known` already as it was. */
async function kept<T>(keys: string[], prefix: string, known: Map<string, T>, of: (v: Json | undefined) => T | undefined) {
  const all = keys.filter((k) => k.startsWith(prefix));
  const read = new Map(await Promise.all(all.filter((k) => !known.has(k)).map(async (k) => [k, of(await nt.storage.get(k))] as const)));
  const out = new Map<string, T>();
  for (const k of all) {
    const value = known.get(k) ?? read.get(k);
    if (value !== undefined) out.set(k, value);
  }
  return out;
}

/** Reads what is kept: the settings, what was done and the timer, as on every device. */
async function read() {
  const rev = timerRev;
  const [raw, keys, stored] = await Promise.all([nt.storage.get("settings"), nt.storage.keys(), readTimer()]);
  state.settings = settingsOf(raw);
  const [done, sessions, parts] = await Promise.all([kept(keys, "done:", state.done, doneOf), kept(keys, "watch:", state.sessions, sessionOf), kept(keys, "part:", state.parts, sessionOf)]);
  state.done = done; state.sessions = sessions; state.parts = parts;
  if (!timerWriting && rev === timerRev) {
    state.timer = stored.mode === "watch" && state.sessions.has(`watch:${stored.id}`) ? fresh("watch", stored.task) : stored;
    timerRev++;
    savedTimer = JSON.stringify(state.timer);
  }
  // Notes change after their rounds end: read each time, those of the few rounds today has and the one going alone.
  const today = new Set([state.timer.id, ...roundsToday().map((r) => r.id)].map((id) => `note:${id}`));
  state.notes = await kept(keys.filter((k) => today.has(k)), "note:", new Map(), noteOf);
}

/** Takes up what another device did, or what ended while no page was open. */
async function load() {
  changed = finishing;
  if (finishing) return;
  await read();
  if (over()) return finish();
  await remind();
  await draw();
}

/** Sets this device's notification at the end as what is kept is now, on the settings page as they change. */
export async function remindAsKept() {
  if (!nt.context.can.notify) return;
  try {
    state.timer = await readTimer();
    timerRev++;
    if (state.timer.mode !== "watch" && state.timer.endsAt !== null && state.timer.endsAt > Date.now()) {
      state.settings = settingsOf(await nt.storage.get("settings"));
      if (state.timer.mode === "focus") state.done = await kept(await nt.storage.keys(), "done:", state.done, doneOf);
    }
    await remind();
  } catch (e) {
    later(e);
  }
}

/** Draws again at midnight: today's count starts over with no data changing. */
let midnight = 0;
const redraw = () => Promise.resolve(draw()).catch(later);

function drawAtMidnight() {
  const now = new Date();
  clearTimeout(midnight);
  midnight = setTimeout(() => void redraw(), new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime());
}

/** Runs the timer in this frame: `paint` draws it all, as the data or the language change; `tick` the clock alone. */
export function run(paint: () => unknown, tick: () => void) {
  draw = async () => {
    await paint();
    drawAtMidnight();
  };
  let beat = 0, lookedAt = 0;
  const step = () => {
    if (!running()) return;
    if (state.timer.mode !== "watch" && left(state.timer) <= 0) void finish().catch(later);
    else tick();
  };
  // Another frame of the plugin here, a panel or the page, may have started, paused or ended the timer: this device's
  // timer is its own alone, so it is looked at once a second to take that up.
  const look = async () => {
    if (timerWriting) return;
    const before = state.timer;
    let raw: Json | undefined;
    try {
      raw = await nt.device.storage.get(TIMER);
    } catch (e) {
      return void later(e);
    }
    if (raw === undefined || timerWriting || state.timer !== before) return;
    const timer = timerOf(raw);
    if (JSON.stringify(timer) === JSON.stringify(state.timer)) return;
    state.timer = timer;
    timerRev++;
    savedTimer = JSON.stringify(timer);
    await remind();
    await draw();
    if (state.timer.mode !== "watch" && left(state.timer) <= 0) void finish().catch(later);
  };
  // Drawn many times a second while the page is on show: a phone wakes its timers late, so drawing once a second lets
  // the clock skip one or show two at once. Hidden, it is drawn again as the page comes back, ending what ran out.
  const loop = () => {
    requestAnimationFrame(loop);
    if (document.visibilityState !== "visible") return;
    const now = Date.now();
    if (now - beat < 100) return;
    beat = now;
    if (now - lookedAt >= 1000) { lookedAt = now; void look().catch(later); }
    step();
  };
  requestAnimationFrame(loop);
  setInterval(step, 1000);
  const wake = () => {
    beat = 0;
    clearRepeatCache();
    void load().catch(later);
  };
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && wake());
  window.addEventListener("pageshow", wake);
  nt.on("data", () => void load().catch(later));
  nt.on("context", () => void redraw());
  return load();
}
