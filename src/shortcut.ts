// The "Just finished" shortcut: pick or type a task, confirm with the button, then toast the name.
import "./shortcut.css";
import type { Data, FolderId, TaskId } from "@nexttodo/plugin";
import { completeTask, createTask, queueRepeat, targetFolder } from "./complete";
import { dayOf, later, settingsOf, type Settings } from "./store";
import { say } from "./text";

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const ask = $<HTMLInputElement>("#ask"), save = $<HTMLElement & { disabled: boolean }>("#save");
const hint = $("#hint"), hintText = $("#hintText"), list = $("#list");

const DRAFT = "shortcutDraft";
let data: Data | null = null, settings: Settings = settingsOf(undefined), folder: FolderId | null = null;
let busy = false, picked: TaskId | null = null, draftDue: ReturnType<typeof setTimeout> | undefined;

const span = (className: string, text: string) => {
  const node = document.createElement("span");
  node.className = className;
  node.textContent = text;
  return node;
};

/** Paints the input, the confirm button and the tasks still to do, matching what is typed, due ones first. */
function paint() {
  const t = say(), q = ask.value.trim().toLowerCase(), today = dayOf(Date.now());
  const active = (data?.tasks ?? []).filter((task) => task.status !== "done" && task.status !== "dropped");
  const matched = q ? active.filter((task) => task.title.toLowerCase().includes(q)) : active;
  const sorted = [...matched].sort((a, b) => (a.due?.date ?? "9999-99-99").localeCompare(b.due?.date ?? "9999-99-99")).slice(0, 10);
  save.textContent = picked ? t.shortcutFinish : t.shortcutSave;
  save.disabled = !ask.value.trim() || busy;
  // An already-picked task stays on screen by itself until the confirm button is pressed.
  list.hidden = !!picked;
  hint.hidden = !!picked || !ask.value.trim() || sorted.length > 0;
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

/** Puts the chosen task on screen first; nothing is written until the button is pressed. */
function onPick(id: TaskId) {
  if (busy || !data) return;
  const task = data.tasks.find((item) => item.id === id);
  if (!task) return;
  picked = id;
  ask.value = task.title;
  clearTimeout(draftDue);
  void nt.device.storage.remove(DRAFT).catch(later);
  paint();
}

async function onSave() {
  if (busy || !data) return;
  const title = ask.value.trim();
  if (!title) return;
  busy = true;
  paint();
  try {
    const done = picked
      ? (await completeTask(picked, data, undefined, queueRepeat)) !== null
      : (await createTask(title, true, folder)) !== null;
    if (done) {
      await nt.device.storage.remove(DRAFT);
      await nt.ui.toast(say().shortcutToast(title));
      await nt.ui.close().catch(later);
    }
  } finally {
    busy = false;
    paint();
  }
}

save.addEventListener("click", () => void onSave().catch(later));
list.addEventListener("click", (e) => {
  const button = (e.target as Element | null)?.closest<HTMLButtonElement>(".task-item");
  if (button) onPick(button.dataset.id as TaskId);
});
ask.addEventListener("input", () => {
  if (picked) {
    const chosen = data?.tasks.find((item) => item.id === picked);
    if (ask.value.trim() !== chosen?.title) picked = null;
  }
  paint();
  clearTimeout(draftDue);
  const value = ask.value;
  draftDue = setTimeout(() => void nt.device.storage.set(DRAFT, value).catch(later), 800);
});
ask.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); void onSave().catch(later); }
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
