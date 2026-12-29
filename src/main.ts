// The timer's page, with the day's focus and task completions on a timeline below it; and the dialog of a task's
// "focus on this", which starts a focus on it.
import "./style.css";
import type { Completion, Data, PluginOp, Task, TaskId } from "@nexttodo/plugin";
import { say } from "./text";
import { abandonRound, finishRound, focusOn, pause, reset, run, showCounts, start, startOn, switchTo } from "./timer";
import { dayOf, going, keepNote, later, noteOn, noteRound, notesOn, putStored, reading, repeatKey, repeatTimesOn, roundsOn, running, state, timeOf, type Round } from "./store";

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const mode = $<HTMLElement & { value: string }>("#mode");
const clockLine = $("#clock"), bar = $("#bar"), barFill = $("#barFill"), phaseLine = $("#phase"), panel = $("#panel");
const startButton = $("#start"), resetButton = $("#reset"), abandonButton = $("#abandon");
const taskInput = $<HTMLInputElement>("#taskInput"), taskEdit = $("#taskEdit"), taskField = $("#taskField"), taskDot = $("#taskDot");
const taskClear = $<HTMLButtonElement>("#taskClear"), taskChev = $("#taskChev"), taskMenu = $("#taskMenu");
const taskHint = $("#taskHint"), taskHintText = $("#taskHintText"), taskHintTag = $("#taskHintTag"), doneButton = $<HTMLButtonElement>("#done");
const noteBox = $<HTMLInputElement>("#note"), totalLine = $("#total"), dateButton = $("#date");
const mask = $("#mask"), calendar = $("#cal"), timeline = $("#timeline");

