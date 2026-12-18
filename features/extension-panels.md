---
id: extension-panels
title: Extension Panels & Windows
category: Extensions
---

![Fig 1. A plugin's search panel open alongside its toolbar button](extension-panels-1.jpg)

Panel extensions let a Signal K server plugin add a completely new feature to
Freeboard, without waiting on a Freeboard code change to get it. You can pick
and choose which of these tools you want installed on your boat. Each one
adds its own new button to Freeboard's toolbar — for example, a proximity
search for nearby points of interest, or an automatic route planner that
routes around land.

![Fig 2. An auto-routing panel, another example of a panel extension](extension-panels-2.jpg)

**To use one**, tap the grid icon in the top-right corner of the chart to
reveal the toolbar, then tap the plugin's button. If it isn't there, look under
the **…** button at the bottom of the toolbar; you choose which buttons come
first (see *Toolbar Buttons*). Its panel slides in from
the right-hand side of the screen. Tap the button again, or use the panel's
own close button, to put it away. Some plugins show their panel in a floating
window instead — see below.

To keep a plugin's button in sight on a small screen, you can make it the
Action Button in the bottom-right corner — see Action Button.

A plugin can show and hide its buttons as its state changes: a **Stop recording**
button, for example, may appear only while a recording runs. The buttons below close
the gap, and a button that comes back returns to the same place. Hiding a button never
closes the panel or window it opened.

A plugin can draw its button with a picture of its own instead of one of
Freeboard's standard icons. The picture is the same wherever the button
appears: on the toolbar, in the **…** menu, and as the Action Button. It
keeps the plugin's own colors whatever state the button shows. If Freeboard
can't find the picture, the button shows a standard icon instead.

A plugin's button can also show its state, the way Freeboard's own Alarms
button does. It can carry a count badge (shown as 99+ above 99), light up while
something is switched on, turn orange for a warning or red for an alarm, or use
the plugin's own colors. When the button has moved into the **…** menu, the
same state shows there. In night mode the colors dim with the rest of the
screen.

A panel can also narrow down what's shown on the chart — for example,
filtering the waypoints list to just the ones matching your search. When a
panel does this, a large chip appears near the top of the screen describing
the filter. Tap its **×** to clear it and show everything again, or **Make
smaller** (the inward-arrows button) to shrink it and keep the filter on. A
shrunk chip grows again when the panel sets a different filter.

A plugin can also put a single waypoint, route, region or chart on the chart,
or take one off, without changing anything else you have shown. For example,
it can show a waypoint it has just created, or the route it wants you to look
at. The item's tick in its list (Waypoints, Routes, Regions or Charts) changes
as if you had tapped it yourself, so you can untick it the same way. No filter
chip appears, because nothing is being filtered: only your own selection
changes. A plugin can't show or hide individual notes, but it can turn the
Notes layer back on if it needs it.

A plugin can also offer one of its panels as a picture for split view, such as
a radar beside the chart. You choose it from the **Split view** button's menu.
See Split View.

## Floating windows

![Fig 3. A plugin's window floating over the chart](extension-panels-3.jpg)

A plugin can also show its panel in a window that floats over the chart,
instead of in the side panel. That lets you keep something like a depth
sounder or a camera feed on screen while you navigate, and several windows can
be open at once. A window may open from the plugin's toolbar button, or the
plugin may open it by itself.

- **Move** a window by dragging its title bar. Dropped close to an edge of the
  chart, it snaps flush to that edge.
- **Resize** it by dragging any edge or corner.
- **Collapse** it to just its title bar by double-clicking the title, or with
  the **^** button. Do the same again to expand it.
- **See through it**: tap **⋮** and choose an opacity of 100%, 80%, 60% or 40%.
- **Close** it with **✕**. Some plugins show **−** instead. That hides the
  window but leaves the plugin running, so a sounder, for example, keeps
  recording its history. How you bring it back is up to the plugin.

Some windows hide their title bar when it is idle, to give the panel more
room. Point at, or tap, the top-center edge of the window to bring the bar
back.

A **modal** window dims the chart behind it until you dismiss it, with its
**✕** or the Escape key.

A window opens clear of the toolbars. For more room, drag its title bar, or its
right edge, over the right-hand column of buttons; on a phone that adds about
54 px of width. The window snaps flush to the column's edge or to the screen
edge, and stays there when you turn the phone. The buttons beneath it are hidden
until you move or collapse the window. That includes **Web Audio off**, which is
how you turn alarm sounds on. Windows never cover the left-hand column, with the
Alarms button, or alarm messages.

On a narrow screen such as a phone, a window that fits still floats, and you can
move and resize it as usual. A window that needs a minimum width opens over part
of the right-hand column rather than squeezed below it. A window too big for the
screen opens as a sheet along the bottom instead, and a modal one fills the
screen. Turning the phone can switch a window between the two.

Freeboard does not reopen windows after a reload; the plugin reopens them if
it wants to. Some plugins remember where you left a window and how big it was,
and reopen it the same way on that device.

If you haven't installed any plugins that add a panel, the extension toolbar
button doesn't appear — Freeboard looks and works exactly as it always has.
