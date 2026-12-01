---
id: own-vessel-display
title: Own Vessel Display
category: AIS & Vessels
---

![Fig 1. Your boat on the chart among nearby AIS traffic, with its heading and course lines drawn](own-vessel-display-1.jpg)

Your boat is drawn on the chart at the position your Signal K server reports, turned to
point the way you are heading. Around it Freeboard can draw the lines and circles that
turn a dot on a map into a picture of where you are going.

## The vessel icon

![Fig 2. Vessel Icon settings: the icon shape, its size, and the actual-size option](own-vessel-display-2.jpg)

The icon sits at your reported position and rotates to your heading, so a glance tells
you both where you are and which way you are pointing. It is drawn above everything else
on the chart, so route lines and chart detail never hide it.

**Settings → Vessels → Vessel Icon** sets how it looks:

- **Vessel icon** — the shape drawn for your boat. The default, **From vessel hull
  type**, picks it from what your Signal K server knows about the boat: a catamaran or
  trimaran is drawn as one, and a monohull is drawn as a **Sailing Monohull** when its
  AIS ship type is Sailing, or as a **Powerboat** for any other ship type. Set **Hull
  Type** and **Ship Type** under **Vessel Base Data** in the server's settings (Signal K
  server 2.37 or later); a change there redraws the boat straight away. Until they are
  set, the **Default vessel symbol** is drawn: the original red sailboat, or your symbol
  provider's own-vessel icon when one is installed. You can also pick a shape by hand:
  **Default vessel symbol**, **Sailing Monohull**, **Catamaran**, **Trimaran** or
  **Powerboat**. If you had already set a Vessel icon in an earlier version, Freeboard
  keeps it: choose **From vessel hull type** to switch.

  Many sailboats' AIS is set up with the ship type **Pleasure Craft** rather than
  **Sailing**, and those are drawn as a powerboat. Set the Ship Type to Sailing, or pick
  **Sailing Monohull** by hand.
- **Size** (S, M, L, XL) — larger is easier to pick out on a helm tablet in daylight;
  smaller keeps more chart visible around you. The size buttons preview the chosen shape.
- **Show vessel at actual size when zoomed in** — see below.

When you select another vessel, such as an AIS target, your own icon keeps its shape but
dims, so the selected vessel stands out.

Want a different boat entirely? A symbol provider can supply your own artwork — see
**Custom Map Symbols**. It replaces the **Default vessel symbol**, including when the icon
follows the hull type. Choose Sailing Monohull, Catamaran, Trimaran or Powerboat by hand
and that shape is drawn even with a provider installed.

### Actual size

![Fig 3. Zoomed in to a canal, the boat is drawn at its real length and beam](own-vessel-display-3.jpg)

At most chart scales your boat is far smaller than its icon. Zoom in close — a marina, a
canal, a tight anchorage — and the real boat outgrows the icon. With **Show vessel at
actual size when zoomed in** turned on, the icon grows from that point to match your
boat's length and beam on the chart, so you can judge your room to the dock, the boat
alongside or the bank.

It never shrinks below the size you selected, so zooming back out returns the normal
icon. It keeps your boat's own proportions, so a catamaran is drawn wider for its length
than a monohull.

The dimensions come from your Signal K server: enter **Length** and **Beam** under
**Vessel Base Data** in the server's settings.

The icon is centered on your reported position, which is where your GPS antenna is, not
necessarily the middle of the boat. On a stern arch the antenna can be several meters
aft. To have the server move the position to the center of the boat, enter the
antenna's location under **GNSS Antenna Positions** in the server admin and choose **In
place correction** (Signal K server 2.31 or later).

## Lines drawn with your vessel

Each of these can be turned on or off in **Settings → Vessels**, and each appears only
when the underlying data is available:

- **Heading line** — where the bow is pointing. **Heading Line Length** sets how far it
  reaches: a fixed distance in nautical miles, or **Default**, which scales the line from
  your speed and the chart scale so it always means roughly the same thing.
- **COG line** — where you will actually end up, projected from your course and speed
  over ground. **COG Line Length** sets the projection time, so the line answers "where
  will I be in N minutes?" With a cross-current, the gap between this line and the
  heading line is your set and drift, drawn to scale; the current arrow (below) shows it
  directly.
- **Wind vectors** — true wind direction and apparent wind angle, when the boat reports
  wind data. Off by default: turn on **Display Wind Vectors** to show them.
- **Current (set and drift)** — a blue arrow on the boat pointing where the current is
  setting, labeled with its drift in your speed unit; the stronger the current, the
  longer the arrow. If an instrument on board publishes the current, that is what's
  shown. Otherwise Freeboard works it out as the difference between your motion over
  the ground (SOG and COG) and through the water (log speed along your heading),
  smoothed over about half a minute, so it needs a log. A log a few percent off or a
  compass a few degrees off already looks like a weak current, so a worked-out
  current under 0.4 kn isn't drawn. Nothing is drawn while the log reads almost
  nothing as you make way over the ground: that's a fouled paddlewheel, not a current.
  Under sail, leeway shows up as part of the current. On by default
  (**Display Current (Set & Drift)**).
- **Laylines** — when navigating to a destination, the tacking angles that reach it.
- **Range circles** — equidistant rings centered on the boat, for judging distance off
  at a glance. **Number of Range Circles** sets how many; the spacing adapts to the chart
  scale and is labeled next to the boat. **Minimum Zoom Level** stops them cluttering the
  chart when zoomed out.

## When position data stops

![Fig 4. Position data has stopped arriving — the boat dims and a red question mark marks the last known fix](own-vessel-display-4.jpg)

If nothing updates your position for **30 seconds**, the boat icon dims and a red
question mark appears over it. The icon stays where it last was — that position is still
the best information available, but it is no longer current, and the marker says so.

This matters because the ways position data stops are quiet ones. A dropped Wi-Fi link
often does not close the connection cleanly, so the boat can sit on the chart looking
authoritative for minutes. It also covers the case where the server is healthy and
talking but its position source has failed: everything else keeps updating while the one
number you steer by does not.

The marker clears as soon as position data resumes.

It is not shown in Fixed Location Mode, where position updates are not expected.

## Fixed Location Mode

Running Freeboard somewhere that does not move — a shore station, a clubhouse, a desk —
makes a boat icon misleading. **Settings → Vessels → Fixed Location Mode** switches the
icon to a fixed-location marker and lets you enter the latitude and longitude to place it
at. Heading rotation is dropped, since a building does not have one.

## Related

- **Center & Follow Vessel** — keeping the boat on screen as you move.
- **Vessel Tracks** — recording and showing where you have been.
- **Custom Map Symbols** — replacing the boat icon with your own artwork.
