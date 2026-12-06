# Freeboard-SK: Custom Map Symbol Support

How Freeboard-SK consumes **custom map symbols** published by a Signal K server
and uses them in place of (or in addition to) its built-in icons.

This document is both an end-user feature guide and an implementation reference
for agents working on the symbol code. The host-agnostic resource contract it
builds on is [`../api/symbols-api.md`](../api/symbols-api.md) — read that for the
`symbols` resource type, schema, and provider API; this document covers only what
Freeboard-SK does with it.

Applies to Freeboard-SK `2.24.0-beta.1` and later (the symbol-consumer work).

---

## What it does

Freeboard-SK can display custom artwork for notes, waypoints, vessels, aids to
navigation, and route markers — a blue dive flag instead of the default marker, a
custom boat icon for your own vessel, branded buoys — without rebuilding
Freeboard. Custom symbols are discovered from the server at startup, offered in
the note and waypoint icon pickers, and rendered on the chart. GPX import/export
is symbol-aware so symbol choices survive a round trip.

There is nothing to enable: Freeboard uses custom symbols automatically when they
are available, and behaves exactly as before when they are not.

## Requirement: a symbol provider plugin

Custom symbols require a **symbol provider plugin** on the Signal K server.
Freeboard consumes whatever symbols the server publishes at
`/signalk/v2/api/resources/symbols`; it does not create or store them. With no
provider installed, only the built-in icons are used.

