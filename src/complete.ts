// Creating and completing tasks, shared by the timer page and the "just finished" shortcut.
import type { Completion, Data, FolderId, PluginOp, TaskId } from "@nexttodo/plugin";
import { dayOf, putStored, repeatKey, type Settings } from "./store";
import { say } from "./text";

export const failed = async (e: unknown) => void (await nt.ui.toast((e as { code?: string } | null)?.code === "forbidden" ? say().writeDenied : say().saveFailed));

/** The folder the settings pick for new tasks, or the inbox when none is picked or it is gone. */
export const targetFolder = (settings: Settings, data: Data): FolderId | null => {
  const id = settings.folder;
  return id && data.folders.some((folder) => folder.id === id) ? id : null;
};

/** Makes a task due today for `title`, in the folder the settings pick, done now or to do. */
export async function createTask(title: string, done: boolean, folder: FolderId | null, pendingTitles?: Map<TaskId, string>): Promise<TaskId | null> {
  const id = nt.id() as TaskId, at = Date.now();
  const op: PluginOp = { op: "task.create", id, title, due: { date: dayOf(at) }, ...(folder ? { folder_id: folder } : {}), ...(done ? { done: true, done_at: at } : {}) };
  try {
    await nt.apply([op]);
  } catch (e) {
    await failed(e);
    return null;
  }
  pendingTitles?.set(id, title);
  return id;
}

export const stampOf = (c: Completion) => `${c.done}|${c.due}|${c.again}`;
/** A repeating task done here whose new completion data may not show yet (`apply` can resolve before the copy
 * `nt.data()` reads has it): what was in its completions before, and when it was done here. */
export type PendingRepeats = Map<TaskId, { at: number; seen: Set<string> }>;

/** Keeps the moments of repeating tasks done here as soon as data shows their new completions. */
export async function settleRepeats(completions: Completion[], pending: PendingRepeats) {
  if (!pending.size) return;
  for (const [id, { at, seen }] of [...pending]) {
    const fresh = completions.filter((c) => c.task_id === id && !c.deleted && !seen.has(stampOf(c)));
    if (Date.now() - at > 60_000) pending.delete(id);
    else if (fresh.length) {
      pending.delete(id);
      const key = repeatKey(fresh.sort((a, b) => b.done.localeCompare(a.done) || b.again - a.again)[0]);
      if (typeof (await nt.storage.get(key)) !== "number") await putStored(key, at);
    }
  }
}

/** Marks the existing task `id` done now: a repeating one moves on, unless it was already done today; an ordinary
 * one is done at this moment. Returns the moment recorded, or null if it could not be done. */
export async function completeTask(id: TaskId, data: Data, pending?: PendingRepeats, onRepeat?: (id: TaskId, at: number, seen: Set<string>) => Promise<void>): Promise<number | null> {
  const t = say(), task = data.tasks.find((item) => item.id === id);
  if (!task) {
    await nt.ui.toast(t.gone);
    return null;
  }
  if (task.status === "done" || task.status === "dropped") {
    await nt.ui.toast(t.alreadyDone);
    return null;
  }
  const at = Date.now(), repeat = !!task.due?.repeat;
  const op: PluginOp = repeat ? { op: "task.update", id, done: true, today: dayOf(at) } : { op: "task.update", id, done: true, done_at: at };
  const item = repeat ? { at, seen: new Set(data.completions.filter((c) => c.task_id === id).map(stampOf)) } : null;
  if (pending && item) pending.set(id, item);
  try {
    await nt.apply([op]);
  } catch (e) {
    if (pending && item && pending.get(id) === item) pending.delete(id);
    await failed(e);
    return null;
  }
  if (repeat && onRepeat && item) await onRepeat(id, at, item.seen);
  return at;
}

/** The key under which a shortcut queues a repeating completion's moment for the background to settle. */
export const PENDING_REPEAT = "pending:";
/** The moment a repeating task was last done on a day, written directly by the shortcut so no background is needed. */
export const DONE_AT = "doneAt:";

/** Keeps a repeating task's completion moment right away: the exact key for the day, plus a queue for the background
 * to settle the precise completion key when it can. A shortcut can close at once without losing the moment. */
export const queueRepeat = async (task: TaskId, at: number, seen: Set<string>) => {
  await putStored(`${DONE_AT}${task}|${dayOf(at)}`, at);
  await putStored(`${PENDING_REPEAT}${task}|${at}`, { at, seen: [...seen] });
};

/** Settles moments queued by shortcuts once the host's data copy shows their new completions. */
export async function flushPendingRepeats() {
  const keys = await nt.storage.keys();
  const queued = keys.filter((k) => k.startsWith(PENDING_REPEAT));
  if (!queued.length) return;
  const items = await Promise.all(queued.map(async (key) => {
    const [task, at] = key.slice(PENDING_REPEAT.length).split("|");
    const raw = await nt.storage.get(key);
    const seen = raw && typeof raw === "object" && !Array.isArray(raw) && Array.isArray(raw.seen)
      ? new Set(raw.seen.filter((s): s is string => typeof s === "string"))
      : new Set<string>();
    return { key, task: task as TaskId, at: Number(at), seen };
  }));
  const pending: PendingRepeats = new Map(items.filter((i) => i.at > 0).map((i) => [i.task, { at: i.at, seen: i.seen }]));
  for (let i = 0; i < 20 && pending.size; i++) {
    const { completions } = await nt.data();
    await settleRepeats(completions, pending);
    if (pending.size) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  for (const item of items) await putStored(item.key, null);
}
