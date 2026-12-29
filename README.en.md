# Focus Stats

[简体中文](README.md)

Alternate focus and breaks with the Pomodoro Technique: each pomodoro finished adds a 🍅 to the task's row. Type or pick a task in the timer area and mark it done in one tap; below, review each day's focus time and task completions on a timeline and calendar, or use the stopwatch. The running timer stays on its device, while focus and completion records sync.

## How to use

**Starting a timer**
- Once installed, a Focus Stats page is added to the sidebar (in the bottom bar on a phone). It has just two tabs, Stopwatch and Pomodoro, opening on Stopwatch.
- Pick a task and tap Start, or choose "Focus on this" in a task's menu to enter the focus phase of a pomodoro directly.
- A pomodoro focuses for 25 minutes by default, then takes a 5-minute short break, with a 15-minute long break every 4 pomodoros. In a break the tab stays on Pomodoro and the small line under the clock shows Focus / Short break / Long break; tap Skip to return to focus.
- The stopwatch suits study whose length is unknown, such as an online course or a long read: it counts up, can be paused and resumed, keeps running with the page closed, and "Stop and keep" adds the time to today.

**The task box**
- Tapping the task box clears it so you can type a new task or pick an existing one from the dropdown (unfinished, undropped tasks, sorted by due date).
- A typed new task is created on Start and timed right away, or created and marked done at that moment on Done. It is due today and goes into the folder chosen in the settings (the inbox by default).
- Done on an existing task marks it done at once; a repeating task already done today can be done again, and picking it reminds you how many times it was done today.
- Once the timer starts (paused included) its task is fixed; tapping the task box says to end or give it up first. A break not yet started still lets you pick the task for the next focus.
- Done while the timer is going ends the round by the End & record rule first, then marks the task done.

**Notes**
- While a focus or the stopwatch runs, note under the task what the round is for; it is kept on Enter or as you leave the box. In a break, the box edits the round just done.

**End, give up and skip**
- End & record: a focus of a minute or more joins the timeline as an "unfinished" focus piece, adding to focus time but not to pomodoros or 🍅; a stopwatch of a minute or more is added to today. Under a minute asks first and records nothing unless confirmed.
- Give up: once confirmed, leaves nothing behind — no record, no pomodoro, nothing added to today.
- In a break there is only Skip. Switching tabs while timing likewise keeps a minute or more of the focus or stopwatch by the same rules.

**Timeline and stats**
- At the top, the selected day's focus time and tasks done (repeating tasks counted once, dropped ones not counted, 0 when none). The date button on the right opens a month calendar: today by default, only today and earlier selectable, future days greyed out; tap the scrim, Cancel or press Esc to close.
- Below, the day's focuses, stopwatch sessions and task completions are listed from earliest to latest, in one of two styles picked in the settings:
  - Rail (default): one vertical line and a dot per thing, times at left and the task, length/kind pill and note at right.
  - Cards: one card per thing with a Pomodoro / Stopwatch / Focus · unfinished / ✓ done pill, time range and length at top right, and the note in a block of its own.
- Rounds with no task show "No task", and deleted tasks show "Deleted task". Completions without a kept moment come last as "Unknown time"; several for the same task on one day merge into "Unknown time ✓ Done ×N".

**Panel, card and notifications**
- While the timer runs, a line at the top of Next and in the computer's menu bar panel shows it, with pause/resume, and a stopwatch can also end there; it takes no room otherwise.
- The Focus timer widget card shows today's focus time and pomodoro count only, the same on every device, without a running timer. On a phone pick it when adding a Plugin card widget; on a computer find it under Plugin cards in the menu bar panel or desktop widgets.
- You are notified when time is up, even with the page closed, on devices that can notify.
- The running timer is kept on its own device alone; each device can run its own timer. Focus, stopwatch, pomodoro and completion records from ended timers do sync.

**Shortcut: Just finished**
- On Android, long-press NextTodo's icon and drag "Just finished" onto the home screen as its own icon; on computers, right-click the menu bar (tray) icon; on iPhone and iPad, open it from the long-press menu.
- In the small window, picking an existing task first fills its title into the input; press "Done" on the right to actually mark it complete. You can also type a new task and press "Save & complete". Repeating tasks keep their completion moment too, all without opening NextTodo's main screen.
- Afterwards a "Done: <title>" toast appears and the small window closes.

## Settings

Tap Settings beside the page title, or open Focus Stats in NextTodo's Settings → Plugins:

- **Lengths**: minutes for a focus, a short break and a long break.
- **Long break every**: how many pomodoros before a long break.
- **When time's up**: turning on Open the window brings NextTodo's window to the front as a focus or break ends; Mac and Windows computers only, off by default.
- **Timeline style**: Rail (default) or Cards; takes effect when you return to the Focus Stats page.
- **Save new tasks to**: the folder for new tasks typed in the timer, the inbox by default or any existing folder; if the chosen folder is gone, the inbox is used.

## Permissions

- **Read (`read`)**: reads tasks and folders, to pick tasks, save new tasks in the chosen folder, and count the day's completions and focus time.
- **Write (`write`)**: creates tasks in the timer area and marks tasks done.
- **Notify (`notify`)**: notifies you when a focus or break ends.

## FAQ

**Why does the timeline show "Unknown time"?**
NextTodo records only the day a repeating task was done, not the exact moment; the plugin saves the moment separately when it happens — the background keeps it for completions made in NextTodo's own interface, and the page keeps it for completions made on the plugin page. The moment cannot be saved, so the entry shows "Unknown time", when:
- the completion was made in NextTodo's own interface while the plugin's background was not running (plugin not enabled, phone app in the background, etc.);
- it was made on another device or the web, or by the AI/API (the completion event fires only in this device's own interface);
- it is an older completion from before the plugin started keeping moments;
- the record is older than about 400 days and was cleaned up, so a very old day may show "Unknown time" too.

Several completions of one task on a day without moments merge into "Unknown time ✓ Done ×N"; completions taken back are not shown; deleted tasks show "Deleted task".

**Why can a repeating task be done several times a day?**
Each completion writes its own completion record, so the task can be done again the same day. Picking it reminds you how many times it was done today, and each completion joins the timeline.

**Why was a finished focus not recorded?**
A focus or stopwatch under a minute asks first and records nothing unless confirmed. Give up and Skip in a break leave no record either. A confirmed End & record of a minute or more keeps an "unfinished" focus piece that adds to focus time but not to pomodoros.

**Why doesn't another device show the running timer?**
The running timer is saved on its own device only; focus, stopwatch, pomodoro and completion records sync after a timer ends.

**Why don't pomodoros, focus time and tasks done match?**
- Unfinished focus pieces add to focus time only — no pomodoro, no 🍅.
- Stopwatch sessions add to focus time only — no pomodoro.
- Tasks done counts completed tasks once each; breaks are not counted.
- Pomodoros count only fully completed focus rounds.

**Why can't I switch tasks while timing?**
So a running timer doesn't end up on the wrong task. End & record or Give up first, then pick another; a break not yet started lets you pick the task for the next focus directly.

**Why is there no notification or window pop-up?**
The web version cannot notify; on a phone, system notifications must be allowed, and the plugin may pause while the app is in the background. Only Mac and Windows computers support Open the window, and it must be turned on in the settings.

**Why did a new task not go into the folder I wanted?**
Choose the folder in Settings → Save new tasks to; the inbox is the default. If the chosen folder has been deleted, the inbox is used.

Built on the [NextTodo](https://github.com/JunieXD/NextTodo) pomodoro plugin example, made from the [plugin template](https://github.com/JunieXD/nexttodo-plugin-template).
