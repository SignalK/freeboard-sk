---
id: autopilot-console
title: Autopilot Console
category: Autopilot
---

![Fig 1. The autopilot console, with the target heading, state and mode](autopilot-console-1.jpg)

The autopilot console lets you command your autopilot from the chart: engage
and disengage it, change its mode, nudge the target heading and dodge an
obstacle. It works through the Signal K Autopilot API, so it drives whichever
autopilot your server's autopilot plugin controls.

**What it needs.** The Signal K server must offer the Autopilot API, and an
autopilot plugin must report a pilot. The Autopilot button appears only once
it does. If the pilot goes off-line while the console is open, its controls
are greyed out.

**Opening it.** The **Autopilot** button on the right-hand toolbar opens the
console, and pressing it again closes it. So does the ✕ at the top of the
console. The button lights up while the autopilot is engaged. Drag the console
to move it out of the way. To keep it in the bottom-right
corner instead, set **Settings → Display → Action Button** to
**Autopilot Console** (see *Action Button*).

**Reading it.** The top of the console names the pilot. The display below shows
the **Target** heading in degrees, with the pilot's state (for example
*standby* or *auto*) and its mode (for example *compass* or *wind*).

**The controls.**

- **Engage** — a switch that engages and disengages the pilot. A pilot that
  reports more than two states shows a button with the current state instead;
  tap it to pick another state from the list. The button changes color while
  the pilot is engaged.
- **Mode** — opens the list of modes the pilot offers, with the current one
  ticked. It is hidden when the pilot reports no modes.
- **−10, −1, +1, +10** — move the target heading by that many degrees.
- **Dodge** — shown when the pilot can dodge. Press it to start dodging: it
  lights up, and the four buttons become **<<**, **<**, **>** and **>>**,
  which steer 10° or 1° to port or starboard. Press **Dodge** again to stop
  dodging.

**From the course data panel.** While you follow a route or head to a waypoint,
the autopilot button in the course data panel engages and disengages the pilot
directly, without opening the console.

**Turning the console off.** A plotter extension plugin can provide its own
autopilot control. To use it in place of the built-in console, un-check
**Settings → Display → Enable autopilot console** (on by default). Then:

- the Autopilot button leaves the right-hand toolbar, and **Autopilot
  Console** leaves the Action Button choices;
- the console closes if it is open;
- an Action Button set to the Autopilot Console goes back to **Waypoint at
  vessel**, so you can choose the plugin's button there instead.

The engage button in the course data panel stays.
