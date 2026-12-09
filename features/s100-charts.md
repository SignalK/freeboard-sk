---
id: s100-charts
title: S-100 Charts
category: Charts
---

![Fig 1. S-101 cells at Québec, drawn with the IHO portrayal](s100-charts-1.jpg)

S-100 is the IHO's new family of electronic chart products, the successor to the
S-57 ENC. Hydrographic offices have started to publish them, and new ECDIS
installations must use them from 2029. Freeboard draws them with the IHO's own
portrayal, so they look as they do on an S-100 ECDIS.

**Getting the charts.** The charts-provider-simple plugin (2.31.0 or later) serves
them when you copy an S-100 exchange set, as the hydrographic office delivers it,
into its chart folder. Each product in the set appears in the chart list as a
chart of its own, and you switch it on and off like any other (see *Chart List*).
Encrypted charts are not supported.

The first time your server has an S-100 chart, it downloads the IHO portrayal
rules for it, which can't ship with Freeboard. The server needs an internet
connection for this, once. Until the download is done the chart stays empty.

## What it shows

- **S-101 charts** — the chart itself: buoys, lights, depths, hazards and the
  rest, at the detail the zoom calls for. Tap an object to see its details,
  with depths and heights in your units.
- **S-102 depths** — high-resolution depth shading with a safety contour, drawn
  at your own depth settings rather than the ones the survey was made with.
- **S-104 water levels** — forecast heights of the water, in your depth unit.
- **S-111 currents** — forecast surface currents, as arrows colored and sized by
  speed.

## Good to know

**Forecasts follow the Time palette.** S-104 and S-111 are forecasts, so their row
in the chart list has the clock action (see *Time-varying Charts*). They show the
time you pick, or the present when you pick none. A forecast only covers the days
it was issued for: outside them, the chart is empty.

**Depths can follow the water level.** With an S-104 chart on the map, S-102
depths and the safety contour show the water there actually is, rather than the
water at chart datum, as an S-100 ECDIS does. Where the water level doesn't apply
— a different vertical datum, or a time the forecast doesn't cover — S-102 shows
charted depths. To always see charted depths, turn off **Depths with the S-104
water level** under **Settings → Map → Vector Charts**.

**Settings.** S-100 charts use the settings under **Settings → Map → Vector
Charts**, and a change redraws them:

- **Shallow depth**, **Safety depth**, **Deep depth** and **Colors** set the
  depth shading of S-101 and S-102 charts.
- **Graphics Style**, **Boundaries** and **Layers** work on S-101 charts as they
  do on S-57 charts (see *S-57 Vector Charts*).
- **S-101 Colors** picks the S-101 palette: **Day**, **Dusk** or **Night**.
  **Automatic** (the default) uses Day, and Dusk in night mode. Pick **Night**
  for a screen you dim some other way.
- **Color Table** applies only to S-57 charts.
