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
export async function completeTask(id: TaskId, data: Data, pending?: PendingRepeats, onRepeat?: (id: TaskId, at: number) => Promise<void>): Promise<number | null> {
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
  if (repeat && onRepeat) await onRepeat(id, at);
  return at;
}

/** The key under which a shortcut queues a repeating completion's moment for the background to settle. */
export const PENDING_REPEAT = "pending:";

/** Queues a repeating task's completion moment: a shortcut may close before the new completion reaches `nt.data()`. */
export const queueRepeat = (task: TaskId, at: number) => putStored(`${PENDING_REPEAT}${task}|${at}`, at);

/** Settles moments queued by shortcuts, when NextTodo starts again with its background. */
export async function flushPendingRepeats() {
  const keys = await nt.storage.keys();
  const queued = keys.filter((k) => k.startsWith(PENDING_REPEAT));
  if (!queued.length) return;
  const { completions } = await nt.data();
  const written = new Set(keys.filter((k) => k.startsWith("repeat:")));
  for (const key of queued) {
    const [task, at] = key.slice(PENDING_REPEAT.length).split("|");
    const mine = completions.filter((c) => c.task_id === task && !c.deleted).sort((a, b) => a.again - b.again);
    const pending = mine.find((c) => !written.has(repeatKey(c)));
    if (pending && Number(at) > 0) {
      const moment = repeatKey(pending);
      await putStored(moment, Number(at));
      written.add(moment);
    }
    await putStored(key, null);
  }
}
