// The "Just finished" shortcut: one small window to mark an existing task done or log a new one.
import "./shortcut.css";
import type { Data, FolderId, TaskId } from "@nexttodo/plugin";
import { completeTask, createTask, queueRepeat, targetFolder } from "./complete";
import { dayOf, doneOf, later, sessionOf, settingsOf, timeOf, type Settings } from "./store";
import { say } from "./text";

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const write = $("#write"), doneView = $("#done");
const ask = $<HTMLInputElement>("#ask"), save = $<HTMLElement & { disabled: boolean }>("#save");
const hint = $("#hint"), hintText = $("#hintText"), list = $("#list");
const saved = $("#saved"), savedName = $("#savedName"), savedAt = $("#savedAt");
const doneLabel = $("#doneLabel"), doneCount = $("#doneCount"), focusLabel = $("#focusLabel"), focusSpan = $("#focusSpan");
const again = $("#again"), closeButton = $("#close");

const DRAFT = "shortcutDraft";
let data: Data | null = null, settings: Settings = settingsOf(undefined), folder: FolderId | null = null;
let busy = false, autoClose: ReturnType<typeof setTimeout> | undefined, draftDue: ReturnType<typeof setTimeout> | undefined;

const span = (className: string, text: string) => {
  const node = document.createElement("span");
  node.className = className;
  node.textContent = text;
  return node;
};

/** Paints the input and the tasks still to do, matching what is typed, due ones first. */
function paint() {
  const t = say(), q = ask.value.trim().toLowerCase(), today = dayOf(Date.now());
  const active = (data?.tasks ?? []).filter((task) => task.status !== "done" && task.status !== "dropped");
  const matched = q ? active.filter((task) => task.title.toLowerCase().includes(q)) : active;
  const sorted = [...matched].sort((a, b) => (a.due?.date ?? "9999-99-99").localeCompare(b.due?.date ?? "9999-99-99")).slice(0, 20);
  save.textContent = t.shortcutSave;
  save.disabled = !ask.value.trim() || busy;
  hint.hidden = !ask.value.trim() || sorted.length > 0;
  hintText.textContent = t.shortcutNew;
  list.replaceChildren(
    ...sorted.map((task) => {
      const button = document.createElement("button");
      button.className = "task-item";
      button.type = "button";
      button.setAttribute("role", "option");
      button.dataset.id = task.id;
      button.append(span("nm", task.title));
      if (task.due?.repeat) button.append(span("rep", t.shortcutRepeatTag));
      else button.append(span("due", !task.due ? t.noDate : task.due.date === today ? t.today : task.due.date));
      return button;
    }),
  );
}

/** How many distinct tasks are done today, counting both ordinary completions and repeating ones. */
function todayDone(): number {
  const day = dayOf(Date.now()), d = data!;
  const finished = d.tasks.filter((task) => task.status === "done" && task.done_at !== null && dayOf(task.done_at) === day);
  const completions = d.completions.filter((c) => !c.deleted && c.done === day);
  return new Set([...finished.map((task) => task.id), ...completions.map((c) => c.task_id)]).size;
}

/** Today's focused time, from the rounds kept in the shared store. */
async function todayFocus(): Promise<string> {
  const day = dayOf(Date.now()), keys = await nt.storage.keys();
  const wanted = keys.filter((k) => k.startsWith("done:") || k.startsWith("watch:") || k.startsWith("part:"));
  const [raw, ...values] = await Promise.all([nt.storage.get("settings"), ...wanted.map((k) => nt.storage.get(k))]);
  const focusMs = settingsOf(raw).focus * 60_000;
  let ms = 0;
  for (const value of values) {
    const done = doneOf(value), session = sessionOf(value);
    if (done && dayOf(done.at) === day) ms += done.ms ?? focusMs;
    else if (session && dayOf(session.at) === day) ms += session.ms;
  }
  return say().span(ms);
}

/** Shows the success view once the writes have returned, then closes shortly after. */
async function showDone(title: string, at: number) {
  const t = say();
  clearTimeout(autoClose);
  clearTimeout(draftDue);
  await nt.device.storage.remove(DRAFT);
  const [fresh, span] = await Promise.all([nt.data(), todayFocus()]);
  data = fresh;
  saved.textContent = t.shortcutSaved;
  savedName.textContent = title;
  savedAt.textContent = t.shortcutAt(timeOf(at));
  doneLabel.textContent = t.shortcutDoneCount;
  const count = todayDone();
  doneCount.textContent = t.doneWord === "完成" ? `${count} 项` : String(count);
  focusLabel.textContent = t.shortcutFocusTime;
  focusSpan.textContent = span;
  write.hidden = true;
  doneView.hidden = false;
  autoClose = setTimeout(() => void nt.ui.close().catch(later), 1800);
}

async function onPick(id: TaskId) {
  if (busy || !data) return;
  busy = true;
  paint();
  try {
    const title = data.tasks.find((task) => task.id === id)?.title ?? "";
    const at = await completeTask(id, data, undefined, queueRepeat);
    if (at !== null) await showDone(title, at);
  } finally {
    busy = false;
    if (!write.hidden) paint();
  }
}

async function onSave() {
  if (busy || !data) return;
  const title = ask.value.trim();
  if (!title) return;
  busy = true;
  paint();
  try {
    const id = await createTask(title, true, folder);
    if (id) await showDone(title, Date.now());
  } finally {
    busy = false;
    if (!write.hidden) paint();
  }
}

save.addEventListener("click", () => void onSave().catch(later));
list.addEventListener("click", (e) => {
  const button = (e.target as Element | null)?.closest<HTMLButtonElement>(".task-item");
  if (button) void onPick(button.dataset.id as TaskId).catch(later);
});
ask.addEventListener("input", () => {
  paint();
  clearTimeout(draftDue);
  const value = ask.value;
  draftDue = setTimeout(() => void nt.device.storage.set(DRAFT, value).catch(later), 800);
});
ask.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); void onSave().catch(later); }
});
again.addEventListener("click", () => {
  clearTimeout(autoClose);
  doneView.hidden = true;
  write.hidden = false;
  paint();
  ask.focus();
  void nt.ui.showKeyboard().catch(later);
});
closeButton.addEventListener("click", () => {
  clearTimeout(autoClose);
  void nt.ui.close().catch(later);
});
nt.on("context", () => paint());

void (async () => {
  const [raw, loaded, draft] = await Promise.all([nt.storage.get("settings"), nt.data(), nt.device.storage.get(DRAFT)]);
  settings = settingsOf(raw);
  data = loaded;
  folder = targetFolder(settings, data);
  ask.placeholder = say().shortcutAsk;
  ask.setAttribute("aria-label", say().shortcutAsk);
  if (typeof draft === "string") ask.value = draft;
  paint();
  ask.focus();
  void nt.ui.showKeyboard().catch(later);
})().catch(later);