/** The clock and the small line under it, written only when their reading changes. */
let tickSig = "";
const tick = () => {
  const { clock, phase, progress } = reading();
  const sig = `${clock}|${phase}|${progress}`;
  if (sig === tickSig) return;
  tickSig = sig;
  clockLine.textContent = clock;
  phaseLine.textContent = phase;
  bar.hidden = progress === null;
  if (progress !== null) barFill.style.width = `${(progress * 100).toFixed(1)}%`;
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** A small pill naming a thing's kind on a card: the mode of a round, or that a task was done. */
const pill = (kind: "primary" | "soft" | "success", text: string) => el("span", `pill ${kind}`, text);
/** A task done, with how many times where it was done more than once on a day without a moment. */
const doneWords = (n: number) => (n > 1 ? `${say().doneWord} ×${n}` : say().doneWord);

/** Labels from `nt.format.date`, kept per language and day. */
const dateLabels = new Map<string, string>();
async function dateLabel(day: string) {
  const key = `${nt.context.language}|${day}`;
  const hit = dateLabels.get(key);
  if (hit !== undefined) return hit;
  const label = await nt.format.date(day);
  if (dateLabels.size > 200) dateLabels.clear();
  dateLabels.set(key, label);
  return label;
}

/** Titles of tasks this page has just made, for the moment before the data read brings them. */
const pendingTitles = new Map<TaskId, string>();
let latest: Data | null = null;
let editing = false, picked: TaskId | null = null, draft = "";
/** What was picked or drafted as editing began: put back when the box is left empty, unless cleared with ×. */
let base: { picked: TaskId | null; draft: string } | null = null;
let menuOpen = false;
/** A finger or button down on the menu's list: picking waits for its release, and the box isn't left meanwhile. */
let menuPressed = false;
/** Leaving the box waits a moment for a tap on the list to arrive, as a phone takes the keyboard away before its click. */
let blurDue: ReturnType<typeof setTimeout> | undefined;
const clearBlur = () => {
  if (blurDue === undefined) return;
  clearTimeout(blurDue);
  blurDue = undefined;
};
const resetMenu = () => {
  menuPressed = false;
  clearBlur();
};
let matchCount = 0, menuSeq = 0, menuSig = "";

const titleOf = (id: TaskId | null) => (id ? (latest?.tasks.find((task) => task.id === id)?.title ?? pendingTitles.get(id) ?? "") : "");

/** The folder the settings pick for new tasks: the inbox (null) when none is picked or it is gone. */
const targetFolder = (data: Data) => {
  const id = state.settings.folder;
  return id && data.folders.some((folder) => folder.id === id) ? id : null;
};
const failed = async (e: unknown) => void (await nt.ui.toast((e as { code?: string } | null)?.code === "forbidden" ? say().writeDenied : say().saveFailed));

/** Makes a task due today for `title`, in the folder the settings pick (the inbox when none), done now or to do. */
async function createTask(title: string, done: boolean): Promise<TaskId | null> {
  const folder = targetFolder(latest ?? (await nt.data()));
  const id = nt.id() as TaskId, at = Date.now();
  const op: PluginOp = { op: "task.create", id, title, due: { date: dayOf(at) }, ...(folder ? { folder_id: folder } : {}), ...(done ? { done: true, done_at: at } : {}) };
  try {
    await nt.apply([op]);
  } catch (e) {
    await failed(e);
    return null;
  }
  pendingTitles.set(id, title);
  return id;
}

/** A repeating task done on this page whose new completion data may not show yet (`apply` can resolve before the
 * copy `nt.data()` reads has it): what was in its completions before, and when it was done here. */
const pendingRepeats = new Map<TaskId, { at: number; seen: Set<string> }>();
const stampOf = (c: Completion) => `${c.done}|${c.due}|${c.again}`;

/** Keeps the moments of repeating tasks done here as soon as data shows their new completions; called on each data
 * draw, so a completion the apply's read missed gets its time instead of being taken for another one. */
async function settleRepeats(completions: Completion[]) {
  if (!pendingRepeats.size) return;
  for (const [id, { at, seen }] of [...pendingRepeats]) {
    const fresh = completions.filter((c) => c.task_id === id && !c.deleted && !seen.has(stampOf(c)));
    if (Date.now() - at > 60_000) pendingRepeats.delete(id);
    else if (fresh.length) {
      pendingRepeats.delete(id);
      const key = repeatKey(fresh.sort((a, b) => b.done.localeCompare(a.done) || b.again - a.again)[0]);
      if (typeof (await nt.storage.get(key)) !== "number") await putStored(key, at);
    }
  }
}

/** Marks the existing task `id` done now: a repeating one moves on, unless it was already done today; an ordinary
 * one is done at this moment. */
async function completeTask(id: TaskId): Promise<void> {
  const data = await nt.data();
  latest = data;
  const t = say(), task = data.tasks.find((item) => item.id === id);
  if (!task) return void (await nt.ui.toast(t.gone));
  if (task.status === "done" || task.status === "dropped") return void (await nt.ui.toast(t.alreadyDone));
  const at = Date.now(), repeat = !!task.due?.repeat;
  const op: PluginOp = repeat ? { op: "task.update", id, done: true, today: dayOf(at) } : { op: "task.update", id, done: true, done_at: at };
  const pending = repeat ? { at, seen: new Set(data.completions.filter((c) => c.task_id === id).map(stampOf)) } : null;
  if (pending) pendingRepeats.set(id, pending);
  try {
    await nt.apply([op]);
  } catch (e) {
    if (pending && pendingRepeats.get(id) === pending) pendingRepeats.delete(id);
    return void (await failed(e));
  }
  // The task done is no longer one to focus on: kept only while the timer still runs on it.
  if (state.timer.task === id && !going()) await focusOn(null);
}

/** How many times a repeating task `task` has been done today, undone ones left out. */
const doneToday = (task: Task) => (latest?.completions ?? []).filter((c) => c.task_id === task.id && !c.deleted && c.done === dayOf(Date.now())).length;

/** Draws the task box: the title shown, the status dot, clear and chevron, the Done button and the hint under it. */
let taskSig = "";
function paintTask() {
  const t = say(), locked = going();
  const shown = editing ? taskInput.value : draft || titleOf(picked);
  if (!editing && taskInput.value !== shown) taskInput.value = shown;
  const has = shown.trim().length > 0, typed = editing && taskInput.value.length > 0;
  let hint = "", warn = false, tag = "";
  if (editing && taskInput.value.trim()) {
    hint = matchCount === 0 ? t.newHintNoMatch : t.newHintUnpicked;
    tag = t.dueTodayTag;
  } else if (!editing && draft) {
    hint = t.newHintDraft;
    tag = t.dueTodayTag;
  } else if (!editing && picked) {
    const task = latest?.tasks.find((item) => item.id === picked);
    const count = task?.due?.repeat ? doneToday(task) : 0;
    if (count > 0) {
      hint = t.repeatDoneHint(count);
      warn = true;
    }
  }
  const sig = [t.taskAsk, t.complete, locked, editing, menuOpen, editing ? "" : shown, has, typed, hint, warn, tag].join("\u0001");
  if (sig === taskSig) return;
  taskSig = sig;
  taskInput.placeholder = t.taskAsk;
  taskInput.setAttribute("aria-label", t.taskAsk);
  taskInput.readOnly = locked;
  taskInput.setAttribute("aria-readonly", String(locked));
  taskEdit.classList.toggle("locked", locked);
  taskEdit.classList.toggle("open", editing && menuOpen);
  taskDot.classList.toggle("dim", !has);
  taskClear.hidden = !typed || locked;
  taskChev.hidden = typed || locked;
  doneButton.disabled = !has;
  doneButton.textContent = t.complete;
  taskHint.hidden = !hint;
  taskHint.classList.toggle("warn", warn);
  if (hint) {
    taskHintText.textContent = hint;
    taskHintTag.hidden = !tag;
    if (tag) taskHintTag.textContent = tag;
  }
}

/** Fills the dropdown with the tasks still to do, those matching what is typed, due ones first. */
async function renderMenu() {
  const seq = ++menuSeq;
  const t = say();
  const data = latest ?? (await nt.data());
  const q = taskInput.value.trim().toLowerCase();
  const active = data.tasks.filter((task) => task.status !== "done" && task.status !== "dropped");
  const matched = q ? active.filter((task) => task.title.toLowerCase().includes(q)) : active;
  const order = (task: Task) => task.due?.date ?? "9999-99-99";
  const sorted = [...matched].sort((a, b) => order(a).localeCompare(order(b))).slice(0, 20);
  const today = dayOf(Date.now());
  const dues = await Promise.all(sorted.map((task) => (!task.due ? Promise.resolve(t.noDate) : task.due.date === today ? Promise.resolve(t.today) : dateLabel(task.due.date))));
  if (seq !== menuSeq || !editing) return;
  matchCount = matched.length;
  menuOpen = sorted.length > 0;
  taskMenu.hidden = !menuOpen;
  const sig = JSON.stringify([picked, sorted.map((task, i) => [task.id, task.title, dues[i]])]);
  if (sig !== menuSig) {
    menuSig = sig;
    taskMenu.replaceChildren(
      ...sorted.map((task, i) => {
        const button = el("button", `task-item${task.id === picked ? " on" : ""}`);
        button.type = "button"; button.setAttribute("role", "option"); button.dataset.id = task.id;
        button.append(el("span", "nm", task.title), el("span", "due", dues[i]));
        return button;
      }),
    );
  }
  paintTask();
}

function beginEditing() {
  if (editing || going()) return;
  resetMenu();
  editing = true; menuOpen = false; taskMenu.hidden = true; taskInput.value = "";
  base = { picked, draft };
  paintTask();
  void renderMenu().catch(later);
}

async function chooseTask(id: TaskId) {
  if (!editing) return;
  const task = (latest ?? (await nt.data())).tasks.find((item) => item.id === id);
  if (!task) return;
  resetMenu();
  editing = menuOpen = false; base = null; menuSeq++; taskMenu.hidden = true;
  picked = task.id; draft = ""; taskInput.value = task.title; taskInput.blur();
  paintTask();
  await focusOn(task.id);
}

/** Leaves the box: a title typed becomes the new task to make on Start or Done; left empty, what was there before
 * comes back, or nothing after ×. */
function leaveEditing(keepInput: boolean) {
  if (!editing) return;
  resetMenu();
  const text = taskInput.value.trim();
  editing = menuOpen = false; menuSeq++; taskMenu.hidden = true;
  if (keepInput && text) { picked = null; draft = text; }
  else if (base) { picked = base.picked; draft = base.draft; }
  base = null;
  paintTask();
  if (keepInput && !picked && !draft && state.timer.task) void focusOn(null).catch(later);
}
const commitEditing = () => leaveEditing(true);
const cancelEditing = () => leaveEditing(false);

async function onStart() {
  if (editing) commitEditing();
  const text = draft.trim();
  if (text && !going()) {
    const id = await createTask(text, false);
    if (!id) return;
    draft = "";
    base = null;
    picked = id;
    await focusOn(id);
    await start();
    return;
  }
  if (running()) await pause();
  else await start();
}

async function onDone() {
  if (editing) commitEditing();
  // Done while timing ends the round first, by the rule of End & record, then marks the task done.
  if (going() && !(await finishRound())) return;
  const text = draft.trim();
  if (text) {
    if (!(await createTask(text, true))) return;
    draft = "";
    base = null;
    await draw();
    return;
  }
  const id = picked ?? state.timer.task;
  if (!id) return;
  await completeTask(id);
  await draw();
}

/** Keeps what `input` says as the note on the round `round` gives, on Enter or as it is left. */
function keeps(input: HTMLInputElement, round: () => string) {
  input.addEventListener("focus", () => {
    const note = noteOn(round());
    if (input.value !== note) input.value = note;
  });
  input.addEventListener("keydown", (e) => e.key === "Enter" && !e.isComposing && input.blur());
  input.addEventListener("change", () => void keepNote(round(), input.value).catch(later));
}

/** The day the timeline shows; null follows today. Whether the month calendar is open, and the month it shows. */
let pickedDay: string | null = null, calOpen = false, calShown: { year: number; month: number } | null = null, calSig = "";

/** The days of a week, Monday first, as the interface's language writes them. */
const weekdays = new Map<string, string[]>();
function weekdayNames(lang: "zh" | "en"): string[] {
  const hit = weekdays.get(lang);
  if (hit) return hit;
  const locale = lang === "zh" ? "zh-CN" : "en-US";
  const names = (weekday: "narrow" | "short") => Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(locale, { weekday, timeZone: "UTC" }).format(new Date(Date.UTC(2023, 0, 1 + i))));
  const narrow = names("narrow");
  const week = new Set(narrow).size === 7 ? narrow : names("short");
  const days = [...week.slice(1), week[0]];
  weekdays.set(lang, days);
  return days;
}

