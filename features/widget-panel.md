---
id: widget-panel
title: Widget Panel
category: Extensions
---

![Fig 1. The widget panel open beside the chart, with a Tide Data widget on the first of two pages](widget-panel-1.jpg)

The widget panel is a side panel of widget pages, for readings you want now
and then rather than on the chart all the time: tank levels, fuel, battery
banks, the next tide. It holds the same widgets you can place on the chart
(see Screen Widgets), so you need a Signal K server plugin that provides
widgets, such as
[signalk-basic-tide-widgets](https://www.npmjs.com/package/signalk-basic-tide-widgets).

The widget panel replaces the old Instrument Panel. Its **Widgets** button,
at the top of the right-hand toolbar, has the old Instruments button's icon.
If you used the Instrument Panel to show a webapp such as KIP, the Freeboard
Companion Apps plugin (in the App Store) shows any webapp in the side panel
or in a floating window.

**To open it**, tap the **Widgets** button. The panel slides in from the
right, in the same place as a plugin's panel. Only one of them is open at a
time: opening a plugin's panel closes the widget panel, and the other way
round. Tap **Widgets** again, or the panel's close button, to put it away.

**Pages.** At the top of the panel, **‹** and **›** step through the pages
and the dots jump to one. Below them is the page's title, *Page 1* until you
name it. There is always one blank page at the end, so you never need to add
a page: put a widget on the blank page and a new blank page appears after it.
A page you empty is removed.

**To name a page or change its columns**, tap the gear beside its title. A
page has 2, 3 (the default) or 4 columns. Only the counts that still fit
every widget on the page are offered. A page as tall as the panel scrolls
when a widget sits below the bottom edge.

**To add a widget**, press and hold an empty space on a page for about a
second and a half (or right-click it with a mouse). The same list of widgets
as on the chart appears; choose one and it is placed there. A widget looks
the same in the panel as on the chart.

**To change, move or remove a widget**, press and hold the widget, or tap
the gear beside the page title and then **Edit widget**. Either way the
widget's dialog opens: its settings if it has any, **Remove widget** and
**Move**. Not every widget opens its dialog on a press and hold, but
**Edit widget** works for all of them. After you tap it, every widget on
the page is outlined and a bar across the bottom says *Tap the widget to
edit*: tap one, or **Cancel**. The button is greyed out on a page without
widgets.

Choose **Move** and the spaces
it fits are highlighted, with a bar across the bottom of the panel: *Drag
the widget, or tap where it should go*. Drag it onto a highlighted space, or
tap one, and it moves there with its settings intact. To move it to another
page, step to that page while the bar is showing and tap a highlighted space
there. If the widget is too big for that page, the bar says so. Tap the
widget itself, or **Cancel**, to leave it where it was. Closing the panel
also cancels the move.

A widget can't be moved between the chart and the panel, and the chart's
**Show on** screen-size choice doesn't apply in the panel.

**Saved with your settings, not in layouts.** The panel's pages and widgets
are kept with your Freeboard settings, so every screen you sign in on shows
the same panel. Layouts (see Screen Widgets) cover only the widgets on the
chart: switching layouts doesn't change the panel.

The widgets on the page you're looking at are the only ones running. The
rest start again when you turn to their page, and all of them stop when you
close the panel. For a reading you want watched all the time, put the widget
on the chart instead.

**To hide the Widgets button**, uncheck Settings → Display → **Enable widget
panel**. It is on by default.

If you haven't installed any plugins that provide widgets, the panel says
*No installed extension provides widgets*.