The reference provider is
[`signalk-symbol-manager`](https://www.npmjs.com/package/signalk-symbol-manager),
which lets you upload, edit, and organize symbols through its own web app. Any
plugin that publishes symbols in the standard way works.

## How overriding works

Each symbol has a short **id** (e.g. `dive-site`) in a **namespace** (e.g.
`custom`), giving a canonical reference `<namespace>:<id>` (e.g.
`custom:dive-site`). Freeboard treats two namespaces specially:

- **`fsk`** — Freeboard's own override table. A symbol with the alias
  `fsk:<id>`, where `<id>` is a built-in id from the reference below,
  **replaces** that built-in.
- **`custom`** — user symbols. A symbol with a `custom:<id>` alias is offered
  in the note and waypoint pickers as an extra icon. It never replaces a
  built-in, even when its id matches one: `custom:marina` does not change the
  built-in `marina` marker.

Any other namespace is neither offered nor used as an override, but a note or
waypoint that names it in full (`garmin:anchor`) still draws it. See *Rendering
versus adoption* in [`../api/symbols-api.md`](../api/symbols-api.md). One
symbol can carry several aliases, e.g. both `custom:dive-flag` and
`fsk:dive-site`, to be a picker entry and an override at once.

An `fsk:` override applies in two ways:

1. **Per-feature `skIcon` (user-assigned).** Notes and waypoints store a
   user-chosen icon in `feature.properties.skIcon`. The value may be a bare
   built-in id (`dive-site`) or a qualified ref (`custom:dive-site`). A bare id
   resolves to its `fsk:` override when one exists, so an override applies
   everywhere that built-in is used, with no need to re-edit existing notes or
   waypoints.
2. **Well-known marker ids (global).** Some markers are chosen by the app from
   data, not picked per feature (AIS type, route-vertex role, own vessel). An
   `fsk:` symbol with the matching well-known id (below) overrides them
   globally: every marker of that kind uses it.

In the pickers, an `fsk:` override of a built-in **replaces** the built-in entry
(you see one entry, not two). A **"Show all symbols"** toggle reveals everything
— every `custom:` symbol plus the original built-ins — so you can still pick the
original. If you explicitly pick a built-in this way, Freeboard persists it as
`default:<id>` and won't silently swap in the override later.

**Roles.** A symbol's optional `roles` array (`note`, `waypoint`, …) controls
only where a `custom:` symbol is *offered* in the pickers, keeping each picker
tidy. Roles do **not** affect map rendering — an `fsk:` symbol overrides a
marker whenever its id matches, regardless of roles. "Show all symbols" ignores
the role filter.

**Rotation.** Markers that rotate to a heading/bearing keep rotating when
overridden: AIS vessels and AtoNs rotate to `orientation`, route waypoint markers
to segment bearing, own vessel to `heading`. External symbols are built with
`rotateWithView=false`; the rendering paths set `rotateWithView=true` so
overrides behave like the built-ins.

## Where custom symbols can be used

| Area | Custom symbols? |
|------|-----------------|
| Note markers | Yes |
| Waypoint markers (the **Waypoints** category) | Yes |
| Own vessel | Yes |
| AIS vessels | Yes |
| Aids to Navigation (AtoNs), including weather-station wind barbs | Yes |
| Route start / turn / end markers | Yes |
| Wind, ocean-current and tidal-current arrows | Yes |
| Specialized waypoint types (start pin, start boat, sightings, alarms, pseudo-AtoN) | No — keep built-in icons |
| Region area shading | No |
| Moored-vessel dots | No |

## Overridable id reference

To replace a built-in, publish a symbol with the alias `fsk:<id>`, using an id
below. A symbol in any other namespace with the same id does not replace it.

**Note / waypoint POI icons** (notes, and waypoint icons in the **Waypoints**
category):

```
anchorage   boatramp   bridge      business    dam
dive-site   ferry      hazard      inlet       lock
marina      dock       turning-basin           radio-call-point
transhipment-dock      notice-to-mariners
navigation-structure   fuel        tunnel      waterway-guage
```

**Default note marker:** `default`, drawn on the map for a note with no
`skIcon`. `fsk:default` replaces it on the map only; the note list and dialogs
keep their own icon. Don't confuse it with the reserved `default:` *namespace*
(`default:marina`), which forces a built-in.

**Generic waypoint marker:** `waypoint` (the default for the Waypoints category).

**Own vessel:** `vessel-self` (rotates to heading; upright when there is no
heading). It replaces only the **Default vessel symbol** choice in
Settings → Vessels → Vessel icon; the other icon types always draw their
built-in shape. It is drawn at the user's vessel icon size, not the symbol's
`scale` (see *Drawing an override*). In **Fixed Location Mode**
(Settings → Vessels) the own vessel draws a different built-in, which can't be
overridden.

`vessel-self-right` and `vessel-self-left` are optional variants for art with a
"right way up", such as a three-quarter view of a ship. `vessel-self-right` is
drawn while the bow points into the right half of the screen and
`vessel-self-left` while it points into the left half. The side is the
vessel's heading **plus the map's rotation**, since the icon turns with the
map: in heading-up mode the bow stays near straight up whatever the compass
heading. To stop heading noise flipping the icon, the side only changes once
the bow is more than 10° past straight up or straight down. A missing variant
falls back to `vessel-self`, then to the built-in, so a provider can ship just
one, for example `vessel-self-right` as a mirror image of its `vessel-self`.
Publish `vessel-self` alongside any variant: it covers the missing side, and
only `vessel-self` stands in for the hull type icon (the default setting).
Like `vessel-self`, the variants replace only the Default vessel symbol, and
are drawn the same way (size, *actual size* stretching and dimming) with their
own `anchor`.

**AIS vessel icons** (by ship class/state; rotate to `orientation`):

```
ais_active   ais_highspeed   ais_special   ais_passenger   ais_cargo
ais_tanker   ais_other       ais_inactive  ais_buddy       ais_self
ais_fishing
```

(`ais_self` is the *focused* AIS target, **not** your own boat — that is
`vessel-self`. `ais_fishing` is AIS ship type 30.) An AIS override changes the
**map only**: the AIS list, the AIS properties dialog and the vessel popover
keep the built-in icons.

**Aids to Navigation** — each is a *real* (physical) and *virtual* (AIS-only)
form, `real-…` / `virtual-…` (matching the built-in SVG basenames; rotate to
`orientation`):

```
real-north  / virtual-north         real-east   / virtual-east
real-south  / virtual-south         real-west   / virtual-west
real-port   / virtual-port          real-starboard / virtual-starboard
real-danger / virtual-danger        real-safe   / virtual-safe
real-special / virtual-special      real-basestation / virtual-basestation
real-weatherStation / virtual-weatherStation
real-aton   / virtual-aton          (generic / fallback AtoN)
```

**Weather-station wind barbs** — a weather station reporting at least 5 kn of
wind draws a barb for its speed, in 5-knot steps up to 75 kn, rotated to the
reported wind direction. Each step is a separate id, in real and virtual forms
(30 ids):

```
real-weatherStation-5     real-weatherStation-10    …  real-weatherStation-75
virtual-weatherStation-5  virtual-weatherStation-10 …  virtual-weatherStation-75
```

Below 5 kn, or with no wind reported, the station draws `real-weatherStation` /
`virtual-weatherStation` (the windsock). The `real-` barbs and windsock also
draw the weather-forecast wind overlay when its wind indicator is set to barbs.

**Route markers:** `route-start`, `route-waypoint` (cloned per segment, rotated
to bearing), `route-end`. An override applies in every setting of
Course → Routes → **Route style**: it replaces the bundled flag/pin glyph
under *Flags & pins* and the drawn shape under the others.

**Weather indicators** — flow arrows drawn programmatically and rotated to the
reported direction:

- `windIndicator-arrow` — wind-direction arrow (the "Arrow" wind indicator).
- `oceanCurrentIndicator-arrow` — ocean-current flow arrow.
- `tidalCurrentIndicator-arrow` — tidal-current flow arrow.

> **Current arrows are tinted by speed — draw the override with a white fill.**
> The ocean and tidal overlays recolour the arrow to encode current speed (ocean:
> a blue→red velocity gradient; tidal: green/yellow/red severity) by applying the
> icon's `color`, which *multiplies* the glyph's pixels. So a provider override
> should use a **white/neutral fill** to come out the intended colour (a black
> outline is preserved; a pre-coloured glyph is multiplied by the speed colour and
> will look muddy or wrong). The wind arrow is **not** tinted, so its override
> renders in its own colours.

The current arrows are also **sized by speed**, so their symbol's `scale` is
not used (see *Drawing an override*).

The route, own-vessel, AIS, AtoN, and weather-indicator markers are chosen
automatically by Freeboard rather than picked per feature, so they override
**globally**: publish an `fsk:` symbol with the matching id and every marker of
that kind uses it.

## Drawing an override

- **`anchor` is in pixels** of the symbol's image, measured from its top-left
  corner, before `scale` is applied. Set it on every symbol. Without one the
  renderer's default `[0.5, 0.5]` is read as half a pixel, so the marker is
  pinned by its top-left corner instead of its centre. A rotated marker turns
  about its anchor.
- **`scale` is honoured, except in three places**, where Freeboard sets the
  size itself:
  - **`vessel-self`** and its `-right` / `-left` variants are drawn at the
    user's vessel icon size (Settings → Vessels; default 0.9). With *actual
    size* on, they are also stretched on each axis to the vessel's length and
    beam when those are larger than that size.
  - **`oceanCurrentIndicator-arrow`** is scaled from 0.65 to 1.15 by current
    speed.
  - **`tidalCurrentIndicator-arrow`** is scaled to `pixelSize / 24`, where
    `pixelSize` runs from 16 to 40 px by drift speed. That assumes a 24 px
    image, so draw the override at 24 × 24 px for it to come out the intended
    size.

## What is NOT overridable (and why)

| Target | Reason |
|--------|--------|
| **Specialized waypoint types** (`start-pin`, `start-boat`, `whale`, `pob`, `pseudoaton`) | Only the `waypoint` category resolves an override of a **bare** id (its `type` is `waypoint`, missing, or a value Freeboard doesn't recognise — see `waypointCategory()`); for these types a bare `skIcon` keeps its built-in icon. A provider symbol named in full (`namespace:id`) is drawn for any type, as a template overriding one of these types saves it (#1430). |
| **Region polygons** (e.g. a `hazard` area) | Rendered as an OL area fill/stroke `Style`, not a point icon. Belongs to the future `mapStyles` resource provider. |
| **Moored AIS vessels** | Rendered as a small colored `Circle` dot (`AIS_MOORED_STYLE_IDS`), not an icon. |
| **AIS flag** (the flag on flagged targets) | `ais_flag.svg` is in the AIS icon set, but `layer-aisflags.component.ts` loads it by a fixed path, not through the registry. |
| **Own vessel in Fixed Location Mode** | Drawn as the built-in `self_fixed.png` (`fixedVesselStyle` in `layer-vessel.component.ts`), not through `vessel-self`. |

## GPX import / export

A waypoint's icon travels through GPX in two ways:

- **`<extensions><signalk><skIcon>`** carries `skIcon` exactly, for any waypoint
  type, with or without a template (#1452). It is what Freeboard reads back.
- **`<sym>` / `<type>`**: a symbol may declare a **`gpxSym`** (GPX `<sym>`) and
  **`gpxType`** (GPX `<type>`), so its choice reaches other GPX readers, and comes
  back from files that carry no `<skIcon>`.

- **Import** (`gpxload-dialog` → `transformWaypoint`): for each imported waypoint
  with a `<sym>`, match in order: (1) a symbol whose `gpxSym` equals the file's
  `<sym>`, else (2) a symbol whose local **id** equals the `<sym>`. On a match,
  the waypoint is stored as `type: "waypoint"` with `skIcon` set to the symbol's
  canonical `namespace:id`. Matching is exact and case-sensitive, and uses
  `<sym>` (not `<type>`). A `<signalk><skIcon>` then wins over that match, and
  is stored as written even when the symbol isn't installed (the map falls back
  to the type's icon until it is). Neither → default waypoint marker.
- **Export** (`sk2gpx` → `packageWaypoint`): every waypoint with an `skIcon`
  writes `<signalk><skIcon>`. In addition, a waypoint in the `waypoint` category
  (its `type` is `waypoint`, missing, or unrecognised) whose `skIcon` resolves to
  an external symbol writes that symbol's `gpxType` → `<type>` and `gpxSym` →
  `<sym>` (each only when present). Only the `waypoint` category writes a
  mapping, including under a template overriding another type.

## Implementation notes (for agents)

When `SymbolService` loads, each alias of each symbol is registered twice
(`indexSymbol()`):

1. With **Angular Material** under `namespace:id` (for selectors and `<mat-icon>`).
2. With **`MapImageRegistry`** as a map-marker definition under `namespace:id`.
   An **`fsk:`** alias is also registered under its bare `id`, which is what
   makes it an override; no other namespace gets a bare-id entry. `buildIcon()`
   uses the symbol's `scale` and its `anchor` in pixels (see *Drawing an
   override* for where a layer replaces the scale).

Consumption rules Freeboard follows (per the symbol resource contract):

- Fetch `/signalk/v2/api/resources/symbols` at startup / resource init.
- Resolve `feature.properties.skIcon` external-first; support `default:id` to
  force a built-in. **Persist the unqualified id** when the user picks a built-in
  from a picker (so a future provider can override that name); persist the
  canonical `namespace:id` when the user picks an external symbol (so the choice
  is stable even if another provider later defines the same local id); persist
  `default:id` only when the user explicitly requests the default namespace.
- Filter pickers by `roles` by default; offer a "Show all" control that ignores
  the filter. Continue supporting all built-in icon names for backward compat.
  Use a deterministic fallback icon when resolution fails; ignore symbols that
  cannot be rendered.

Key render/resolution paths: `getSymbol()` (note map marker), `getWaypoint()`
(waypoint map marker — only the `waypoint` category resolves an override of a
bare id; any type draws a symbol named in full, and `default:` forces the built-in
for any type),
`resolveDisplayIcon()` (dialog/selector), and the shared `setRotation()` helper.

## Behavior without a provider

If no provider is installed (or it publishes no symbols): all pickers and the
chart use the built-in icons unchanged; "Show all symbols" shows the built-ins;
GPX import keeps a file's `<skIcon>` but draws a provider symbol as the default
marker; GPX export writes whatever the waypoint already carried.

## See also

- [`../api/symbols-api.md`](../api/symbols-api.md) — the host-agnostic `symbols`
  resource type, schema, and provider API.
- [`signalk-symbol-manager`](https://www.npmjs.com/package/signalk-symbol-manager)
  — the reference symbol provider plugin.
