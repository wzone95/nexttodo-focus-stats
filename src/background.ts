// The timer while no page of it is open: ends the time that ran out, keeps this device's notification and the card
// up to date, and handles the card's buttons. Keeps the moment each repeating task is done at, for the timeline.
import type { Task } from "@nexttodo/plugin";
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

let next: ReturnType<typeof setTimeout> | undefined;

async function tend() {
  clearTimeout(next);
  try {
    await inTurn(keepUp);
    await inTurn(flushPendingRepeats);
  } finally {
    next = setTimeout(() => void tend().catch(later), Math.min(60_000, endsIn()));
  }
}

/** Forgets the moments of completions older than 400 days, so `nt.storage` stays far under its limit. */
async function pruneRepeats(keys: string[]) {
  const cutoff = dayOf(Date.now() - 400 * 86_400_000);
  for (const k of keys) {
    if (!k.startsWith("repeat:")) continue;
    const done = k.split("|")[1];
    if (done && done < cutoff) await putStored(k, null);
  }
}

/** A repeating task done once more, `task` as NextTodo hands it over on the device that did it: kept as the moment it
 * was done, `task.updated_at`, under its completion's key `repeat:<task id>|<done>|<due>|<again>`, for the timeline. */
async function rememberDone(task: Task) {
  const done = task.completions?.last;
  if (task.done_at !== null || !done) return;
  const at = task.updated_at || Date.now();
  const { completions } = await nt.data();
  const mine = completions.filter((c) => c.task_id === task.id && c.done === done && !c.deleted).sort((a, b) => a.again - b.again);
  const keys = new Set(await nt.storage.keys()), times = new Map<string, number>();
  for (const c of mine) {
    const key = repeatKey(c);
    if (!keys.has(key)) continue;
    const kept = await nt.storage.get(key);
    if (typeof kept === "number") times.set(key, kept);
  }
  const pending = mine.find((c) => !times.has(repeatKey(c))) ?? [...mine].sort((a, b) => (times.get(repeatKey(a)) ?? Infinity) - (times.get(repeatKey(b)) ?? Infinity))[0];
  if (pending && at > (times.get(repeatKey(pending)) ?? -Infinity)) await putStored(repeatKey(pending), at);
  await pruneRepeats(await nt.storage.keys());
}

void tend().catch(later);
void inTurn(async () => pruneRepeats(await nt.storage.keys()));
nt.on("task.completed", (task) => inTurn(() => rememberDone(task)));
nt.on("card.action", ({ action }) => inTurn(() => tapped(action)));
nt.on("card.refresh", () => void tend().catch(later));
