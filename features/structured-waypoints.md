---
id: structured-waypoints
title: Structured Waypoints
category: Waypoints
---

![Fig 1. A new waypoint using a Dive site template, with its own fields](structured-waypoints-1.jpg)

A structured waypoint is a waypoint that follows a **template**: a kind of place,
such as a *Marina*, an *Anchorage* or a *Dive site*, with fields of its own. A
marina's fuel, approach depth and VHF channel are stored as data instead of being
written into its description. Freeboard can then lay them out clearly, show them
in your own units, and let you filter on them: *marinas with diesel and at least
8 ft of water*.

## Where templates come from

Templates are supplied by plugins on your Signal K server. Freeboard reads them;
it doesn't define them.

- **Your own templates.** Install **Waypoint Template Manager** from the App
  Store, then open it from the server's **Webapps** page. There you define each
  kind of waypoint: its fields, the icons it may use, and how it is displayed.
- **A data provider's templates.** A plugin that serves waypoints from another
  source, such as marinas and anchorages from a cruising guide, brings templates
  that describe its data. These are filled in by the provider, so they aren't
  offered when you add a waypoint of your own. You still see their fields, and you
  can filter by them.

Without any template plugin, Freeboard offers its own waypoint types, marked
*(legacy)*, and nothing changes.

## Creating a structured waypoint

Add a waypoint as usual (see *Waypoints*), then pick a template under
**Template** in the waypoint dialog. A **Details** section appears with that
template's fields:

- text, or a choice from a list
- yes/no checkboxes
- numbers in your own units: a depth is entered in feet or metres, whichever you
  use (see *Unit Preferences*)
- dates and times, entered with your browser's date picker, in local time

The template also decides the **Icon**: any symbol, a short list to choose from,
or one fixed icon. It also decides whether a description is asked for. A field the
template marks as required must be filled in before **SAVE** is enabled.

To change a waypoint's template, open the waypoint for editing and pick another.

## How they look

- **The Waypoints list** shows a summary line under the name, for example
  *Marina · Diesel · 6.9 ft*.
- **The waypoint's details** (the info panel, or the **Waypoint Details** dialog on
  a phone) show the template's name and each filled-in field with its label. A
  **Source** row tells you where the waypoint came from, so you can tell your own
  waypoints from a plugin's.
- **Views.** A template can carry its own layout: a detail view, for example a
  marina's rating, a contact and facilities table, its notes and a link to its
  web page, and the summary line used in the list. Freeboard uses those layouts
  where the template has them.
- **On the chart**, with *Single Click for Waypoint Details* turned off, the
  pop-up shows the same summary line under the name.

Numbers follow your unit settings everywhere, and change straight away if you
change units. Dates show in your own local format.

## Filtering by template and field

![Fig 2. Filtering marinas by template, distance and approach depth](structured-waypoints-2.jpg)

In the Waypoints list, **Add condition** lets you filter by template and by the
template's fields. For example, choose **Marina**, set *Fuel* to *diesel* and
*Minimum depth* to *at least 6 ft*. Chips such as *Marina*, *Fuel: diesel* and
*Minimum depth ≥ 6 ft* appear in the Filter box, and both the list and the chart
show only the marinas that match.

Leave a field blank to accept any value. Text fields match what they contain, and
numbers take an *At least* and an *At most*. How the Filter box works in full is in
*Waypoints*.

## Templates that replace a built-in type

A template can take the place of one of Freeboard's own types, for example to add
fields to every plain waypoint or to draw a different symbol for a whale sighting.
Every waypoint of that type then uses the template. Its fields are always optional,
because waypoints of that type already exist without them.

A waypoint's template and fields travel with it when you export it to a GPX file
and import it again (see *Export to GPX*).
