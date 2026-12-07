---
id: custom-map-symbols
title: Custom Map Symbols
category: Charts
---

![Fig 1. A custom route start marker and a custom anchorage icon shown on the chart](custom-map-symbols-1.jpg)

Freeboard normally marks notes, waypoints, your boat, AIS traffic, aids to
navigation, and route points with its own built-in icons. If you'd rather use
your own artwork — a personal marker for a favorite dive site, a custom boat
icon for your own vessel, a branded buoy — you can, once you install a
**symbol provider** app on your Signal K server. Freeboard picks up whatever
icons the provider offers and uses them automatically — there's nothing to
turn on.

The reference app for this is
[signalk-symbol-manager](https://www.npmjs.com/package/signalk-symbol-manager),
which gives you a simple web page for uploading and organizing your own icons.
Any similar app that publishes icons the standard way works too.

## Two ways to use a custom icon

**Replace one of Freeboard's built-in icons.** Give your icon the same name
as the built-in you want to replace (for example `dive-site`) and mark it as
belonging to Freeboard's icon set. Your version then shows up everywhere that
icon is normally used — on the chart and in the icon pickers — without you
having to touch any existing notes or waypoints. See the reference list below
for which built-in names you can replace.

**Add a brand-new icon.** Give your icon a new name of your choosing and it
shows up as an extra option in the icon pickers, alongside the built-ins.

When you've replaced a built-in, the picker shows only your version — not
both — so the list doesn't get cluttered. Flip the **"Show all symbols"**
toggle in a note or waypoint's icon picker to see everything at once,
built-ins included, in case you ever want to go back to the original. If you
deliberately pick the original built-in this way, Freeboard remembers your
choice and won't swap your custom icon back in later.

## Where custom icons show up

| Area | Custom icons? |
|------|:---:|
| Notes | Yes |
| Waypoints | Yes |
| Your own vessel | Yes (default icon) |
| AIS vessels | Yes |
| Aids to navigation | Yes |
| Route start / turn / end points | Yes |
| Wind, ocean current and tidal current arrows | Yes |
| Special waypoint markers (start pin, start boat, sightings, alarms) | No |
| Shaded chart areas | No |
| Dots for moored vessels | No |

Icons that normally rotate to a heading or bearing — your vessel, AIS
targets, aids to navigation, route turn points, and the wind and current
direction arrows — keep rotating correctly even when you've replaced them with
your own artwork.

## Built-in icon names you can replace

To replace one of these, give your icon the matching name below.

**Note and waypoint markers:**

```
anchorage   boatramp   bridge      business    dam
dive-site   ferry      hazard      inlet       lock
marina      dock       turning-basin           radio-call-point
transhipment-dock      notice-to-mariners      diver-down
navigation-structure   fuel        tunnel      waterway-guage
```

**Generic waypoint marker:** `waypoint`

**Your own vessel:** `vessel-self` — replaces the **Default vessel symbol** only; a
Monohull, Catamaran or Powerboat chosen in **Settings → Vessels** is still drawn.

Freeboard turns `vessel-self` to your heading, which suits a picture drawn from
above. A picture drawn from the side, such as a three-quarter view of a ship,
would end up upside down when the boat heads the other way. For that kind of
art, add `vessel-self-right` (bow pointing right) and `vessel-self-left` (bow
pointing left). Freeboard draws whichever matches the half of the screen your
bow points into, and swaps it as the boat turns. In heading-up mode it doesn't
flicker between the two. A missing one falls back to `vessel-self`, then to the
built-in boat. They follow the same rules as `vessel-self`: the vessel icon
size, actual size, and the Default vessel symbol setting.

**AIS vessels** (by type):

```
ais_active   ais_highspeed   ais_special   ais_passenger   ais_cargo
ais_tanker   ais_other       ais_inactive  ais_buddy       ais_self
```

(`ais_self` is whichever AIS target you currently have selected — not your
own boat, which is `vessel-self`.)

**Aids to navigation** — each comes in a physical (`real-…`) and an AIS-only
(`virtual-…`) version:

```
real-north / virtual-north            real-east / virtual-east
real-south / virtual-south            real-west / virtual-west
real-port / virtual-port              real-starboard / virtual-starboard
real-danger / virtual-danger          real-safe / virtual-safe
real-special / virtual-special        real-basestation / virtual-basestation
real-weatherStation / virtual-weatherStation
real-aton / virtual-aton
```

**Route points:** `route-start`, `route-waypoint`, `route-end`

**Weather indicators** — the direction arrows on the wind, ocean current and
tidal current overlays:

```
windIndicator-arrow    oceanCurrentIndicator-arrow    tidalCurrentIndicator-arrow
```

The two current arrows are tinted by Freeboard to show speed, so draw
replacements for those with a plain white fill — a pre-coloured glyph comes out
muddy. The wind arrow isn't tinted and renders in your own colours.

Your own vessel, AIS, aids-to-navigation, route and weather-indicator icons
apply everywhere at once — Freeboard picks these automatically rather than
letting you choose them per marker, so one custom icon covers every marker of
that kind.

## Keeping icons through GPX import and export

A waypoint exported to GPX from Freeboard keeps its icon when the file is
imported into Freeboard again, on this or another server (see **Export to
GPX**). If your icon also declares a matching GPX symbol name, the export
writes that symbol too, so other plotters can show a similar mark. Going
the other way, a waypoint in another app's GPX file tagged with that symbol
picks up your custom icon when you import it.

## Without a symbol provider

If you haven't installed a symbol provider — or it isn't publishing any
icons — Freeboard looks and behaves exactly as it always has: built-in icons
everywhere, and "Show all symbols" just shows the built-ins.
