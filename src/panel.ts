// At the top of 接下来: the timer while it is going, nothing otherwise.
import "./panel.css";
import { say } from "./text";
import { clock, going, later, running, state } from "./store";
import { pause, reset, run, start } from "./timer";

const $ = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const now = $("#now"), mode = $("#mode"), clockText = $("#clock"), task = $("#task"), toggle = $("#toggle"), end = $("#end");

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
  task.textContent = tasks.find((item) => item.id === timer.task)?.title ?? "";
}

// Clicking anywhere on the panel but its buttons goes straight to the plugin page, without touching any task.
now.addEventListener("click", (e) => {
  if (!(e.target as Element).closest("#actions")) void nt.ui.go("page", { id: "timer" }).catch(later);
});
toggle.addEventListener("click", () => void (running() ? pause() : start()).catch(later));
end.addEventListener("click", () => void reset().catch(later));

void run(draw, tick).catch(later);