/** The 42 days a month's calendar shows, Monday first, as NextTodo's do. */
const monthDays = (year: number, month: number) => Array.from({ length: 42 }, (_, i) => new Date(year, month, 1 - ((new Date(year, month, 1).getDay() + 6) % 7) + i));

/** Draws the month in the calendar: the days after today are disabled, the day shown is pressed and today ringed. */
function drawCalendar() {
  if (!calOpen || !calShown) return;
  const t = say(), today = dayOf(Date.now()), day = pickedDay ?? today, { year, month } = calShown, lang = nt.context.language;
  const sig = `${lang}|${year}|${month}|${day}|${today}`;
  if (sig === calSig) return;
  calSig = sig;
  const head = el("div", "cal-head");
  head.append(el("p", "cal-title", new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-US", { year: "numeric", month: "long" }).format(new Date(year, month, 1))));
  for (const [by, label, glyph] of [[-1, t.prevMonth, "‹"], [1, t.nextMonth, "›"]] as const) {
    const button = el("button", "cal-arrow", glyph);
    button.type = "button";
    button.setAttribute("aria-label", label);
    button.dataset.by = String(by);
    head.append(button);
  }
  calendar.setAttribute("aria-label", t.pickDay);
  const week = el("div", "cal-week"), days = el("div", "cal-days");
  for (const name of weekdayNames(lang)) week.append(el("span", "", name));
  for (const date of monthDays(year, month)) {
    const iso = dayOf(date.getTime()), button = el("button", date.getMonth() === month ? "" : "out");
    button.type = "button";
    button.dataset.date = iso;
    button.disabled = iso > today;
    if (iso === today) button.setAttribute("aria-current", "date");
    if (iso === day) button.setAttribute("aria-pressed", "true");
    button.append(el("span", "", String(date.getDate())));
    days.append(button);
  }
  const foot = el("div", "cal-foot"), cancel = el("button", "cal-cancel", t.cancel);
  cancel.type = "button";
  foot.append(cancel);
  calendar.replaceChildren(head, week, days, foot);
}

/** Opens the calendar on the month of the day shown, over a scrim that covers the page. */
function showCalendar() {
  const d = new Date(`${pickedDay ?? dayOf(Date.now())}T00:00:00`);
  calShown = { year: d.getFullYear(), month: d.getMonth() };
  calOpen = true; calSig = ""; mask.hidden = false;
  dateButton.setAttribute("aria-expanded", "true");
  drawCalendar();
}

function closeCalendar() {
  if (!calOpen) return;
  calOpen = false; calSig = ""; mask.hidden = true;
  calendar.replaceChildren();
  dateButton.setAttribute("aria-expanded", "false");
}

async function pickCalendarDay(iso: string) {
  if (iso > dayOf(Date.now())) return;
  pickedDay = iso === dayOf(Date.now()) ? null : iso;
  closeCalendar();
  await draw();
}

/** One thing on the timeline: a focus or stopwatch round, from its start to its end, or a task done at a time. */
type Entry = { kind: "round"; start: number; round: Round } | { kind: "done"; at: number; title: string };

let timelineSig = "";

/** What the timeline shows for the day asked: the rounds that ended that day and the tasks done that day, in the
 * order they began; below them the repeating tasks done that day that have a day alone. Redrawn only when what it
 * shows changed. */
async function drawTimeline(data: Data) {
  const { tasks, completions } = data;
  const t = say(), today = dayOf(Date.now()), day = pickedDay ?? today;
  const rounds = roundsOn(day);
  const doneToday = completions.filter((c) => !c.deleted && c.done === day);
  const repeatSig = doneToday.map((c) => `${c.task_id}|${c.done}|${c.due}|${c.again}`).join(",");
  const [notes, repeatTimes] = await Promise.all([notesOn(day), repeatTimesOn(day, repeatSig)]);
  const spent = rounds.reduce((sum, r) => sum + r.ms, 0);
  const titles = new Map(tasks.map((task) => [task.id, task.title]));
  const finished = tasks.filter((task) => task.status === "done" && task.done_at !== null && dayOf(task.done_at) === day);
  // The repeating tasks done a day: those with a moment kept go into the stream as tasks done at that time; the rest
  // have a day alone, kept apart under the stream, once a task, counting how many times it was done.
  const timed: { at: number; title: string }[] = [], untimed = new Map<TaskId, number>();
  const touched = new Set<TaskId>(finished.map((task) => task.id));
  for (const done of doneToday) {
    touched.add(done.task_id);
    const at = repeatTimes.get(`${done.task_id}|${done.done}|${done.due}|${done.again}`);
    if (at !== undefined) timed.push({ at, title: titles.get(done.task_id) ?? t.deleted });
    else untimed.set(done.task_id, (untimed.get(done.task_id) ?? 0) + 1);
  }
  const span = spent ? t.span(spent) : t.zero;
  const label = day === today ? t.today : await dateLabel(day);
  const summary = day === today ? t.summaryToday(span, touched.size) : t.summaryDay(label, span, touched.size);
  const entries: Entry[] = [
    ...rounds.map((round): Entry => ({ kind: "round", start: round.at - round.ms, round })),
    ...finished.map((task): Entry => ({ kind: "done", at: task.done_at!, title: task.title })),
    ...timed.map((d): Entry => ({ kind: "done", at: d.at, title: d.title })),
  ].sort((a, b) => (a.kind === "round" ? a.start : a.at) - (b.kind === "round" ? b.start : b.at));
  const who = (task: TaskId | null) => (task === null ? t.noTask : (titles.get(task) ?? pendingTitles.get(task) ?? t.deleted)), layout = state.settings.timeline;
  const sig = JSON.stringify([
    layout, day, today, nt.context.language, summary, label, calOpen,
    entries.map((e) => (e.kind === "done" ? ["d", e.at, e.title] : ["r", e.round.id, e.round.at, e.round.watch, e.round.part, who(e.round.task), e.round.ms, notes.get(`note:${e.round.id}`) ?? ""])),
    [...untimed].map(([task, n]) => [task, n, titles.get(task) ?? t.deleted, doneWords(n)]),
  ]);
  if (sig === timelineSig) return;
  timelineSig = sig;

  totalLine.textContent = summary;
  dateButton.textContent = `${label} ▾`;
  dateButton.setAttribute("aria-label", t.pickDay);
  dateButton.setAttribute("aria-expanded", String(calOpen));
  if (calOpen) drawCalendar();
  timeline.dataset.layout = layout;

  if (layout === "cards") {
    const cards: HTMLElement[] = entries.map((entry) => {
      const card = el("div", entry.kind === "done" ? "d-card done" : "d-card");
      const top = el("div", "d-top"), when = el("span", "d-when");
      if (entry.kind === "done") {
        top.append(pill("success", `✓ ${t.doneWord}`), when);
        when.append(el("strong", "", timeOf(entry.at)));
        card.append(top, el("div", "d-name", entry.title));
        return card;
      }
      const { round } = entry;
      top.append(round.part ? pill("soft", `${t.focus} · ${t.unfinished}`) : pill("primary", round.watch ? t.watch : t.pomodoro));
      when.append(el("strong", "", `${timeOf(entry.start)} – ${timeOf(round.at)}`), ` · ${t.span(round.ms)}`);
      top.append(when);
      card.append(top, el("div", "d-name", who(round.task)));
      const note = notes.get(`note:${round.id}`);
      if (note) card.append(el("div", "d-note", note));
      return card;
    });
    for (const [task, n] of untimed) {
      const card = el("div", "d-card done unknown"), top = el("div", "d-top");
      top.append(pill("success", `✓ ${doneWords(n)}`), el("span", "d-when", t.unknownTime));
      card.append(top, el("div", "d-name", titles.get(task) ?? t.deleted));
      cards.push(card);
    }
    timeline.replaceChildren(...cards);
    return;
  }

  // The rail layout: the times at left, a dot on the line for each thing, and its card at right.
  const list = el("div", "tl-a");
  for (const entry of entries) {
    const row = el("div", "a-row"), when = el("div", "a-time"), rail = el("div", "a-rail");
    if (entry.kind === "done") {
      when.append(el("b", "", timeOf(entry.at)));
      rail.append(el("i", "a-dot done"));
      const card = el("div", "a-card done");
      card.append(el("span", "a-check", "✓"), el("span", "a-name", entry.title), el("span", "done-word", t.doneWord));
      row.append(when, rail, card);
    } else {
      const { round } = entry;
      when.append(el("b", "", timeOf(entry.start)), el("span", "", timeOf(round.at)));
      rail.append(el("i", `a-dot round${round.part ? " part" : ""}`));
      const card = el("div", "a-card"), head = el("div", "a-head");
      const duration = round.part ? t.partial(t.span(round.ms)) : t.span(round.ms);
      head.append(el("span", "a-name", who(round.task)), pill(round.part ? "soft" : "primary", duration));
      card.append(head, el("div", "a-meta", round.watch ? t.watch : round.part ? t.endedEarly : t.pomodoro));
      const note = notes.get(`note:${round.id}`);
      if (note) card.append(el("div", "a-note", note));
      row.append(when, rail, card);
    }
    list.append(row);
  }
  for (const [task, n] of untimed) {
    const row = el("div", "a-row"), when = el("div", "a-time"), rail = el("div", "a-rail");
    when.append(el("span", "unk", t.unknownTime));
    rail.append(el("i", "a-dot unknown"));
    const card = el("div", "a-card done unknown");
    card.append(el("span", "a-check", "✓"), el("span", "a-name", titles.get(task) ?? t.deleted), el("span", "done-word", doneWords(n)));
    row.append(when, rail, card);
    list.append(row);
  }
  timeline.replaceChildren(list);
}

let chromeSig = "";
async function draw() {
  const t = say(), { timer } = state;
  const watch = timer.mode === "watch", resting = timer.mode === "short" || timer.mode === "long", locked = going();
  if (locked && editing) cancelEditing();
  // Back to the timer's own tab when a switch is turned down: the control has already moved to the one picked.
  const wantMode = watch ? "watch" : "focus";
  if (mode.value !== wantMode) mode.value = wantMode;
  const chrome = [nt.context.language, timer.mode, watch, resting, locked, running()].join("\u0001");
  if (chrome !== chromeSig) {
    chromeSig = chrome;
    for (const option of mode.querySelectorAll("option")) option.textContent = option.value === "watch" ? t.watch : t.pomodoro;
    panel.dataset.mode = timer.mode;
    startButton.textContent = running() ? t.pause : locked ? t.resume : t.start;
    resetButton.textContent = resting ? t.skip : t.endRound;
    resetButton.toggleAttribute("disabled", !resting && !locked);
    abandonButton.textContent = t.abandon;
    abandonButton.hidden = resting;
    abandonButton.toggleAttribute("disabled", !locked);
  }
  tick();
  const data = await nt.data();
  latest = data;
  await settleRepeats(data.completions);
  if (!editing) picked = draft ? null : timer.task && titleOf(timer.task) !== "" ? timer.task : null;
  paintTask();
  if (editing) void renderMenu().catch(later);
  // Being written in, the box stays on its round, the focus that just ended say.
  if (document.activeElement !== noteBox) {
    const round = noteRound(), value = round === null ? "" : noteOn(round), placeholder = watch || timer.mode === "focus" ? t.noteNow : t.noteDone;
    if (noteBox.hidden !== (round === null)) noteBox.hidden = round === null;
    if (noteBox.dataset.round !== (round ?? "")) noteBox.dataset.round = round ?? "";
    if (noteBox.value !== value) noteBox.value = value;
    if (noteBox.placeholder !== placeholder) noteBox.placeholder = placeholder;
  }
  await drawTimeline(data);
}

startButton.addEventListener("click", () => void onStart().catch(later));
resetButton.addEventListener("click", () => void (state.timer.mode === "short" || state.timer.mode === "long" ? reset() : finishRound()).catch(later));
abandonButton.addEventListener("click", () => void abandonRound().catch(later));
mode.addEventListener("change", () => void switchTo(mode.value === "watch" ? "watch" : "focus").catch(later));
doneButton.addEventListener("click", () => void onDone().catch(later));
taskInput.addEventListener("focus", () => { clearBlur(); beginEditing(); });
taskInput.addEventListener("blur", (e) => {
  if (!editing || menuPressed) return;
  const to = e.relatedTarget as Node | null;
  if (to && taskMenu.contains(to)) return;
  // A tap on an item can take the keyboard away a moment before its click arrives: wait for it, so the pick is taken
  // and doesn't close the list first. A tap elsewhere leaves at once through its own pointerdown.
  clearBlur();
  blurDue = setTimeout(() => { blurDue = undefined; if (editing && !menuPressed) commitEditing(); }, 450);
});
taskInput.addEventListener("input", () => void renderMenu().catch(later));
taskInput.addEventListener("keydown", (e) => {
  if (e.isComposing) return;
  if (e.key === "Enter") { e.preventDefault(); commitEditing(); taskInput.blur(); }
  else if (e.key === "Escape") { e.preventDefault(); cancelEditing(); taskInput.blur(); }
});
// Once the timer is going its task is fixed: tapping the box says so instead of clearing it for another.
taskField.addEventListener("pointerdown", (e) => {
  if (!going()) return;
  e.preventDefault();
  void nt.ui.toast(say().taskLocked);
});
taskField.addEventListener("click", () => { if (!going() && document.activeElement !== taskInput) taskInput.focus(); });
// On the list a press doesn't pick by itself: a phone drags the list to scroll it, and the pick comes as a click on
// release. The box stays open for the whole press, and its blur is held off until the click has been taken or missed.
taskMenu.addEventListener("pointerdown", () => { menuPressed = true; clearBlur(); });
taskMenu.addEventListener("click", (e) => {
  const button = (e.target as Element | null)?.closest<HTMLButtonElement>(".task-item");
  if (button) void chooseTask(button.dataset.id as TaskId).catch(later);
});
// A tap outside leaves the box even when the keyboard already went to the list.
document.addEventListener("pointerdown", (e) => {
  if (!editing) return;
  const target = e.target as Node | null;
  if (target && (taskEdit.contains(target) || taskMenu.contains(target))) return;
  resetMenu();
  commitEditing();
});
taskClear.addEventListener("pointerdown", (e) => e.preventDefault());
taskClear.addEventListener("click", () => {
  taskInput.value = ""; picked = null; draft = ""; base = { picked: null, draft: "" };
  void renderMenu().catch(later);
});
dateButton.addEventListener("click", () => (calOpen ? closeCalendar() : showCalendar()));
calendar.addEventListener("click", (e) => {
  const button = (e.target as Element | null)?.closest<HTMLButtonElement>("button");
  if (!button || button.disabled || !calOpen || !calShown) return;
  if (button.classList.contains("cal-arrow")) {
    const next = new Date(calShown.year, calShown.month + Number(button.dataset.by), 1);
    calShown = { year: next.getFullYear(), month: next.getMonth() };
    drawCalendar();
  } else if (button.classList.contains("cal-cancel")) closeCalendar();
  else if (button.dataset.date) void pickCalendarDay(button.dataset.date).catch(later);
});
mask.addEventListener("click", (e) => {
  // Through the path the click took: the arrows are replaced as the month turns, so `target` may be detached by then.
  if (!e.composedPath().includes(calendar)) closeCalendar();
});
document.addEventListener("keydown", (e) => e.key === "Escape" && calOpen && closeCalendar());
keeps(noteBox, () => noteBox.dataset.round!);
// What changed while a note was being written, drawn once it is left.
noteBox.addEventListener("blur", () => void draw().catch(later));

const { task } = nt.context;
void run(draw, tick)
  .then(() => (nt.context.place === "menu" && task ? startOn(task) : showCounts()))
  .catch(later);
