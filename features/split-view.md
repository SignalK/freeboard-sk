---
id: split-view
title: Split View
category: Display
---

![Fig 1. Split view — the main chart close in, the second chart zoomed out. Arrows mark the divider handle and the Split view button](split-view-1.jpg)

See the water right around you and the bigger picture at the same time, or compare two
charts of the same place. Split view divides the chart area into two charts, each with its
own pan and zoom. A typical setup is the main chart zoomed in and following the boat, with
the second chart zoomed out and north-up as an overview. You can also give each side
different charts, and sync the two so they move as one.

## Turning it on

![Fig 2. Enable split view, in Settings → Display](split-view-2.jpg)

Tick **Enable split view** in **Settings → Display** (it's off by default). That adds a
**Split view** button to the right-hand toolbar. Press it to open the second chart, and
press it again to close it. If a plugin offers a picture for split view, the button opens
a menu instead (see below).

## The second chart

The second chart sits beside the main one, or below it when the screen is taller than it
is wide, such as a tablet held upright. You can put it on the other side instead (see
*Swapping sides*). It shows everything the main chart shows: charts, routes, waypoints,
notes, regions, tracks, AIS targets, weather, radar, and the map layers extensions add.
You can choose other charts for it (see *Different charts on each side*). A dashed box on
it outlines the area the main chart is showing, so you can see where your close-up view
sits in the overview.

The main chart stays where it was and works exactly as before.

## A radar or camera picture instead

![Fig 3. The radar picture from the MaYaRa radar plugin beside the chart](split-view-3.jpg)

A plugin can offer a picture to show in place of the second chart: a radar, a camera, a
sonar. That gives you the chart and the radar side by side, as on a chartplotter's split
screen. The MaYaRa radar plugin, for example, offers its radar picture as **Radar**.

![Fig 4. The Split view button's menu, with the radar picture offered](split-view-4.jpg)

When a plugin offers one, the **Split view** button opens a menu:

- **Second chart**: the overview chart described above.
- Each offered picture, by name.
- **Swap sides** and **Close split view**, while it is open, and **Sync charts** when the
  second pane is a chart.

The picture runs as it does on its own page, with its own controls, such as the radar's
range, gain and power. Its buttons along the edge stay clear of Freeboard's toolbars. The
divider resizes it the same way as a second chart. The map buttons act on the main chart
while a picture is shown.

The picture is loaded only while it's on screen. Switching to the second chart or closing
the split unloads it. Each device remembers your choice and shows the same picture the
next time split view opens. If the plugin stops offering it, for example because the
plugin is turned off, the second chart shows instead until it comes back.

## Which chart the buttons control

Tap or drag a chart to make it the **active** chart, marked by a blue outline. The map
buttons (North Up / Heading Up, Center & Follow Vessel, and Zoom) act on the active
chart, and so do the keyboard and the Center actions in the resource lists. Each chart
can follow the boat, or not, at its own zoom and orientation. The status bar (position,
zoom and, if you've turned it on, the bearing, distance and ETA to the cursor) sits along
the bottom of the active chart, and moves when you switch charts. Its zoom readout shows
the active chart's zoom.

Center from a list zooms the active chart in just far enough to show the item.

## Different charts on each side

![Fig 5. The chart list set to the right side, with the Match left side button under its title](split-view-5.jpg)

Each side can show its own charts, such as a satellite image beside a vector chart. Tap
the side you want to change, open the **Chart List**, and tick the charts you want there.
The list's title tells you which side it's changing: **Charts - left side** or **Charts -
right side**, or **top** and **bottom** when the charts are stacked.

The second chart shows the main chart's charts until you change them there. After that it
keeps its own selection, whatever you change on the main chart. To go back, tap the second
chart and press **Match left side** under the list's title. The button names the side the
main chart is on.

Only the choice of charts is separate. Chart order, opacity, image adjustment, minimum
zoom and the Time control apply to both sides. Plugin layers are the same on both, too.

## Syncing the charts

![Fig 6. Two different charts synced on the same place. The link button on the divider is dark while sync is on](split-view-6.jpg)

To look at the same place on both charts, tap the round link button on the divider, next
to the ⇄ button. Pan, zoom or rotate either chart and the other moves with it, including
when the chart follows the boat or turns heading-up. Tap the button again and the second
chart goes back to the view it had before.

While the charts are synced, the map buttons move both of them, and the dashed box is
hidden. The blue outline and the status bar stay on the main chart. You can still tap the
second chart to choose its charts; the chart list's title tells you which side you're
changing.

## Working on the second chart

Tap a feature on the second chart and its popover opens there. Right-click or long-press
opens the chart menu for that spot. A few things always happen on the main chart:

- **Modify** moves the main chart to the feature and edits it there.
- Drawing, measuring and box selection take taps on the main chart only, so starting one
  makes the main chart active.
- Extensions that read or move the chart work with the main chart.

The position readout follows the pointer over either chart.

## Resizing

Drag the handle on the divider to change how the space is shared; both charts resize as
you drag. The divider moves between roughly a third and two thirds of the space. From the
keyboard, Tab to the divider and use the arrow keys, or Home and End to jump to either
end.

Each device remembers whether split view is open, where the divider is, which side the
second pane is on, and how the second chart was set up: its view, Follow, orientation, its
own charts, and whether it's synced.

## Swapping sides

The second pane, a chart or a plugin's picture, can go on either side of the main chart.
Tap the round ⇄ button on the divider, just below the handle, to swap them: the second
pane moves to the left of the main chart, or above it when the panes are stacked. Tap it
again to swap back. The button does nothing while you're dragging the divider, so a drag
never turns into a swap. When a plugin offers a picture, **Swap sides** is also in the
**Split view** button's menu.

The zoom buttons and the north arrow stay with the main chart, whichever side it's on.

## In kiosk mode

Split view stays on screen in kiosk mode, as you left it, which suits a fixed helm
display with the chart beside the radar. Set it up first: the second chart or a
plugin's picture, the side it's on, sync, and the divider where you want it. Then
turn on kiosk mode. The **Split view** button goes with the rest of the toolbar,
and the ⇄ and link buttons leave the divider, but you can still drag the divider.
To change or close the split, leave kiosk mode. If split view was closed, kiosk
mode shows the chart alone.

## Things to know

- Labels, AIS course lines, range-ring spacing, weather grids and data overlays' zoom
  fading follow the **main** chart's zoom on both charts.
- Notes are loaded around the main chart only, so notes well outside it don't appear on
  a zoomed-out second chart.
- An extension's image overlay covers the main chart's area only.
- MapStyle hillshading isn't shown on the second chart.
- The dashed box catches up when you finish dragging the divider, not during the drag.
- On a phone held upright, the main chart's toolbar buttons can sit over the second chart.
- A second chart takes about as much work to draw as a chart on its own, and a zoomed-out
  one full of AIS targets takes more. Syncing adds to that, because both charts redraw as
  you pan and zoom. On a slower device, such as a Raspberry Pi or an older tablet, turn off
  sync, zoom the second chart in, or close the split if the display gets sluggish.
