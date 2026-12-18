---
id: toolbar-overflow
title: Toolbar Buttons
category: Display
---

![Fig 1. The left and right-hand toolbars, with the right-hand toolbar's … menu open](toolbar-overflow-1.jpg)

The toolbars are the two columns of round buttons at the sides of the chart. They hold the
things you do again and again while underway, so each is one tap away instead of inside a
menu or a settings screen.

- **The left toolbar** holds Freeboard's main controls: Alarms, the Resources menu
  (charts, routes, waypoints and so on), Draw, North Up or Heading Up, Center & Follow
  Vessel, More actions and Person Overboard.
- **The right-hand toolbar** holds quick actions and optional extras, such as Widgets,
  Fullscreen, Constrain map zoom, Split view, Autopilot and Radar. Extension plugins add
  their buttons here too. You choose the order of these buttons, and which ones show.

A button lights up while the thing it controls is switched on. Some buttons appear only
when there's a use for them: Radar needs a radar, for example, and Split view has to be
turned on in **Settings → Display**.

## Showing and hiding the toolbars

The grid button in the top-right corner, above the right-hand toolbar, hides both
toolbars to leave more of the chart in view. Tap it again to bring them back. Freeboard
remembers your choice.

The grid button itself, the main menu button in the top-left corner and the Action Button
in the bottom-right corner all stay on screen. The Alarms button goes with the left
toolbar, but alarms still appear on the chart. The toolbar's Person Overboard button goes
too; to keep one in sight, make it the Action Button (see *Action Button*).

## Buttons from extension plugins

A plotter extension plugin can add its own buttons to the right-hand toolbar, to open its
panel or window or to run one of its commands. They work like Freeboard's own: you can
move them, keep them in the menu, or make one the Action Button. A plugin can also show a
count or a warning color on its button, or hide the button while it isn't needed. See
*Extension Panels & Windows*.

## Arranging the right-hand toolbar

Under **Settings → Display → Right toolbar** you choose the order of the buttons, and
which ones are on the toolbar at all.

- **Change the order:** drag a button's row by its handle, or use its up and down arrows.
  On a phone the arrows take the place of the handle.
- **Keep a button in the menu:** un-check it. It then always sits in the toolbar's **…**
  menu, even when there's room on the toolbar. Use this to clear away buttons you rarely
  need; each is still only a tap further away. Check it again to bring it back.
- **Default order** puts every button back where it started.

The list includes the buttons of the extension plugins that are running. A plugin's button
you've never arranged appears in its usual place, after Freeboard's own. The Web Audio
warning isn't in the list, because it always stays on the toolbar. Your arrangement is
saved with your other settings, so it follows you to any screen where you sign in.

The left toolbar's order is fixed, so Alarms and Person Overboard are always where the crew
expect them.

## The … menu

![Fig 2. A phone held sideways: the left toolbar's hidden buttons at the top of More actions](toolbar-overflow-2.jpg)

Buttons that aren't on a toolbar are in its menu, so you can always reach them:

- **Right-hand toolbar:** a **…** button appears at the bottom of the toolbar whenever you
  keep a button in the menu, or when there isn't room for them all.
- **Left toolbar:** the **More actions** button is always there. When there isn't room for
  every button, it moves down the toolbar and lists the ones that didn't fit at the top of
  its menu, above its usual items.

Each entry shows the button's icon and name, and choosing it does exactly what the button
does. Layers and Draw open their own menus alongside. Tap anywhere else, or tap **…**
again, to close the menu.

When a button in the menu is switched on, carries a count, or shows a warning — radar on,
Heading Up, Follow Vessel, alarms, or a plugin's button turned orange or red — the **…**
or **More actions** button shows a small dot. In the menu, a switched-on button's icon is
highlighted, a warning colors its icon, and a count follows its name, for example
"Alarms (3)".

## Fitting the screen

The toolbars always fit the screen, and no button is ever pushed off its edge. On a phone
turned sideways, on a small Raspberry Pi screen, or when plugins have added a lot of
buttons, each toolbar shows as many as fit and moves the rest into its menu.

The buttons at the bottom of a toolbar are the first to move. On the right-hand toolbar,
put the ones you use most at the top of the list in Settings and they stay in sight
longest. On the left, Alarms is the last to go, and Person Overboard never moves into the
menu.

## Things to know

- The toolbars rearrange as soon as the window changes size, such as when you rotate a
  tablet.
- The right-hand toolbar stops above the Action Button in the bottom-right corner,
  including when screen widgets push that button up.
- A button you choose as the Action Button leaves its toolbar, so it never appears twice.
- While you're drawing or measuring, **More actions** still opens if it holds a button you
  can use, but its usual items wait until you finish.
- In kiosk mode there are no toolbars, and no grid button to bring them back.
