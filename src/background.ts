// The timer while no page of it is open: ends the time that ran out, keeps this device's notification and the card
// up to date, and handles the card's buttons. Keeps the moment each repeating task is done at, for the timeline.
import type { Completion, Task } from "@nexttodo/plugin";
import { flushPendingRepeats } from "./complete";
import { dayOf, later, putStored, repeatKey } from "./store";
import { endsIn, keepUp, tapped } from "./timer";

let last: Promise<unknown> = Promise.resolve();

/** One after another, each by the timer as the one before left it. */
function inTurn(f: () => Promise<void>) {
  const done = last.then(f).catch(later);
  last = done.catch(() => undefined);
  return done;
}

let next: ReturnType<typeof setTimeout> | undefined, caughtUp = false;

async function tend() {
  clearTimeout(next);
  try {
    await inTurn(keepUp);
    if (!caughtUp) {
      caughtUp = true;
      await inTurn(catchUpCompletions);
    }
    await inTurn(flushPendingRepeats);
  } finally {
    next = setTimeout(() => void tend().catch(later), Math.min(60_000, endsIn()));
  }
}

/** Forgets the moments of completions older than 400 days, so `nt.storage` stays far under its limit. */
async function pruneRepeats(keys: string[]) {
  const cutoff = dayOf(Date.now() - 400 * 86_400_000);
  for (const k of keys) {
    if (!k.startsWith("repeat:") && !k.startsWith("doneAt:")) continue;
    const done = k.split("|")[1];
    if (done && done < cutoff) await putStored(k, null);
  }
}

/** A repeating task done once more: `task.updated_at` is the moment it was changed last, which for a completion
 * made while this background wasn't running (NextTodo's desktop widget, say) is the closest thing to when it was
 * done. Keeps it under the completion's key `repeat:<task id>|<done>|<due>|<again>`, for the timeline. */
async function rememberDone(task: Task, completions: Completion[], keys: Set<string>) {
  const done = task.completions?.last;
  if (task.done_at !== null || !done) return;
  const at = task.updated_at || Date.now();
  // The newest completion on that day is this one; never put its moment on an earlier completion.
  const newest = completions.filter((c) => c.task_id === task.id && c.done === done && !c.deleted).sort((a, b) => b.again - a.again)[0];
  if (!newest) return;
  const key = repeatKey(newest);
  if (keys.has(key) && typeof (await nt.storage.get(key)) === "number") return;
  await putStored(key, at);
  keys.add(key);
}

/** NextTodo's widget can complete a repeating task while its main app and this background aren't running. When the
 * background comes up, recover the moment of recent completions from `task.updated_at` when it falls on the
 * completion's day, so the timeline doesn't show "Unknown time". */
async function catchUpCompletions() {
  const [data, stored] = await Promise.all([nt.data(), nt.storage.keys()]);
  const keys = new Set(stored), cutoff = dayOf(Date.now() - 7 * 86_400_000);
  for (const task of data.tasks) {
    const done = task.completions?.last;
    if (task.done_at !== null || !done || done < cutoff) continue;
    if (dayOf(task.updated_at) !== done) continue;
    await rememberDone(task, data.completions, keys);
  }
  await pruneRepeats([...keys]);
}

void tend().catch(later);
void inTurn(async () => pruneRepeats(await nt.storage.keys()));
nt.on("task.completed", (task) => inTurn(async () => {
  const [data, stored] = await Promise.all([nt.data(), nt.storage.keys()]);
  const keys = new Set(stored);
  await rememberDone(task, data.completions, keys);
  await pruneRepeats([...keys]);
}));
nt.on("changed", ({ tasks }) => { if (tasks.length) { caughtUp = false; void tend().catch(later); } });
nt.on("card.action", ({ action }) => inTurn(() => tapped(action)));
nt.on("card.refresh", () => void tend().catch(later));
