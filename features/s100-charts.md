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
S-122 protected areas need version 2.35.0 or later, whose Open Data Charts S-100
sets include them. Encrypted charts are not supported.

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
- **S-122 protected areas** — marine protected areas, as dashed outlines with
  the protected-area symbol. Tap one to see what is restricted there, such as
  anchoring, fishing, entry or speed, and who manages it.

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

**S-102 depths and S-101 charts work together.** With S-102 depths and an S-101
chart of the same area both switched on, the S-102 depth shading shows in place of
the S-101 depth areas. The S-101 chart's safety contour, depth contours, buoys,
lights, reefs, wrecks and names stay on top of it. The order of the two in the
chart list makes no difference.

**Settings.** S-100 charts use the settings under **Settings → Map → Vector
Charts**, and a change redraws them:

- **Shallow depth**, **Safety depth**, **Deep depth** and **Colors** set the
  depth shading of S-101 and S-102 charts.
- **Graphics Style**, **Boundaries** and **Layers** work on S-101 charts as they
  do on S-57 charts (see *S-57 Vector Charts*).
- **S-101 Colors** picks the S-101 palette: **Day**, **Dusk** or **Night**.
  **Automatic** (the default) uses Day, and Dusk in night mode. Pick **Night**
  for a screen you dim some other way. The other S-100 products are drawn in
  the same palette.
- **Isolated dangers in shallow water**, off by default. The IHO rules mark a
  wreck, rock or obstruction with the magenta isolated-danger circle even when the
  water around it is already shallower than the safety depth. In a reef area that
  covers the chart in circles. With the setting off, such a danger is drawn as the
  wreck, rock or obstruction it is. Turn it on to see the circles as an ECDIS
  shows them with this option set. A danger in water deeper than the safety depth
  is always marked.
- **Fishing-only protected areas**, on by default. Some protected areas restrict
  only fishing or trawling. Turn this off to hide them, so S-122 charts show only
  the areas that matter for navigating and anchoring. An area with any other
  restriction always shows.
- **Full light sector lines**, off by default. The limits of a light's sectors
  end a short distance from the light. Turn it on to draw them out to the range
  of the light.
- **All S-101 features at every scale**, off by default. An S-101 chart leaves
  some features out as you zoom out. Turn this on to see all of them at every
  scale; the chart gets crowded.
- **S-101 Text** picks the kinds of text written beside features: Important
  Text, Names and Numbers, Light Descriptions, Supplementary Information, Nature
  of Seabed, Geographic Names, Magnetic Variation and Swept Depth, Heights, Berth
  Numbers, Current Speeds and Other Names. All are on by default. A text shows
  only while its feature shows.
- **S-101 Layers** adds what S-101 charts can show and S-57 charts can't: Depth
  Contour Labels, Shallow Water Pattern, Data Quality and Information Markers.
  All are off by default.
- **Color Table** applies only to S-57 charts.
