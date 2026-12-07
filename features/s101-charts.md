---
id: s101-charts
title: S-101 Charts
category: Charts
---

![Fig 1. S-101 cells at Québec, drawn with the IHO portrayal](s101-charts-1.jpg)

S-101 is the IHO's successor to the S-57 electronic navigational chart (ENC).
Hydrographic offices have started to publish S-101 charts, and new ECDIS
installations must use them from 2029. Freeboard draws them with the IHO's own
S-101 portrayal: the symbols, line styles, area fills, text and light sectors an
S-100 ECDIS shows.

**Getting the charts.** A chart provider plugin on your Signal K server serves
them; the charts-provider-simple plugin does when you copy an S-101 exchange set,
as the hydrographic office delivers it, into its chart folder. The set appears in
the chart list as one chart, and you switch it on and off like any other (see
*Chart List*). Encrypted cells are not supported.

**The first S-101 chart.** The portrayal rules (the IHO portrayal catalogue)
cannot ship with Freeboard, so the first time your server has an S-101 chart it
downloads them, about 5 MB. The server needs an internet connection for this,
once; it keeps the catalogue afterwards. Until the download is done the chart
stays empty, and Freeboard draws it as soon as the catalogue arrives.

**What it shows.** Freeboard loads only the cells the view needs: those that
cover the screen at a scale that suits the zoom. Zoomed far out, it shows the
smallest-scale cells so the chart doesn't disappear. Objects appear and
disappear with the zoom as the portrayal specifies. In split view each pane is
drawn at its own scale (see *Split View*).

**Settings.** These settings under **Settings → Map → Vector Charts** apply to
S-101 charts as well as S-57 charts, and a change redraws the chart (see
*S-57 Vector Charts*):

- **Graphics Style** — **Paper chart** or **Simplified** symbols.
- **Boundaries** — **Plain** or **Symbolized** area boundaries.
- **Colors** — **2** or **4** water shades.
- **Shallow depth**, **Safety depth** and **Deep depth**.

**Color Table** and **Layers** don't apply: an S-101 chart always uses the day
colors, and the portrayal decides which objects it shows.

**Not yet available.** Tapping an S-101 object doesn't identify it: there is no
feature popover yet.
