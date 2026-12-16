---
id: s57-charts
title: S-57 Vector Charts
category: Charts
---

Freeboard draws S-57 electronic navigational charts (ENCs) itself, following the
IHO's S-52 presentation rules, so you choose how they look: which symbols, which
colors, where the water shading changes, and which details to show. The charts
reach Freeboard from your Signal K server as vector tiles converted from
unencrypted ENCs — the charts-provider-simple plugin can supply them. Encrypted
(S-63) charts are not supported.

**Settings → Map → Vector Charts** sets how every S-57 chart is drawn, and a change
shows straight away:

- **Graphics Style** — **Paper chart** (the default) or **Simplified**, the two S-52
  symbol sets.
- **Boundaries** — **Plain** (the default) or **Symbolized** area boundaries.
- **Color Table** — **Day Bright** (the default), **Day Black Background** or
  **Day White Background**.
- **Colors** — how many shades the water uses. With **4** (the default) it is shaded
  in bands at the shallow, safety and deep depths; with **2** it is one shade
  shallower than the safety depth and another deeper.
- **Shallow depth**, **Safety depth** and **Deep depth** — in meters; 2, 3 and 6
  by default.
- **Layers** — S-52 puts many kinds of object in its *Other* category, which is drawn
  only for the kinds you pick here: Depth Soundings, Depth Contours, Obstructions,
  Underwater Rocks, Wrecks, Submarine Cable, Submarine Pipelines, Berths, Mooring
  Facilities, Landmarks, Distance Marks, Currents, Magnetic Variation, Rivers,
  Lakes, Buildings, Land Elevation, Seagrass and Weed, Nature of Seabed,
  Vegetation, Production Areas, Harbour Facilities and Small Craft Facilities.
  Depth Soundings, Depth Contours, Obstructions, Underwater Rocks, Wrecks,
  Rivers, Lakes, Buildings, Land Elevation, Seagrass and Weed and Nature of
  Seabed are on by default. A layer only shows on charts that contain that kind
  of object. Upgrading keeps the layers you had already chosen; tick Buildings,
  Land Elevation, Seagrass and Weed or Nature of Seabed to add them.

All of these settings except **Color Table** also apply to S-100 charts (see
*S-100 Charts*).

**Buildings and Land Elevation** add what you take bearings on near a harbor.
Charts carry them only at harbor and coastal scales, so they appear as you zoom in.
Buildings are filled brown with an outline. Land Elevation draws elevation contours
as thin lines in the land color, and peaks as spot heights with their height; the
contours themselves carry no label.

**Seagrass and Weed** marks sea grass meadows and weed beds, which matter when you
anchor: an anchor holds poorly in them, and some meadows are protected. They are
drawn as dashed gray outlines; tap one to identify it. Some chart sources, such as
Open Data Charts, add the mapped seagrass meadows of European waters.

**Nature of Seabed** shows what the bottom is made of, which tells you where an
anchor will hold. Seabed areas are drawn as thin dashed outlines labeled with the
paper-chart abbreviations: **S** sand, **M** mud, **Cy** clay, **Si** silt,
**St** stones, **G** gravel, **P** pebbles, **Cb** cobbles, **R** rock, **Co**
coral and **Sh** shells, several side by side where the bottom is mixed. Tap an
area to identify it. Some chart sources, such as Open Data Charts in tropical
waters and the LINZ charts of New Zealand, map the bottom type over wide areas.
If the chart gets too busy, untick Nature of Seabed under Layers.

**Lights** are labeled with their characteristic beside the light, as on a paper
chart — for example `Fl(2) R 6s` or `Iso WRG 4s`. Labels give way to other chart
text where they would overlap, so more of them appear as you zoom in. A sector
light also shows its sectors: dashed lines mark the limits of each sector, and an
arc shows the color you see from that direction — red, green, or yellow for white.
An obscured sector is a thin dashed black arc. The sectors stay the same size on
screen at every zoom. Tap a light for its height and range.
