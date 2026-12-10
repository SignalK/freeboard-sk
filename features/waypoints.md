---
id: waypoints
title: Waypoints
category: Waypoints
---

A waypoint marks a position you want to come back to or steer for — a harbour
entrance, a good fishing spot, a mark read off a paper chart. Waypoints are saved
on your Signal K server, so every display aboard shows the same ones.

## Adding a waypoint

- **Drop Waypoint**, in the edit menu (pencil icon): tap the chart where you
  want it.
- **Add Waypoint here**: right-click or long-press the chart.
- **Add Waypoint at Vessel**, in the edit menu or the vessel's popover, or the
  action button set to **Waypoint at vessel** (see *Action Button*): at the
  boat's current position.

Each opens **New Waypoint**, with a name filled in that you can change.

## The waypoint dialog

The same dialog is used to add a waypoint and to change one: its **Name**
(required), a **Description**, its **Position**, its **Template** and its
**Icon**.

![Fig 1. The New Waypoint dialog with the Position box open](waypoints-1.jpg)

**The position** is in a box at the top of the dialog. It starts closed, with the
current position in its header. Open it to type a position, in the notation you
have in front of you. Pick it with the chips above the fields:

- **Latitude / Longitude** — decimal degrees, e.g. *47.6375°*
- **DD° MM.MMM'** — degrees and decimal minutes, e.g. *47° 38.250'*
- **DD° MM' SS.SS"** — degrees, minutes and seconds, e.g. *47° 38' 15"*
- **UTM** — zone, N/S, easting and northing in metres

The dialog opens on the format closest to your **Settings → Units → Position
display format**. Each field shows an example. As you type, the ° and ′ marks are
filled in for you. You can also type a hemisphere letter or a minus sign, and a
comma works as the decimal separator. Pick N/S and E/W beside the fields.

To copy in a position from somewhere else, use **Paste from clipboard**, under the
chips. It fills in both fields and the hemispheres, in whichever format you've
chosen. (It appears only where the browser lets Freeboard read the clipboard: over
HTTPS or on `localhost`.) Pasting a whole position into the Latitude or Longitude
field works on any connection, and fills both. UTM covers 80°S to 84°N only; for a
position outside that, the dialog asks you to use another format.

Whatever you enter is saved as ordinary latitude and longitude. Switching format
only changes how the position is shown, so it never moves the waypoint. **SAVE**
stays greyed out until the name and the position are both valid.

**The template** says what kind of waypoint this is. Freeboard's own types are
listed with *(legacy)* after them: Waypoint, Pseudo AtoN, Sightings, Alarms, Start
Boat and Start Pin. New waypoints start on *Waypoint (legacy)*. Templates from a
plugin on your server add a **Details** section with fields of their own (see
*Structured Waypoints*).

**The icon** is the symbol drawn on the chart. The template decides which icons you
can choose. Where the template allows any symbol, **Show all symbols** adds every
symbol your symbol providers offer (see *Custom Map Symbols*).

A waypoint your server marks as read-only shows its details but can't be
changed.

## On the chart

Tap a waypoint to see its details: its name, position and description and, for a
structured waypoint, its fields. They open in one of two places, whichever you
prefer:

- **The Waypoint Details pop-up**, in the middle of the screen. It's larger, so
  it suits waypoints with long descriptions.
- **The info panel**, at the side of the chart, which keeps more of the chart in
  view.

Choose between them with **Prefer Info-Panel** in **Settings → Display**. On a
narrow screen, such as a phone held upright, details always open in the pop-up.

**Single Click for Waypoint Details**, in **Settings → Resources → Waypoints**,
sets what a tap does first. When it's on, a tap opens the details straight away.
When it's off, a tap first shows a small pop-up with the waypoint's position and
actions, and **Info** there opens the details. Single click on suits the details
pop-up, and single click off suits the info panel, but any combination works.
Notes have the same option (see *Notes*).

From the details:

- **Move** lets you drag it to a new position. If you're navigating to it, your
  destination moves with it.
- **Go To** makes it your destination; while you're heading there, **Stop**
  stops navigating.
- **Notes**, **Edit** and **Delete**. A number with **Notes** is how many notes the
  waypoint has. A read-only waypoint has no Edit.

If a waypoint provider on your server puts pictures in its waypoints'
descriptions, tap one to see it enlarged, as large as the screen allows. Tap the
picture, its ✕, or anywhere outside it to close it. A picture that is also a link
opens the link instead. Pictures from providers in notes, routes and regions
enlarge the same way.

Actions that add-ons put on a waypoint are on right-click or long-press.

Routes can be drawn through your waypoints (see *Route Planning*), and waypoints
can be exported to a GPX file (see *Export to GPX*).

## The Waypoints list

Open **Resources → Waypoints** for your waypoints. Each row shows the waypoint's
icon, the same one the chart draws, and, for a structured waypoint, a summary
line. Each has buttons to show its notes, navigate to it (or stop), center the
chart on it, add it to a resource group, open its details, and delete it. Deleting
a waypoint asks first, and offers to delete the notes attached to it as well. A
waypoint can be part of a route, so take care.

A number on a row's notes button is how many notes that waypoint has. The numbers
appear a couple of seconds after the list stops moving.

**Which waypoints are on the chart** is set by **Include**:

- **All waypoints** (the default): every waypoint shows as soon as it loads.
  Untick one to hide it for this session; it comes back when the app is reloaded.
- **Only checked**: only the waypoints you tick are shown, plus any an add-on asked
  to show.

Changing Include starts over: *Only checked* begins with nothing ticked, and *All
waypoints* shows everything again. Your destination, and the waypoints of a route
on the chart, are always shown.

**Filter** narrows the list. Type in the box to filter by name, or use **Add
condition** to search by distance from the boat, by template, and by a template's
fields (see *Structured Waypoints*). Each condition shows as a chip in the box: tap
a chip to change it, or its ✕ to remove it. While a filter is on, the box says how
many waypoints match. **Check all** and **Clear all** then tick or untick just the
listed waypoints and leave the rest alone.

The filter applies to the chart as well: it shows only the waypoints the list
does. A large chip at the top of the chart says what's filtered, for example
*Waypoints: Marina, Diesel: yes*, so you don't forget that waypoints are hidden.
**Make smaller** (the inward-arrows button beside **×**) shrinks it to a compact
chip and leaves the filter on; it grows again when you change the filter. Its
**×** clears the filter. Closing the list keeps the filter on, and the chip is how
you turn it off. The filter lasts until the app is reloaded. Clearing it brings
back every waypoint that Include shows.

## Large waypoint sources

Your own waypoints are always loaded in full. A plugin that serves thousands of
waypoints is loaded by area instead. Its waypoints appear around wherever the
chart is, and more load as you move it. Zoomed out beyond **Large Source Zoom
Level**, nothing more loads, and what is already loaded stays. While any source is
loaded this way, the Waypoints list says *Waypoints loaded so far*, and a filter
searches only those.

**Settings → Resources → Waypoints** lists each waypoint source with how it is
loaded. For each one you can choose **Load in full** or **Load by area** in place
of **Automatic**.
