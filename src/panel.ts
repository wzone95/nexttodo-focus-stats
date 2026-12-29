// At the top of 接下来: the timer while it is going, nothing otherwise.
import "./panel.css";
import type { TaskId } from "@nexttodo/plugin";
import { say } from "./text";
import { clock, going, later, running, state } from "./store";
import { pause, reset, run, start } from "./timer";

const $ = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const now = $("#now"), mode = $("#mode"), clockText = $("#clock"), task = $("#task"), toggle = $("#toggle"), end = $("#end");

/** The task the timer is on, while it is there to open: one deleted meanwhile can't be. */
let opens: TaskId | null = null;

const tick = () => {
  const next = clock();
  if (clockText.textContent !== next) clockText.textContent = next;
};

async function draw() {
  now.hidden = !going();
  if (now.hidden) return;
  const t = say(), { timer } = state;
  mode.textContent = t[timer.mode];
  tick();
  toggle.textContent = running() ? t.pause : t.resume;
  end.hidden = timer.mode !== "watch";
  end.textContent = t.endRound;
  const { tasks } = await nt.data();
  const on = tasks.find((item) => item.id === timer.task);
  opens = on?.id ?? null;
  task.textContent = on?.title ?? "";
  task.toggleAttribute("data-opens", !!on);
}

toggle.addEventListener("click", () => void (running() ? pause() : start()).catch(later));
end.addEventListener("click", () => void reset().catch(later));
task.addEventListener("click", () => opens && void nt.ui.open(opens).catch(later));

void run(draw, tick).catch(later);
