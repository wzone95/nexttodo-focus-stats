// The lengths of a focus and its breaks, how often the break is a long one, whether the window comes to the front as
// one ends, the timeline's layout, and the folder new tasks typed in the timer go into.
import "./settings.css";
import type { Folder } from "@nexttodo/plugin";
import { say } from "./text";
import { LIMITS, later, putStored, settingsOf, type FocusMode, type Lengths, type TimelineLayout } from "./store";
import { remindAsKept } from "./timer";

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
let settings = settingsOf(undefined), folders: Folder[] = [];
/** How much a step is: five minutes for a focus or a long break. */
const STEPS: Record<keyof Lengths, number> = { focus: 5, short: 1, long: 5, every: 1 };
/** The value an option of the folder menu can't have: folder ids are UUIDv7, and the menu turns down blank values. */
const INBOX = "inbox";
type Stepper = HTMLElement & { value: number };
const steppers = new Map<keyof Lengths, Stepper>();
const heads = { lengths: $("#lengths"), ends: $("#ends"), looks: $("#looks"), newTasks: $("#newTasks") };
const groups = { minutes: $("#minutes"), every: $("#every"), window: $("#window"), layout: $("#layout"), folder: $("#folder") };
const text = () => document.createTextNode("");
const sub = () => {
  const node = document.createElement("span");
  node.slot = "sub";
  return node;
};
const row = (...children: (Node | string)[]) => {
  const node = document.createElement("nt-row");
  node.append(...children);
  return node;
};

const toggle = Object.assign(document.createElement("nt-switch") as HTMLElement & { checked: boolean }, { slot: "end" });
const layout = Object.assign(document.createElement("nt-segmented") as HTMLElement & { value: string }, { slot: "end" });
const pick = Object.assign(document.createElement("nt-button"), { slot: "end" });
pick.setAttribute("variant", "text");
for (const value of ["rail", "cards"] as TimelineLayout[]) {
  const option = document.createElement("option");
  option.value = value;
  layout.append(option);
}

toggle.addEventListener("change", async () => {
  settings = { ...settings, window: toggle.checked };
  await putStored("settings", settings);
  await remindAsKept();
});
layout.addEventListener("change", async () => {
  settings = { ...settings, timeline: layout.value === "cards" ? "cards" : "rail" };
  await putStored("settings", settings);
});

const windowLabel = text(), windowSub = sub(), layoutLabel = text(), layoutSub = sub(), folderLabel = text(), folderSub = sub();
const everyLabel = text(), everySub = sub(), everyUnit = text();
const minuteRows: { key: FocusMode; label: Text; unit: Text }[] = [];

function stepper(key: keyof Lengths) {
  const { min, max } = LIMITS[key];
  const el = document.createElement("nt-stepper") as Stepper;
  for (const [name, value] of Object.entries({ min, max, step: STEPS[key], value: settings[key], "aria-label": "" })) el.setAttribute(name, String(value));
  steppers.set(key, el);
  el.addEventListener("change", async () => {
    settings = { ...settings, [key]: el.value };
    await putStored("settings", settings);
    await remindAsKept(); // What the end of a focus running says of the break after it.
  });
  return el;
}
const endOf = (...children: (Node | string)[]) => {
  const box = document.createElement("label");
  box.slot = "end";
  box.append(...children);
  return box;
};

/** The folder's name as shown: the inbox when none is picked or the picked one is gone. */
const folderName = () => (settings.folder && folders.find((folder) => folder.id === settings.folder)?.name) || say().inbox;
function paintFolder() {
  const t = say(), name = folderName();
  pick.textContent = `${name} ▾`;
  pick.setAttribute("aria-label", `${t.folder} ${name}`);
}

/** The row picking the folder: NextTodo's own menu of the inbox and the user's folders. */
async function pickFolder() {
  const t = say();
  try {
    const chosen = await nt.ui.choose([{ value: INBOX, label: t.inboxDefault }, ...folders.map(({ id, name }) => ({ value: id, label: name }))], { at: pick, value: settings.folder ?? INBOX });
    if (chosen === null) return;
    settings = { ...settings, folder: chosen === INBOX ? null : chosen };
    await putStored("settings", settings);
    paintFolder();
  } catch {
    await nt.ui.toast(t.saveFailed);
  }
}

/** Puts every word of the page in the interface's language, and the folder's current name on its button. */
function paintText() {
  const t = say();
  heads.lengths.textContent = t.lengths;
  for (const { key, label, unit } of minuteRows) {
    label.data = t[key];
    unit.data = t.minutes;
    steppers.get(key)!.setAttribute("aria-label", t[key]);
  }
  everyLabel.data = t.every; everySub.textContent = t.everySub; everyUnit.data = t.pomodoros; steppers.get("every")!.setAttribute("aria-label", t.every);
  heads.ends.textContent = t.ends; windowLabel.data = t.window; windowSub.textContent = t.windowSub; toggle.setAttribute("aria-label", t.window);
  heads.looks.textContent = t.timeline; layoutLabel.data = t.timeline; layoutSub.textContent = t.timelineSub; layout.setAttribute("aria-label", t.timeline);
  for (const option of layout.querySelectorAll("option")) option.textContent = t[option.value as TimelineLayout];
  heads.newTasks.textContent = t.newTasks; folderLabel.data = t.folder; folderSub.textContent = t.folderSub;
  // Only where the window can come to the front: on the apps for Mac and Windows.
  heads.ends.hidden = groups.window.hidden = !nt.context.can.notifyWindow;
  paintFolder();
}

function build() {
  for (const key of ["focus", "short", "long"] as FocusMode[]) {
    const label = text(), unit = text();
    minuteRows.push({ key, label, unit });
    groups.minutes.append(row(label, endOf(stepper(key), unit)));
  }
  groups.every.append(row(everyLabel, everySub, endOf(stepper("every"), everyUnit)));
  groups.window.append(row(windowLabel, windowSub, toggle));
  groups.layout.append(row(layoutLabel, layoutSub, layout));
  groups.folder.append(row(folderLabel, folderSub, pick));
  pick.addEventListener("click", () => void pickFolder().catch(later));
  paintText();
}

/** The values as kept; one being typed keeps what is typed till it is left (<nt-stepper>). */
async function load() {
  const [raw, data] = await Promise.all([nt.storage.get("settings"), nt.data()]);
  settings = settingsOf(raw);
  folders = data.folders ?? [];
  for (const [key, stepper] of steppers) stepper.value = settings[key];
  toggle.checked = settings.window;
  layout.value = settings.timeline;
  paintFolder();
}

build();
nt.on("data", () => void load().catch(later));
nt.on("context", paintText);
void load().catch(later);
