# Dev lessons learned

Non-obvious, repo-specific traps that cost real time (and, for AI agents, real
tokens) to discover the hard way — captured so the next person pays the cost once,
here. This is the durable companion to [`AGENTS.md`](../../AGENTS.md): that file
points you here at each phase of work; this file holds the detail.

Entries are grouped by the **phase of work** they bite in. When you enter a phase,
read its section. Each entry is a short `### heading`, then **the trap** and **what
to do instead**.

To add an entry, see *Share what you learned* in the
[Contributing standards](../../AGENTS.md) — the bar and scoping rules live there, so
they stay in one place.

---

## When reading / exploring the code

### OpenLayers already handles the wrapping world — don't design around it

**The trap.** Anything that draws across the antimeridian — tracks, trails, routes,
laylines — invites the assumption that OpenLayers only understands longitudes
within `[-180, 180]`, and that Freeboard must therefore split geometry at ±180° to
get it drawn in every world copy. Designs built on that assumption end up splitting
a line for rendering and then rebuilding a parallel un-split copy so the `Modify`
interaction still sees one vertex per waypoint — a lot of machinery to work around
a limit OL does not have.

**What it actually does** (OL 10.x). The canvas vector renderer builds one replay
group and re-executes it once per visible world copy, translated by
`world * worldWidth` (`renderer/canvas/VectorLayer.js` → `renderWorlds`); it never
consults a feature's extent to decide whether to replicate it. `prepareFrame`
widens the feature query by a world on each side, and says so directly: *"To
support geometries in a coordinate range from -540° to +540°, we add at least 1
world width on each side of the projection extent."*

So **coordinates running continuously past ±180° are a supported input**, not a
workaround. Only geometry exceeding ±540° fails to render — in practice a track
that laps the globe, never a hand-built route.

**What to do instead.** Hand OL a continuously unwrapped line (`mapifyCoords` in
`src/app/modules/map/ol/lib/util.ts`) and let it place the world copies. Reach for
splitting only where geometry can exceed ±540° *and* nothing edits it — long tracks
and trails.

If a rendered geometry ever genuinely must differ from the editable one, override it
in the **style**, not on the feature. These three consumers read different
geometries:

| Concern | Geometry used | Where |
|---|---|---|
| Rendering | the **style** geometry | `renderer/vector.js` — `style.getGeometryFunction()(feature)` |
| Layer hit-testing | the rendered replay group | `renderer/canvas/VectorLayer.js` — `forEachFeatureAtCoordinate` |
| `Modify` interaction | the **feature** geometry | `interaction/Modify.js` — `feature.getGeometry()` |

A style `geometry` function runs on every render frame, so a `Modify` drag that
mutates the feature geometry re-derives the drawn form by itself — you keep live
feedback while editing, and no split vertex can ever reach saved data, without
maintaining a shadow feature.

### A cached waypoint is not necessarily a shown one

**The trap.** `SKResourceService.fromCache('waypoints', id)` (and the `waypoints()`
signal behind it) holds every waypoint Freeboard has loaded, shown or hidden.
`waypoint[2]` is whether it is displayed. Code written when the cache held only
shown waypoints treats a cache hit as "it is on the chart", and that is now wrong:
a waypoint the user unticked is still a hit. Nothing fails. The code just skips
whatever it does for a waypoint that isn't shown. `CourseService` did exactly this
when deciding whether a new destination needed showing.

The opposite also holds: a miss is normal. The cache holds only what has been
loaded. A waypoint outside the loaded area, or one requested while a refresh failed,
is absent, and the lookup returns `undefined`. This matters wherever one resource
points at another by `href`, such as a route point stored as
`{ href: "/resources/waypoints/<id>" }` (what **Build Route** writes).

**What to do instead.**

- **To ask whether a waypoint is shown,** read `[2]`, or call
  `SKResourceService.waypointShown(id)`. Don't test for presence in the cache.
- **To show or hide one,** go through `setWaypointsShown()` (a tick or untick) or a
  display choice. Don't write `[2]` yourself: the flag and the saved choices
  have to agree, or the next refetch or reload undoes the change. The model is
  described under *The `resources.display` capability* in
  [`freeboard-plotter-ext-support.md`](freeboard-plotter-ext-support.md).
- **Treat a miss as normal,** not as a broken reference. Fall back to data you
  already hold, such as a `name` stored next to the `href`. Fetch from the server
  only if the value really must be current.

A related constraint applies when you build test routes by hand: the server
validates each `coordinatesMeta` entry as either a name entry (`name` required, other
fields allowed, so `{ name, href }` is fine) or a bare `{ href }`. An entry with
neither, such as `{}` or `{ description }`, is rejected with a 400.

### An icon that ignores its setting may be a symbol provider override

**The trap.** A plugin installed on the server can act as a symbol provider. KIP
is one. It publishes symbols at `/signalk/v2/api/resources/symbols`, and any
symbol with an `fsk:<id>` alias replaces Freeboard's built-in icon of that id:
`vessel-self` for the own vessel, the `ais_*` icons, waypoints, the wind and
current arrows. Nothing in Freeboard's UI says an override is active. They also
load after the map starts, so a layer that caches its style can draw the
built-in first and switch to the override on its next restyle. Change a setting,
see the "wrong" icon, and it looks as if the setting did nothing. A reload hits
the same race and appears to fix it. This cost a long debugging session on #1202
before anyone looked at what the server was supplying.

**What to do instead.** When what's drawn doesn't match the setting, check the
server's symbols first. Look at the `/resources/symbols` response in the
browser's network tab, or log what the layer actually resolves, for example the
`Icon`'s `getSrc()`. A `src` under another package's path (such as
`/@mxtommy/kip/...`) is an override. Your own dev server may have plugins
installed that boaters' servers don't, so reproduce with and without the
provider.

---

## When coding

### Writing and then reading a signal in an `effect()` — it takes *two* effects to loop

**The trap.** An `effect()` that writes a signal and then reads it back does **not**
loop, which is exactly why this is dangerous: the reactive graph records the version
seen *at read time*, and a read after the write already has the current version, so
the effect never re-triggers itself. A single effect looks — and tests — completely
safe.

It goes wrong as soon as a **second** effect writes and reads that same signal.
Neither self-triggers, but each one's write invalidates the version the *other* one
recorded, so they re-trigger each other and ping-pong until the JS heap is exhausted.
The symptom is a hard browser lockup with nothing pointing at either effect.

That is #617: `ChartListComponent` had `effect(selectedCharts)` and
`effect(mapExtent)` both ending in `doFilter()`, which writes the `filteredList`
signal and then reads it back through `alignSelections()`. Each effect alone was
fine; together, one map move locked Freeboard up.

**What to do instead.** Treat an effect's trigger as deliberate, not incidental: read
only the signals that should *cause* the effect, and run everything else inside
[`untracked()`](https://angular.dev/api/core/untracked).

```ts
effect(() => {
  this.app.mapExtent();                      // the trigger
  untracked(() => this.doFilter());          // side effect — not a dependency
});
```

Reading the value non-reactively at the point of use (a snapshot, or `untracked()`
around the read itself) works too, and is the better fix when the write-then-read
lives in shared code that many callers reach.

**When debugging this,** don't try to reproduce it with one effect — it will pass.
You need both effects live, which usually means a real component fixture so signal
`input()`s can be set (`ComponentRef.setInput`); `TestBed.overrideComponent(Cmp, {
set: { template: '' } })` keeps that cheap when the loop is in the effects rather
than the view. Have the stubbed collaborator throw after a small number of calls, or
the runaway takes the vitest worker down with an out-of-memory crash instead of a
readable failure.

### Importing one field from a large JSON — use a *named* import

A default/namespace import (`import pkg from '../../package.json'`) ships the **whole
file** — `devDependencies`, `scripts`, everything — into the client bundle, and the
build stays green so it's invisible. Import the field by name instead
(`import { version } from '../../package.json'`) so esbuild drops the rest; add
`resolveJsonModule: true` to the base `tsconfig.json` for the type-check. Whole-file
import is fine only when you genuinely use all of it (e.g. `helper/openApi.json`).

### `mat-dialog-content` is already a 65vh scroll region — don't nest another

**The trap.** Angular Material's `.mat-mdc-dialog-content` ships with
`overflow: auto; max-height: 65vh` baked in. Give a child of it (a note body, a
description, any long block) its *own* `max-height` + `overflow-y: auto` and you
get two independent scrollbars for long content — the inner block scrolls, and the
dialog content scrolls around it.

**What to do instead.** Let `mat-dialog-content` be the single vertical scroller.
Style *within* it — scale wide media with `max-width: 100%`, etc. — rather than
capping height a second time. Only add an inner scroller when you specifically want
a sub-region that scrolls independently of the rest of the dialog.

### A control that "disappeared" may be a *sibling* row overflowing the card

**The trap.** `mat-card` (`.mat-mdc-card`) is `display: flex; flex-direction: column`.
A **non-wrapping** flex row inside it whose min-content is wider than the panel
forces the *whole card* wider than its container — and anything right-aligned in the
card's **other** rows (a checkbox, an icon button) is pushed off-screen. The symptom
is a control vanishing far from the change that caused it: adding one button to a
card's action row silently clipped the "Show in Map" checkbox in the row *above* it
(the AIS vessel list — a `feat` that widened the action row, caught later).

**What to do instead.** When a control goes missing after an unrelated-looking edit,
suspect horizontal overflow before deleted markup — confirm the element is still in
the DOM (it usually is), then find the widest sibling row and let it wrap
(`flex-wrap: wrap`) so the card can't exceed the panel width. Related trap in the
same components: `resourcelist.css` positions each scrolling list at a **hardcoded
`top:` px** that must manually track header height — add a header row (e.g. a filter
toggle line) and the list clips it unless you bump that offset too.

### A WMS/WMTS time dimension is not a timeline you can use as-is

**The trap.** `parseTimeDimension` (`maplib.worker.ts`) faithfully returns what
GetCapabilities declares, and real services declare things a time control cannot
take at face value. IEM's NEXRAD WMS (`mesonet.agron.iastate.edu`, layer
`nexrad-n0r-wmst`) is a good specimen — a public radar archive you'll reach for
while testing anything time-related:

```xml
<Dimension name="time" units="ISO8601" default="2006-06-23T03:10:00Z"
           nearestValue="0">1995-01-01/2026-12-31/PT5M</Dimension>
```

Three separate surprises, each of which shipped a visible bug before it was caught
by running the control against this service:

- **The range end runs ahead of now.** `to` is a literal date at the end of the
  year, not the newest frame. Treat "live" or "the latest frame" as `to` and the
  control opens on a frame that doesn't exist (and a slider spans months of
  nothing). Anchor "now"/"latest" at `Date.now()` *clamped into* the range, never
  at `to`.
- **The default is a fixed instant, not "latest".** Sending no `TIME` gets you the
  `default` — here a day in **2006**. A WMS default is only "live" when it is
  absent, symbolic (`current` / `present`) or the newest instant of the range;
  otherwise the layer has no live frame at all and must always be addressed by an
  explicit instant. The parser hands you the default as `current` — use it.
- **`nearestValue="0"` means exact match only.** The service serves precisely the
  instants on the `from + n·step` grid and answers anything else with an error or
  a blank tile. A time taken from a slider, from `Date.now()`, or typed by the
  user is almost never on that grid — snap every instant you *generate* to it
  before it goes near the source (the pass-through rule in the Plotter Extensions
  API applies to instants an *extension* asks for, not to ones the host makes up).

**What to do instead.** Run any new time UI against a service with a decades-long
range and a fixed default before calling it done — a provider that declares a tidy
three-hour window hides all three. `src/app/lib/chart-time.ts` has the worked
version (`chartTimeFromCapabilities`, `chartTimelinePosition(…, null)` and
`chartTimelineInstant`).

### Compacting a `mat-form-field` needs `::ng-deep` — component `styles` won't reach it

**The trap.** A stock `mat-form-field` is ~56 px tall, which is too much for a
narrow palette row. Targeting its internals (`.mat-mdc-text-field-wrapper`,
`.mat-mdc-form-field-infix`, `.mat-mdc-select-value`) from the host component's
`styles` compiles fine and does nothing: with emulated view encapsulation every
rule is scoped by the host's attribute, and those elements belong to Material's
own components, so they never carry it. The field just stays full size, with no
warning.

**What to do instead.** Scope the rule to your own wrapper and pierce it with
`::ng-deep`, which is how the repo already does it (the Feature Browser's search
field in `feature-browser-dialog.css`, the Time palette's speed select in
`chart-time-dialog.ts`):

```css
._ap-speed ::ng-deep .mat-mdc-form-field-infix {
  min-height: 30px;
  padding-top: 6px;
  padding-bottom: 4px;
}
```

Keep the leading own-class selector — a bare `::ng-deep .mat-mdc-…` is global and
restyles every field in the app.

### Component surfaces styled from `--mat-sys-*` tokens go light in dark mode

**The trap.** FSK's Material theme is built with `define-theme` +
`all-component-themes` (`app-theme.scss`), which emit the `--mat-*` / `--mdc-*`
*component* tokens but **not** the Material-3 `--mat-sys-*` *system* palette
(`--mat-sys-surface`, `--mat-sys-on-surface-variant`, `--mat-sys-primary-container`,
…). A component that styles its own surfaces from `var(--mat-sys-surface, #fff)`
therefore always resolves to the **light fallback** — in *both* themes. It looks
right in the default light theme and under night mode (a global filter), so the bug
is invisible until someone opens it in the real dark theme: the app flips the dialog
chrome dark (via the component tokens, which *do* switch) while the component's own
surfaces, borders and text stay light — a white panel inside a dark dialog,
black-on-dark prose (Feature Browser issue #566).

**What to do instead.** Don't lean on `--mat-sys-*` for component-owned styling.
Dark mode is signalled by the `.dark-theme` class FSK adds to the CDK overlay
container (`app.component.ts`, `setDarkTheme()`), an *ancestor* of dialog content —
so reach it from an encapsulated component with `:host-context(.dark-theme)` and
supply the dark surface/text/border values there, leaving the light fallbacks for
the default theme. Don't treat dark mode as an edge case: iOS Safari follows the
system appearance and much of FSK's audience runs it on an iPad or iPhone, so this
path is exercised by real users constantly — verify any new panel or dialog in
**both** the light theme and OS dark mode before calling it done.

### Placing overlays / editing features in a non-primary world copy

**The trap.** OpenLayers pans horizontally without limit and renders every world
copy (wrapX), but the *interaction* code doesn't automatically follow. Two ways it
bites:

- **Popover placement.** `toLonLat()` normalises a click to `[-180, 180]`, throwing
  away *which* copy the user was looking at; `fromLonLat()` then rebuilds the
  overlay in the primary world, a world-width away from the feature clicked. (The
  same is true for a vessel/measure overlay that keeps updating.)
- **Vertex editing.** OL `Modify` hit-tests the feature's **raw geometry in
  view-space** and ignores world copies — its `wrapX` option only wraps the *sketch
  overlay*, not the segment rBush (`node_modules/ol/interaction/Modify.js` never
  reads `wrapX_`). So a vertex clicked in another copy matches nothing.

The seductive-but-wrong fix for editing is to shift the feature by the *clicked
world's* offset, `round(clickX / worldWidth)`. It fails for routes, because a route
that crosses the antimeridian is stored **unwrapped** (vertices past ±180). Clicking
its east end — rendered just past +180 — rounds to "world +1" and jumps the whole
route a world off-screen, so only half of it stays editable. This is the exact bug
that shipped in the first cut of #576.

**What to do instead.** Keep an explicit split between **render space** (EPSG:3857,
world-copy-aware — placement and hit-testing) and **data space** (canonical WGS84 in
`[-180, 180]` — everything stored/streamed). Carry a render-space **world offset**
and apply it only in Mercator; never let it become a lon/lat (it would leak an
out-of-range coordinate to the server). Concretely:

- Overlays: pass the click's `worldOffset` to `ol-overlay` and add it to the Mercator
  position; the canonical `position` is unchanged.
- Editing: align the feature to the copy the user clicked **by its extent centre**,
  not the click's absolute world — `worldCopyOffset(clickMercX − featureCentreX, W)`.
  That is 0 when you click the base rendering (even one drawn past ±180) and a whole
  world only for a genuine clone. A whole-world shift is visually transparent under
  wrapX, adds no vertices, and normalises back on save.

The shared helpers (`worldCopyOffset`, the event `worldOffset`, `ol-overlay`'s
`worldOffset` input) and the render-vs-data-space rule are in `AGENTS.md` and #576 —
route new placement/hit-test code through them rather than re-deriving with
`toLonLat`/`fromLonLat` or `±360` shifts.

### A map extent is not API bounds — normalise it before it leaves the host

**The trap.** `olMap.getMapExtent()` (`calculateExtent` transformed to EPSG:4326,
also what `app.mapExtent` holds) looks like a ready-made lon/lat box to hand to an
extension or a server query. It isn't, in two ways:

- **It runs past ±180.** OpenLayers lets the view scroll round the world without
  limit, and the extent follows. The centre OL reports is normalised, the extent is
  not: after panning a few times at low zoom, a view of the Americas came back as
  `[219.3, -64.3, 399.3, 44.8]` with centre `-50.7`, a centre outside its own box.
  Before #848, `map.getView` / `map.view` passed exactly that to extensions, and a
  Signal K API rejects or matches nothing for longitudes like that. A view
  straddling 180° is `[174.3, …, 185.5, …]`, never `west > east`.
- **On a rotated (heading-up) map it is the box *around* the turned viewport.** At
  45° it covers roughly twice what is on screen, so an "is this in view?" test
  built on it says yes for things in the box's corners.

**What to do instead.** Treat the extent as render-space data and convert at the
boundary, as with the other world-copy traps above:

- Reporting a box to anything outside the map (an extension, the server, a URL):
  `normalizeBounds` from `signalk-plotterext-bus` gives `[west, south, east, north]`
  with longitudes in range and `west > east` across 180°, the convention in the
  Plotter Extensions spec (*Map view → Bounding boxes*) and the Track API.
- Fitting the map to a box, or testing a box against the view: use `fitBbox` /
  `bboxInView` in `src/app/lib/map-fit.ts`. They handle `west > east`, world copies
  and rotation, and `fitBbox` caps a single-point box at `FIT_MAX_ZOOM`. Don't
  average `west` and `east` for a centre, or take `east - west` for a width; both
  are wrong for a box crossing 180°.
- If "in view" must be exact on a rotated map, test against the rotated viewport
  (e.g. project the box's corners with `map.getPixelFromCoordinate`), not the
  extent. The Track history window accepts the extent's over-coverage by design.

### Adding a map-click behaviour alongside an OL `Modify`/`Draw` interaction — don't guard on `e.features`

**The trap.** When you add a `mapSingleClick` handler that must only fire when the
click *misses* a feature an OL interaction is already editing (e.g. "extend a route
by clicking open water, but leave clicks on the route to `Modify`"), the obvious
guard is the click event's own `e.features` — it's right there on the event. But
that list is built with the map's feature-selection tolerance
(`hitToleranceForPointer`, mouse **5**px / touch **15**px), while OL `Modify` acts
within its *own* `pixelTolerance` (**default 10**). Guard on `e.features` for a
mouse pointer and a click 6–10px from the line falls in the gap: `Modify` inserts a
vertex **and** your handler also fires — a double action from one click.

**What to do instead.** Run your own hit-test with a tolerance **≥ Modify's
`pixelTolerance`** — `this.olMap.getMap().getFeaturesAtPixel(e.pixel, { hitTolerance: 10 })`
(bump to the touch value for touch pointers) and match the edited feature by id.
`getFeaturesAtPixel` is world-copy aware, so it matches what the user sees under
wrapX. The same reasoning applies to any interaction with a configurable
`pixelTolerance`: reconcile *your* guard tolerance with the *interaction's*, not
with the map's selection tolerance. (Introduced with the route-extend feature,
#598.)

### A guard for "this gesture already acted" cannot be scoped to the gesture

**The trap.** Sooner or later a map click handler needs to know that the pointer
gesture producing it *already did something* — "the release that just deleted a
vertex must not also extend the route" (#608). The instinctive lifetime for that
marker is set-it-when-it-happens, clear-it-on the next `pointerdown`: one gesture,
one flag, tidy. It is silently racy.

OpenLayers dispatches `singleclick` on a **250 ms timer** (`MapBrowserEventHandler`),
and *nothing cancels that timer at `pointerdown`* — only the **next release**
collapses it into a `dblclick`. So a fast follow-up press starts a new gesture while
the previous gesture's click is still pending: the `pointerdown` clears the marker,
then the delayed click arrives and reads `false`. The guard silently does nothing,
and only for users who tap quickly — which is exactly the user deleting several
vertices in a row.

**What to do instead.** Let the marker outlive its gesture and retire it where the
*click* resolves, not where the next gesture starts. A gesture resolves as exactly
one of:

- **`singleclick`** — clear it after emitting, so consumers have read it first;
- **`dblclick`** — which cancelled the pending `singleclick`, so nothing else will;
- **a drag** — `dragging_` is sticky for the whole gesture and gates click
  emulation, so **a gesture that has dragged emits no click at all**, leaving its
  own marker with nothing to consume it.

**Scope that last one to the gesture that set the marker.** Drag and click are
mutually exclusive *within a gesture*, but not across gestures: a **later** gesture
can start dragging while the earlier delete's `singleclick` is still pending —
delete a vertex, then immediately pan the chart — and an unconditional clear on
`pointerdrag` retires a marker that was never consumed, so the pending click acts
anyway. Clear on drag **only** when the dragging gesture is the one that set the
marker.

Per-gesture identity has to come from your own side. `click`/`singleclick`/
`dblclick` all carry `MapBrowserEventHandler`'s `down_` clone as `originalEvent`,
so they can be correlated with each other — but a marker set *mid-gesture* (a
long-press) has no access to it, and `down_` is a fresh `new PointerEvent(...)`, so
an expando you attach to the DOM `pointerdown` does not survive into it. Stamp a
monotonic gesture id yourself at `pointerdown`, record it alongside the marker, and
compare.

More generally — **any** state you want a delayed map event to read must not be
cleared by a *later* input event, because on this map "later input" can precede
"earlier event". When in doubt, read OL's `MapBrowserEventHandler` for the event
you depend on: whether it is timer-delayed, and what actually cancels it.

### Suppressing a map click in `ol-map`: `Draw` still acts on the release

**The trap.** When a pointer gesture shouldn't count as a tap (a long-press
already delivered as a right-click, say), the obvious fix is to drop its `click` /
`singleclick` inside `ol-map`, so no consumer ever sees it. But OpenLayers'
interactions don't listen to those events: `Draw.handleUpEvent` adds a vertex on
pointer release, with no duration check, whether or not anyone hears the click.
Freeboard's own route state is synced *from* the click: `onDrawClick()` copies the
sketch into `mapInteract.measurementCoords` on `singleclick`. So drop the click and
the sketch gains a point that the route editor never records. The distance is short
one leg, and Finish stays disabled on a two-point route. Nothing errors, and the
next normal tap quietly resyncs it, which makes it hard to see by hand. (This
happened on #1593 and was caught in review.)

**What to do instead.** Don't decide in `ol-map` whether a click counts. Tag it
(`FBClickEvent.heldPress`) and let `fb-map` decide per mode. While drawing, the
release must still reach `onDrawClick()`. A pick, bearing-and-distance, or a press
that opened no menu may also need it as the only way to act. Before suppressing any
pointer event, check which active interactions handle the same gesture through their
own `handle*Event`, and what app state is synced from the event you're about to drop.

### `moveend` means "the view changed", never "the user did something"

**The trap.** A feature that should respond to the user panning or zooming reads
naturally as "act on `moveend`" — that is when a gesture settles, so it looks like
the gesture's event. It is not. `moveend` fires for *any* view change, including
ones the app makes itself, and on this map one of those fires continuously:
`rotateMap()` runs on every vessel update and is **not** gated on follow mode, so
a **heading-up** chart re-rotates on each heading change and every rotation ends
in its own `moveend`.

Anything that treats each `moveend` as fresh user activity therefore never settles
while the boat is under way. In #714 that was an idle countdown restarted on every
`moveend`: it was pushed out roughly once a second and the feature simply never
fired.

**Why it survives testing.** A bench vessel has a steady heading, so no rotations
occur, no spurious `moveend`s fire, and the feature works perfectly. The bug is
visible *only* on a moving vessel in heading-up — a combination no local test
reproduces by default.

**What to do instead.** Decide from *what changed*, not from the event arriving.
Centre or zoom changed → the user; rotation alone → not the user, since rotating
moves neither. Compare against the previous `moveend`'s values:

```ts
export function isRefollowActivity(
  move: { lonlat?: number[]; zoomChanged?: boolean },
  previousCenter?: number[] | null
): boolean {
  if (move.zoomChanged === true) return true;          // user zoomed
  if (!previousCenter || !move.lonlat) return false;
  return (
    move.lonlat[0] !== previousCenter[0] || move.lonlat[1] !== previousCenter[1]
  );
}
```

**Testing the centre also beats listening for the gesture.** The obvious
alternative — take the pan from `pointerdrag` instead — silently misses
OpenLayers' `keyboardpan`: the arrow keys move the view and fire `moveend`, but
emit no `pointerdrag` and change no zoom. That is reachable here, not dead code
(the map div carries `tabindex="-1"` and `focusMap()` runs after most toolbar
actions). Reading the *result* covers every pan mechanism at once; subscribing to
one input device covers only that device. Keep a `pointerdrag` hook alongside it
only for what the result cannot tell you — it fires *mid*-gesture, before any
`moveend`, so a slow drag cannot time out under the user's finger.

**When you cannot reproduce a map bug locally, check your vessel is moving before
concluding the theory is wrong.** Diagnosing #714 cost an extra round because a
poll of centre and zoom showed a perfectly static map, which read as "the map is
not moving, so spurious `moveend`s are not the cause" — but centre and zoom are
exactly the two quantities a rotation does *not* change. The measurement excluded
the thing being measured.

### A label that follows the pointer swallows the click it is labelling

**The trap.** A live readout drawn at the cursor (a measure label, a distance
popover) is an `ol-overlay`, and OpenLayers overlays stop events by default: their
element sits in the overlay container OL excludes from map interactions, so a press
that lands on it never reaches the map. A label anchored at the pointer sits right
next to it: a `top-center` popover's arrow covers the pixels just above the anchor.
So a mouse that drifts even a pixel upwards before the click puts the press on the
label, and the click meant for the map — "place the end point here" — silently does
nothing. It reproduces only some of the time, and **never on touch**: a finger has no
hover, so nothing follows it to get in the way. That combination reads as a flaky
mouse, not a layout bug. (#977, the Bearing & Distance tool.)

**What to do instead.** While a label follows the pointer, make it click-through —
`[style.pointer-events]="following ? 'none' : null"` on the popover host (the value
is inherited) — and restore it once the label is fixed and has buttons to press.
Check a suspect pixel with `document.elementFromPoint(x, y)` in the console: a
`DIV.arrow` or popover element where you expected the map's `CANVAS` is this trap.
Remember that the overlay's anchor, not the popover box, is where the pointer is.

### New UI floating over the map: tell the widget overlay's press-and-hold to ignore it

**The trap.** The plotter-extension widget overlay (`widget-overlay.component.ts`)
listens for `pointerdown` on the whole **document**, in the capture phase, not on
its own elements. A press that stays within 15px for 1.5 s on an empty cell of a
widget anchor area (every corner but the top-left, plus top and bottom centre)
opens the *Add widget* picker whenever an installed extension offers an addable
widget there. It skips only the
app chrome named in one `closest(...)` selector in `pointerDown()`: dialogs,
buttons, toolbars, placed widget cells, the filter chips, extension windows. Any
new floating UI is not on that list, so a press-and-hold on it opens the picker.
Nothing near your component hints at this, and you won't see it on a dev server
with no widget-providing extension installed. It surfaced on the movable route
navigation panel (#1173), where holding still is exactly how a touch user picks
the panel up.

**What to do instead.** When you add UI over the map that people press or hold
(a draggable panel, a long-press control, a palette), add a selector for it to
that `closest(...)` list, as `[fbMovablePanel]` and `.fb-pe-window` are. Buttons
are already covered by `button`, so a plain button needs nothing.

### Adding a draggable handle to the map — three things a `PointerInteraction` won't do for you

**The trap.** The pattern for a handle the user drags on the chart is an OL
`PointerInteraction` whose `handleDownEvent` hit-tests the handle and returns `true`,
which claims the gesture so the chart doesn't pan (the radar guard-zone editor and
the Bearing & Distance end point both do this). It works with a mouse on the first
try, and then fails in three ways that tests and a desktop won't show:

- **A finger resting on the handle opens the chart menu.** A touch that pauses
  about half a second before it moves is a long-press. The browser fires a native
  `contextmenu` at the OS long-press timeout, and the map component runs its own
  500 ms hold timer that is only cancelled after the finger has moved 15 px. Either
  one opens the chart menu on top of the drag. On an iPhone this happened about half
  the time, depending on how long the finger paused.
- **Any mouse button grabs it.** `PointerInteraction` has no button condition, so a
  right-click on the handle claims the press. Where `contextmenu` fires on press
  (macOS, Linux) the chart menu then never opens; on Windows it opens after the
  release. The behaviour differs by platform and is hard to spot.
- **An aborted drag keeps receiving drags.** If you cancel the drag yourself (say a
  second finger joins, so you put the handle back), OL still considers the gesture
  in progress until a `pointerup`, and keeps calling `handleDragEvent` for every
  move of either finger. If the handler's state was cleared by the abort, each of
  those calls runs against `undefined`.

**What to do instead.**

- Set the shared held-handle flag while the handle is held:
  `setHandleDrag(map, pointerId)` on grab, `setHandleDrag(map, null)` on release,
  abort and destroy (`ol/lib/handle-drag.ts`). The map component drops both the
  native `contextmenu` and its own hold for as long as it is set.
- Grab only the primary action:
  `if (!primaryAction(e) || !onHandle(e)) return false;` (`primaryAction` from
  `ol/events/condition`).
- Return early from `handleDragEvent` once the drag has been aborted, and test
  that with more than one drag after the abort: a single drag passes either way.

`ol/lib/navigation/layer-bearing-line.component.ts` and its spec show all three.
(#980)

### A file input's `accept` filter can grey out the very files it names on iOS

**The trap.** Desktop browsers filter an `<input type="file">` picker by extension,
so `accept=".gpx,.json"` does what it says. iOS doesn't. Safari maps each `.ext`
entry to a system file type (a UTI) and hands the Files picker those types, so any
extension iOS has no type for is greyed out — **the file the filter names becomes
unselectable**. `.gpx` is one of them, and Import could not load a GPX route on any
iPhone or iPad until #828.

The obvious fix trades that for a second iOS problem: **removing `accept`** makes the
file selectable, but an empty filter makes Safari open a Photo Library / Take Photo
menu before the Files picker — an extra tap, and photo options that make no sense
for the input. Nothing in the test suite or a desktop browser shows either problem;
only a real device does.

**What to do instead.** On iOS, keep the filter and append
`application/octet-stream`. iOS resolves it to the generic data type every document
conforms to, so the file stays selectable, and with no image or video type in the
list Safari goes straight to Files. `ap-file-input` already does this
(`effectiveAccept()` in `src/app/lib/components/file-input.component.ts`), so any
picker built on it is covered. Two things follow: validate the file by its
**content**, not the extension, since iOS will now hand over any file the user
picks; and test a new picker on an actual iPhone or iPad.

### A `matTooltip` inside a scrolling list stops touch scrolling

**The trap.** On iOS and Android, `MatTooltip` sets `touch-action: none` on its host
element, so the browser won't start a scroll from it. It does this for the default
`matTooltipTouchGestures="auto"` too, not only for `"on"`
(`_disableNativeGesturesIfNecessary()` in Material's tooltip). Put a tooltip on each
row of a scrolling list (a full-name tooltip on a cut-off label is the usual case)
and a swipe that starts on that element doesn't scroll. It looks like the drag-and-drop
problem from #946/#947, and fixing the drag handles alone doesn't cure it: in the Build
Route lists (#948) the handles were fixed and a swipe on a waypoint name still didn't
scroll. A unit test won't show it either, because jsdom isn't a touch platform and the
tooltip never applies the style there.

**What to do instead.** Give a tooltip inside scrolling content
`matTooltipTouchGestures="off"`. That also turns off the long-press that showed it,
so if touch users need the text (a name the column cuts off), show it on tap instead:

```html
<div
  [matTooltip]="item.name"
  matTooltipTouchGestures="off"
  #nameTip="matTooltip"
  (click)="nameTip.toggle()"
>
```

Tooltips on small buttons are fine as they are. A swipe rarely starts on one, and a
button doesn't need to scroll.

### Styling one map layer from another: read the live features, and mark in-place edits changed

**The trap.** Sooner or later one map layer has to style itself from another's state.
In #991, a route point hides its marker where a waypoint's icon already covers it, and
a waypoint hides its icon at a route's start or end. The obvious source is the other
layer's `@Input` data (`skres.routes()`, `skres.waypoints()`). It looks right and passes
every static test, but it is wrong for as long as an edit is in progress. OL `Modify`
moves the rendered features themselves, and nothing reaches the resource data until the
edit is saved. So the two layers disagree mid-edit: a route end dragged off its waypoint
still hides the waypoint's icon, and extending a route past a linked end hides both
markers.

A second trap sits under the first. `onModifyStart` (`fb-map.component.ts`) hands the
route feature's own `pointMetadata` array to `mapInteract.draw.forSave.coordsMetadata`.
`updateCoordsMeta` then rewrites that array **in place** at `modifyend`: it inserts and
removes entries, and its MOVE branch unlinks a moved point from its waypoint. Mutating an
array fires no feature event. The canvas vector renderer reuses its cached replay until
the source revision or the resolution changes, so any style that reads `pointMetadata`
shows the pre-edit state until the next zoom. Mid-drag, the metadata also lags the
geometry: Modify inserts a vertex on pointerdown, but the vertex's metadata entry only
arrives at `modifyend`, so index `i` in the geometry and index `i` in the metadata stop
matching for the length of the drag.

**What to do instead.**

- Have each layer's style function read the other layer's **features** on the same OL
  map, not its inputs. Re-render the other layer on this layer's feature events
  (`addfeature`, `removefeature`, `changefeature`, `clear`). Never listen for `change`:
  calling the other source's `changed()` fires `change`, so the two would ping-pong.
- After changing `pointMetadata` in place, call `feature.changed()`. `applyModifyEnd` now
  does this.
- When you need a route's end point mid-drag, read its link from the last metadata entry,
  not the entry at the last vertex index. Modify only ever inserts between two vertices.

#993 is the worked example (`route-waypoint-overlap.ts`).

### Targeting a waypoint on the map: hit-test the drawn marker, not its position

**The trap.** A feature that acts on "the waypoint the user pointed at" invites a
distance test: is the pointer within N pixels of the waypoint's position? It passes
every spec and fails in use. A waypoint's icon is a pin whose *tip* marks the
position, so the icon stands above the point, and a user aiming at a waypoint aims at
the icon's body. Those clicks land 10–20 px from the position, outside any sensible
radius around it. In #995, route-point snapping built on the distance test missed
two waypoints in a row at zoom 13, even though both clicks were on the markers.

**What to do instead.** Hit-test the markers as drawn, as map clicks do:
`map.forEachFeatureAtPixel(pixel, cb, { hitTolerance, layerFilter })`, with the
filter limited to the waypoint layer. `isWaypointSource()` in
`ol/lib/resources/route-waypoint-overlap.ts` recognises that layer's source. Keep a
distance test as a fallback only, for a marker whose icon hasn't rendered yet. Note
that hit detection includes the name label, so a click on a label counts as a click
on its waypoint. That matches what a map click does.

### Recognising a map feature by its id: the own vessel is `vessels.<urn>`, not `vessels.self`

**The trap.** Map features are told apart by the prefix of their id (`waypoint.`,
`ais-vessels.`, `atons.` …; see `processMapClick` in `fb-map.component.ts`). The own
vessel looks as if it should be `vessels.self`, the context Signal K accepts for it,
and a check for that literal id passes every spec written the same way. On the map it
never matches. The own vessel's feature id is `app.data.selfId`, the context the
server sends in its hello: `vessels.urn:mrn:imo:mmsi:…` (or a UUID form). In #1107
the first cut of `map/map-targets.ts` accepted only `vessels.self`, so actions never
reached the own boat, with every test green. A fresh review caught it before the PR.

**What to do instead.** Treat any `vessels.*` id as the own vessel, as
`processMapClick` and `formatPopover` do. AIS vessels are `ais-vessels.*`. In a spec,
use a realistic self id such as `vessels.urn:mrn:imo:mmsi:338123456`, never
`vessels.self`, so the test exercises what the map really draws. The same applies to
any id you match on: read where the layer sets it (`[id]=` in
`fb-map.component.html`) rather than assuming it.

### Changing the coordinates of events an OL `Draw` sees — keep each gesture consistent

**The trap.** Snapping (or any other adjustment of the pointer) is naturally written
as "rewrite `evt.coordinate` and `evt.pixel` on each event, then call `Draw`". It
works for a quick mouse click and silently drops clicks otherwise, because Draw
decides "click or drag?" by comparing the pixel it stored at the press (`downPx_`)
with later pixels against `clickTolerance` (6 px). Three cases break that test:

- **A held press.** `Draw.handleDownEvent` arms a `dragVertexDelay` timer (500 ms).
  When it fires, it builds a *fresh* `MapBrowserEvent` from the raw browser event and
  passes it straight to the private `handlePointerMove_`, bypassing `handleEvent`, so
  your adjustment never sees it. The snapped press pixel and the raw replayed pixel
  differ by more than 6 px, Draw concludes it was a drag, and the release adds
  nothing. A finger resting half a second on a waypoint did exactly that.
- **One end snapped, the other not.** A release just outside the snap area, after a
  press inside it, puts the two pixels more than 6 px apart. The same happens the
  other way round.
- **An offset recomputed during the gesture.** A slipping finger pans the map
  (DragPan still gets the gesture), which moves the snap target's screen position
  along with the finger. Recompute the target's pixel at release and the slip counts
  twice: a 4 px slip reads as 8 px.

It can also go the other way: if both ends snap to the same target, a short drag
starting and ending on one marker reads as a click and adds a point.

**What to do instead.** Decide the adjustment once, at `pointerdown`, and fix its
pixel offset there. Shift *every* pixel of that gesture by the same offset, so Draw's
click test sees exactly the raw distances. Place the point by changing the
*coordinate*: a release within `clickTolerance` of the press lands exactly on the
press's target. Wrap Draw's private `handlePointerMove_` as well, so the timer's
event gets the same treatment, and have a spec assert that the field exists so an OL
upgrade that renames it fails the suite. `WaypointSnappingDraw` and `withPressSnap`
(`ol/lib/interactions/interaction-draw.component.ts`, `ol/lib/waypoint-snap.ts`) are
the worked example, and their spec drives a real `Draw` through held, slipped, panned
and dragged gestures. A `Modify` vertex drag is simpler: snap only in
`handleDragEvent`, never the press, so the press still grabs the vertex under the
pointer.

---

### Redrawing an OL image layer: a static `ImageSource` keeps its first resolution

**The trap.** A map layer drawn from one picture (radar, a plugin image overlay)
looks simplest as a single `ImageSource` whose loader is `createLoader()` from
`ol/source/static`. You keep the picture's extent in a mutable array, update the
array and the image, and call `source.refresh()` for each new picture. It works
while the scale stays put, and then quietly stops working:

- `createLoader()` computes the image resolution, `getWidth(extent) / image.width`,
  **once**, when the image first loads.
- A static source (a loader that takes no arguments) keeps returning that same
  `ImageWrapper`. `ImageSource.refresh()` is `Source.refresh()`, which only calls
  `changed()`; it never reloads.

So the extent updates in place but the resolution doesn't. While extent width ÷
image width stays the same (a pan, a rotation, a new picture at the same zoom)
everything looks right. As soon as that ratio changes (a zoom, a radar range
change) OL draws the picture at the first resolution. At a big enough change it is
off-screen or a few pixels wide, so the layer seems to vanish while the layer is
visible, its source reports `ready`, and the canvas holds the right pixels. In #1008
an overlay disappeared after zooming out to the world and back. `layer.getRenderer()
.image.getResolution()` showed the old zoom's 8.7 m/px at a view of about 35 m/px.
The radar layer uses the same pattern (#1009).

**What to do instead.** Give each new picture its own static `ImageSource`, built
from a copy of that picture's extent, and swap it in with `layer.setSource()`. OL
keeps drawing the previous image until the new source has loaded, so the swap
doesn't flicker. `frameSource()` in
`src/app/modules/map/ol/lib/plugin-overlay/frame-bitmaps.ts` does this. A transferred
`ImageBitmap` can be the image itself: OL accepts any `ImageLike`, so there is no
need to copy it into a canvas.

If the picture is an `ImageBitmap` you `close()`, close the previous one by what the
renderer draws (`renderer.getImage()`), not by when the new source loads. OL loads a
source only while it renders the layer, which it doesn't do while the layer is
hidden, mid-gesture or in a background tab, so closing on load lets bitmaps pile up.
`FrameBitmaps` in the same file keeps at most two.

### Restyling through ol-mapbox-style: give the style object an `id`

**The trap.** To change one layer of a style already applied with ol-mapbox-style's
`stylefunction`, the documented call is `updateMapboxLayer(mapOrGroup, layer)`. It
finds the style on `mapOrGroup.get('mapbox-style')`, clears that layer's compiled
expressions, and re-runs the style function with the arguments it saved at setup.
It finds those arguments by the style's id. A style object with no `id` is numbered
by a module-level counter that **starts at 0**. Its own check is `if (!glStyle.id)`,
so the style numbered 0 is renumbered on the next lookup. The saved arguments are
then under a key that is never asked for again.

`updateMapboxLayer` doesn't fail. It falls back to `layer.changed()`, which
re-renders with the old style function, so the change is silently ignored. It only
hits the **first** style ol-mapbox-style sees in the page. That is the first vector
chart, or, for a user with only raster charts, whatever comes next: in #1022, the
first vector layer of a plugin's data overlay ignored every `overlay.setLayer` and
`overlay.setState`, while its other layers restyled fine.

**What to do instead.** Give every style object you hand ol-mapbox-style a truthy
`id` of your own, unique per object (`fsk-data-overlay-${++seq}`): its compiled-
expression and filter caches are keyed by it. A test that only checks the style
object was mutated won't catch this. Assert on what `layer.getStyleFunction()`
returns, from a test that runs first in its file, so its style is the first one the
module sees. The opposite mistake costs too: a fresh style object per change avoids
the lookup, but leaves an entry in ol-mapbox-style's module-level caches every time.

### Pre-resolving MapLibre `global-state` for ol-mapbox-style: don't make it a literal

**The trap.** ol-mapbox-style evaluates expressions with only zoom and distance from
centre, so `["global-state", name]` always evaluates to null there. The obvious
workaround is to substitute the value before applying the style, as `["literal",
value]`. That changes when the value is type-checked. MapLibre types
`global-state` as `value` and checks it at runtime: a wrong type (or an unset
variable, which is null) is an evaluation error, and the property quietly falls back
to its default. A literal is typed when the expression compiles, so the same value
becomes a **compile** error. ol-mapbox-style compiles lazily inside the style
function and throws, from the render loop, freezing the whole map (as noted for
charts at `isUnevaluableByOl` in `chart-utils.ts`). A literal also loses MapLibre's
coercions: a number in `text-field` reads as text in MapLibre but fails to compile
as `["literal", 5]`.

**What to do instead.** Substitute `["get", name, ["literal", { [name]: value }]]`.
`get` is typed `value` like `global-state`, so the parser inserts the same
coercions and assertions MapLibre would. It is also always an expression, so a
filter like `["==", ["global-state", "mode"], "a"]` doesn't turn into the legacy
`["==", key, value]` form, which a bare string would. The style-spec still folds a
constant like this when it compiles, so a value that is really the wrong type still
fails. Run each resolved paint/layout property that used `global-state` through
`isUnevaluableByOl`, and drop the ones that fail: that draws their default, as
MapLibre does. ol-mapbox-style already catches filter compile errors (they evaluate
to false), so filters need nothing extra. See `olStyleLayer` in
`src/app/modules/map/ol/lib/data-overlay/style-to-ol.ts`.

### Clearing a timer: `clearTimeout` for a timeout, `clearInterval` for an interval

**The trap.** In a plain browser, `clearTimeout` and `clearInterval` are
interchangeable: both kinds of timer share one pool of ids, and either call cancels
either kind. It's tempting to keep one handle field and clear it with whichever call
is to hand. Freeboard runs under Zone.js (`provideZoneChangeDetection` in
`main.ts`), and Zone patches each pair separately, with its own table of the tasks
it's tracking. Call `clearInterval` on a `setTimeout` id, and Zone doesn't find the
id in its interval table. It passes the call to the browser, which cancels the
timer, but Zone's task is never cancelled. The callback never runs, so nothing
looks wrong, but Zone counts the task as pending forever. The zone then never
reports stable, so `fixture.whenStable()` and anything waiting on
`ApplicationRef.isStable` waits indefinitely. CodeRabbit caught this in the
auto-advance countdown (`timer-button.component.ts`, #1155), which starts a timeout
for a zero delay and an interval otherwise. The first version cleared both with
`clearInterval`, under a comment saying that was fine.

**What to do instead.** Keep a separate handle for each kind of timer, and clear
each with its matching call. A shared `stopTimer()` that checks and clears both
handles is simplest.

### Recognising a unit by its symbol: the server can rename the symbols

**The trap.** `Convert.getSymbol()` looks like a fixed table (`foot` → `ft`,
`naut-mile` → `nmi`), so recognising a unit someone wrote by name, by matching it
against those symbols, looks safe. It isn't. When the server's Unit Preferences are
in use, the facade copies the server's symbols into that table with
`Convert.setSymbol()`, and a server can define `foot` with the symbol `foot`. On such
a server every depth reads `2.0foot` (the tide widget too), and the symbol `ft` that
a template view's `{{depth|ft}}` names matches no unit any more. In #1469 this only
showed up against a real server, never in a spec.

**What to do instead.** Resolve a unit in this order: its name (`foot`, `kn`, the
Unit Preferences unit id), then the current symbol, then a fixed list of common
abbreviations that `setSymbol()` can't change. `viewUnit()` in
`skresources/templates/template-display.ts` does this. In a spec, also cover a
renamed symbol (`Convert.setSymbol('foot', 'foot')`, restored afterwards).

### Starting Modify outside the popover: narrow `draw.features`, then let the map do it

**The trap.** A Move button somewhere other than the map popover (an info panel, a
details dialog) is easy to write as "call `mapInteract.startModifying()` on
`draw.features`", since that collection already holds what the user tapped. It has
two problems, and both pass every spec:

- **The collection can hold more than the target.** `processMapClick` pushes every
  listed feature under the tap, then removes some from the *list*: hidden track
  times, the destination flag, a duplicate trail. They stay in the *collection*. A
  tap on a waypoint beside the boat's trail lists only the waypoint, but `Modify`
  gets the trail too, and a drag can grab the trail instead of the waypoint.
  `featureListSelection()` narrows the collection; a single-entry list never goes
  through it.
- **`startModifying()` alone skips the map's own preparation.** The popover's Move
  runs `FBMapComponent.modifyFeature()` first. That brings a feature tapped on the
  split view's second pane onto the main chart, and shifts the edit into the world
  copy the user tapped (see *Placing overlays / editing features in a non-primary
  world copy* above).

**What to do instead.** Narrow `draw.features` to the target feature (by id), then
ask the map to run the same Move the popover does. In #1469 the map publishes
the resource its last tap opened (`mapInteract.tapped`) and answers
`mapInteract.moveTapped` with `modifyFeature()`, and `startWaypointModify()` in
`resources.service.ts` does both steps. Offer Move only for that tapped resource.
Details opened from a list have no tapped feature to edit. `startNoteModify()` still
calls `startModifying()` directly and has the second problem.

### A shared icon template lands in Material's label, not its icon slot

**The trap.** Material buttons and menu items place a `mat-icon` by content
projection: `mat-button` and `mat-menu-item` each have an icon slot
(`select="mat-icon, …"`), and everything else goes into the label. Projection
is decided from the *caller's* template, so an icon drawn through a shared
`<ng-template>` and `ngTemplateOutlet` is not a `mat-icon` as far as the slot is
concerned. It lands inside `.mdc-button__label` (or the menu item's text span)
and loses the icon spacing. Adding `ngProjectAs="mat-icon"` to the
`ng-container` doesn't help: it has no effect through the outlet, in either
the structural (`*ngTemplateOutlet`) or the bound form. Nothing errors and the
icon still draws, so it passes a casual look. CodeRabbit flagged it on #1497,
whose first version drew extension action icons this way.

**What to do instead.** Draw the icon inline in an `@if` / `@else` whose every
branch has a single root `<mat-icon>`. A control-flow block with one root
element projects into the matching slot. Accept the few duplicated lines over
the shared template:

```html
<button mat-button (click)="choose(a)">
  @if (symbolIcon(a); as svgIcon) {
    <mat-icon [svgIcon]="svgIcon"></mat-icon>
  } @else {
    <mat-icon>{{ a.action.icon || 'extension' }}</mat-icon>
  }
  {{ a.action.title }}
</button>
```

To check it in a spec, assert that the icon is **not** inside the label:
`expect(button.querySelector('.mdc-button__label mat-icon')).toBeNull()`.

### Judging a direction on screen in heading-up: use the target rotation, not the view's

**The trap.** Anything that depends on where a feature points *on screen*, rather
than on the map, needs the heading plus the map's rotation. The obvious source for
the rotation is the OpenLayers view (`view.getRotation()`, or a `change:rotation`
listener). In heading-up mode that value trails the heading, in two ways:

- **With animation on**, `view.directive.ts` glides the view to its new rotation
  over most of the interval to the next update, while a vessel's heading input
  changes at once.
- **With animation off**, the `olView` directive on `ol-map` sets the new rotation
  in its own `ngOnChanges`, before child layers such as `fb-vessel` receive the
  new heading, so a rotation listener sees the old heading with the new rotation.

Either way the on-screen angle is briefly off by the whole heading step. In
heading-up the bow should stay at straight up, but a boat turning 10°/s with 1 Hz
updates, or one recovering from a data gap, knocks it well off for a moment, and
logic with a threshold reads that moment as real. The first cut of #1508 chose a
left- or right-facing own-vessel icon this way, and it flipped to the direction of
every hard turn.

**What to do instead.** Use the rotation the map is being *set to*: `fb-map`'s
`mapRotation()` signal, which is what feeds the view's `[rotation]` input. In
heading-up it is updated in the same `onVessels()` pass as the vessel data, so a
layer that takes it as an input gets the heading and the rotation in the same
change. Nothing else turns the view (Freeboard has no rotate gestures, see
`mapInteractions()` in `mapconfig.ts`), so it is the whole truth. The same lag is
why `centerVessel()` passes `mapRotation()` to `calcMapCenter` instead of
`app.mapViewRotation` (#715).

### A list rebuilt with new entries: track its rows by id

**The trap.** `*ngFor` and `*cdkVirtualFor` track rows by object identity unless you
give them a `trackBy`. While a list changes its entries in place, that is harmless:
each row keeps its object, so each row view stays with it. Once the list is rebuilt
from a signal or a cache as **new** entries, every row looks replaced, and the
directive reuses the row views in whatever order it likes.

That bites hardest when the rebuild happens inside the handler of a control the
row's own view holds. A `mat-checkbox` (or slide toggle, or radio) flips its own
state on the click, before Angular has bound the new value to it. If the handler
then rebuilds the list in the same tick, that view can be reused for another row
whose value equals the last value bound to the checkbox. Angular sees no change and
never rebinds it, so the other row shows a tick that matches nothing. In #1575,
checking one waypoint ticked the next one too: the Waypoints list had become a copy
of the waypoint cache (#1442), and a check replaces the cache's entry (#1440).

A rebuild that comes later, from a server delta or a store change, is safe. By then
every control's value is bound, so a reused view is rebound correctly.

**What to do instead.** Give every `*ngFor` / `*cdkVirtualFor` over a rebuilt list a
`trackBy` on the resource id:

```ts
protected readonly trackById = (_: number, w: FBWaypoint) => w[0];
```

```html
<mat-card *cdkVirtualFor="let r of filteredList(); trackBy: trackById">
```

Built-in `@for` makes you choose a `track` expression, so pick the id there too
(`track r[0]`), not the entry itself (`track r`). When you change a list from
in-place edits to an immutable rebuild, check the template that renders it.

## When testing

### `ng test` / `ng build` don't exit

**The trap.** The esbuild-based `ng test` and `ng build` complete successfully but
then fail to terminate — a lingering esbuild service keeps the event loop alive. In
CI that hangs the job to its timeout even though everything passed.

**What to do instead.** Use the exit-safe wrappers — `npm run test:ci` and
`npm run build:web` — never the raw Angular commands, for anything that must
terminate (CI, scripts, an agent verifying a change). Plain `npm test` stays as the
local watch command. (This is why those wrappers exist; see *Build, test, run* in
`AGENTS.md`.)

### Adding a spec: check whether one already exists — a rising pass count hides a clobbered file

**The trap.** Specs here are co-located and named after the file under test
(`skstream.facade.spec.ts` next to `skstream.facade.ts`), so the name you would
naturally choose for a *new* spec is frequently the name of an existing one. Writing
the file wholesale — rather than appending a `describe` to it — silently deletes
every test already in it.

What makes this expensive is that the obvious safety check doesn't catch it. Running
the full suite afterwards reports **more** passing tests than before, because the
tests you added outnumber the ones you destroyed (real occurrence: 589 → 591, while
two tests guarding #415's AIS orientation precedence had just been deleted). A green
run with a rising total reads as proof that nothing was lost, and it is not — the
count is a sum, not a set. Coverage of the deleted behaviour is simply gone, and the
next regression in it ships unnoticed.

**What to do instead.** Before creating a spec, check whether the path already
exists, and if it does, add a new `describe` block rather than replacing the file.
Afterwards confirm what actually happened with `git status`: a spec you *added* is
`??` (untracked), one you *replaced* is ` M` (modified). If a file you believed was
new shows as modified, `git diff` it before committing — and recover the original
with `git checkout -- <path>`, then merge both sets of tests into the one file.

This bites AI agents hardest, since writing a whole file is a single cheap operation
and the pass count looks like verification. Treat "did I add or replace?" as a
distinct question from "do the tests pass?".

### `vi.mock` does not work here — stub the global instead

**The trap.** Reaching for `vi.mock` to substitute a collaborator module fails in
two different ways, and the first one is silent:

- With the **`src/` alias** the module uses (`vi.mock('src/app/lib/file-xml2json')`)
  the mock **never applies** and nothing warns you. The real module runs. A spec
  written this way can still go green on the assertions that don't depend on the
  mock, which reads as proof it worked — a GPX spec passed 5 of its 7 tests
  against completely unmocked code before the discrepancy showed up.
- With a **relative path** it fails loudly: *"The `vi.mock` and related methods are
  not supported for relative imports with the Angular unit-test system. Please use
  Angular TestBed for mocking dependencies."*

So there is no spelling that works — the Angular unit-test runner does not support
module mocking at all.

**What to do instead.** Don't conclude the code path is untestable; that
conclusion is usually wrong, and it pushes you into extracting private seams you
don't need. Look at *how* the module reaches the collaborator. Most browser
collaborators here are used through a **global**, and a global is replaceable with
`vi.stubGlobal` — the same tool the stream-worker entry below uses for `fetch`.

`GPX.parse()` is the worked example. It delegates to `xml2JsonInWorker`, which
feature-detects `Worker` and then loads a worker module:

```ts
if (typeof Worker === 'undefined') { return Promise.reject(...); }
const worker = new Worker(new URL('./file-xml2json.worker', import.meta.url), …);
worker.onmessage = (event) => finalise(event.data);
worker.onerror = () => finalise(null);
```

**Note what does *not* happen: the feature check passes.** `@vitest/web-worker` is
in `setupFiles`, so `Worker` is a real constructor under test. What fails is
loading the worker *module*, so `onerror` fires, the promise rejects, and
`parse()` — which wraps the whole body in `try`/`catch` — quietly returns
`false`. Nothing throws. **A test that awaits `parse()` without asserting its
return value therefore passes while parsing nothing at all.** Assert the return
value, or your expectations run against an object the parse never touched.

Stub the global with a worker that answers directly:

```ts
class StubWorker {
  static reply: unknown = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  postMessage() { queueMicrotask(() => this.onmessage?.({ data: StubWorker.reply })); }
  terminate() {}
}
beforeEach(() => vi.stubGlobal('Worker', StubWorker));
afterEach(() => vi.unstubAllGlobals());
```

`vi.unstubAllGlobals()` is the correct counterpart — `vi.restoreAllMocks()` does
not undo `stubGlobal`.

The same reasoning applies to any global the code reaches for
(`OffscreenCanvas`, `navigator.*`): replace the global, not the module.

### Running a single spec file: not with bare vitest — use `ng test --include`

**The trap.** To iterate quickly on one test, the obvious move is
`npx vitest run src/app/.../foo.spec.ts`. It fails with
`Cannot find package 'src/app/...'`, because the `src/` path alias is **not**
resolved by a standalone vitest run — `vitest-base.config.ts` defines no
`resolve.alias` and no tsconfig-paths plugin. Rewriting the spec to use relative
imports doesn't rescue you either: the moment the spec imports anything from the
app graph, that code's own **transitive** `src/…` imports fail the same way.

**Why.** The `src/` alias is supplied by the Angular build pipeline (tsconfig
`paths`), which only applies when tests run through `ng test`. The vitest config the
project ships is intentionally minimal and assumes that pipeline.

**What to do instead.** Run through Angular so the alias resolves. For the whole
suite, the exit-safe wrapper:

```bash
npm run test:ci      # = ng test, with the force-exit wrapper
```

To iterate on **one** spec, pass the file through the same wrapper — anything after
`--` is forwarded to `ng test`:

```bash
npm run test:ci -- --include "src/app/.../foo.spec.ts"
```

This goes through the Angular pipeline (so the alias resolves), runs only that file,
and still force-exits with a real exit code. **Don't** use the raw
`npx ng test --include …` form: like every bare `ng test`/`ng build` it won't
self-exit (see *`ng test` / `ng build` don't exit* above), so it has to be killed by
hand — unreliable from a script, where a run that died early leaves only
`Building...` in the log and looks identical to one still compiling.

The exit code is what makes this usable for regression work: **red→green-verifying a
regression test is two single-file runs**, not two full-suite runs — once with the
fix reverted (new test fails), once restored (it passes) — and the red run has to
*report* failure rather than hang. Don't reach for `npx vitest` to shortcut it;
that's the path that fails on the alias.

### Never let a destructive command inherit the shell's cwd

**The trap.** `public/` and `plugin/` resolve in *every* checkout of this repo, and
the worktree workflow means several sit side by side. So `rm -rf public plugin` —
the documented way to clear a stale build before `build:all` — is equally valid,
and equally wrong, from any other checkout or from the workspace root. `rm -rf` on
a path that doesn't exist is a **silent no-op**, so the mistake reports nothing
either way: no warning when it misfires, and none when it destroys the wrong tree.

Working directory drifts for several unrelated reasons, none of them visible:

- an earlier command in the session `cd`'d elsewhere — running a setup script from
  the workspace root is enough, and it persists;
- a backgrounded long-running command (`ng test` / `ng build` never self-exit, so
  backgrounding them is routine) outlives the call that started it;
- the tooling resolves a later command from the project root rather than wherever
  you believe you are.

The commands look correct throughout — nothing signals the drift until something
resolves a relative path. That is merely confusing for a read (`ls`, `grep` return
nothing) and unrecoverable for a write. Real occurrence: `rm -rf public plugin`
intended for a worktree, executed from the workspace root; nothing was lost only
because no `public/` or `plugin/` exists there. One directory over, it would not
have been recoverable.

The same reasoning covers relative paths given to a tool that resolves them against
*its* directory rather than yours — `git -C <repo> worktree add worktrees/x` creates
the worktree under `<repo>`, not where you meant.

**What to do instead.** Treat inherited cwd as unreliable **always**, not only
after backgrounding something. Give every destructive or build command its own
absolute `cd`, in the *same* command:

```bash
cd /abs/path/to/worktrees/<feature>/freeboard-sk && rm -rf "$PWD/public" "$PWD/plugin" && npm run build:all
```

Two habits that make drift visible instead of silent: chain `pwd &&` ahead of a
destructive command, and anchor the path itself (`rm -rf "$PWD/public"`) rather
than writing it bare. Scripts should resolve a repo root into a variable once and
use `"$REPO/public"` throughout.

### Don't remove `isolate: true` from the vitest config

**The trap.** `vitest-base.config.ts` sets `isolate: true`, which costs the suite a few
seconds — a tempting thing to delete when trimming CI time. Don't. Angular's vitest
runner (`@angular/build:unit-test`) defaults to `isolate: false`: **one module registry
shared by every spec file in the run**, to align with the old Karma behaviour. The app
has a large web of barrel (`index.ts`) import cycles, so with a shared registry the
result depends on the order vitest happens to load files in. Whichever spec first enters
a cycle decides whether a transitively-imported component resolves or is still
`undefined`, and an `undefined` gets baked into that component's static `ɵcmp.imports`
for the **rest of the process**. `app.component.spec.ts` ("should create the app") — the
only spec that compiles the full app graph — is then the one that dies, with
`TypeError: Cannot read properties of undefined (reading 'ɵcmp')` and a stack pointing
at Angular's `TestBed` compiler rather than at any spec you touched.

It is entirely a test-environment artifact — production bundles in a stable order and is
unaffected — but it was a genuinely expensive one: as the suite grew past ~45 spec files
it was failing 3–4 of the 9 CI matrix legs on *every* push, with no platform pattern.

**What to do instead.** Leave isolation on. It makes the failure mode structurally
impossible: a fresh registry per spec file means no spec can corrupt another. Two
corollaries worth knowing:

- **A vitest `retry` cannot help with this class of bug.** Under a shared registry the
  corruption happens once at module-load and lasts the whole process, so an in-process
  retry re-runs the test body against the same broken modules. Only a fresh process
  (re-running the CI job) ever "retried" successfully.
- **Isolation contains the cycles between files, it does not remove them.** Inside a
  single spec, pulling in a second resolution path to something that also participates
  in the `src/app/modules` barrel — e.g. a deep `import { SKRoute } from
  'src/app/modules/skresources/resource-classes'` alongside a full component render —
  can still perturb evaluation order within that file. Prefer a minimal plain-object
  stub with only the fields the code under test reads.

### Unit-testing a DI-heavy service whose constructor calls `effect()`

**The trap.** Services like `PlotterExtensionService` inject a large facade
(`AppFacade`) plus several other collaborators, and call `effect()` in their
constructor. You can't just `new` the class in a spec: `effect()` requires an
Angular injection context, and the facade is far too heavy to hand-build. Going the
other way — bootstrapping the full app via `TestBed` with real providers — drags in
the entire dependency graph and is slow and brittle.

**What to do instead.** Use `TestBed` purely as an injection context, and stub each
constructor dependency with a minimal `useValue`:

```ts
TestBed.configureTestingModule({
  providers: [
    PlotterExtensionService,
    RouteBufferRegistry,                                  // cheap real class — fine
    { provide: AppFacade, useValue: { config: { plotterExtensions: { widgets } }, debug: () => {} } },
    { provide: SignalKClient, useValue: {} },
    { provide: MatDialog, useValue: {} },
    { provide: SKResourceService, useValue: { routes: signal([]) } },
    { provide: MapService, useValue: {} }
  ]
});
const service = TestBed.inject(PlotterExtensionService);
```

`TestBed.inject()` supplies the injection context `effect()` needs, and the stubs
keep the graph tiny. Only stub what the constructor (and the code under test)
actually touches — e.g. an `effect()` that reads `skres.routes()` needs that to be a
callable signal returning `[]`. Drive the real logic via public signals
(`service.manifests.set(...)`) and, where it earns its keep, a narrowly-cast call to
a private method to exercise the genuine code path rather than faking its output.

> Import path: in a spec, import collaborators with **relative** paths
> (`../../app.facade`), not the `src/` alias — see *Running a single spec file*.

> **If your spec `await`s, stub for the constructor effects too.** "Only stub what
> the constructor and code under test touch" holds for a **synchronous** spec —
> `TestBed.inject()` alone does not flush `effect()`s, so a sync spec like
> `plotterext.occupancy.spec.ts` never runs them. But the moment your test `await`s
> (a real handshake, a timer, anything async), Angular's effect scheduler gets a
> chance to flush and **every** constructor `effect()` runs — throwing an
> **uncaught** exception on anything it reads that you didn't stub (e.g. the
> night-mode effect calls `readNightMode()`, which reads `app.uiCtrl()` and
> `app.config.display.nightMode`). The tell is a spec whose tests report **passed**
> but with `Uncaught Exception` errors in the run output. Fix: stub deep enough for
> every constructor effect, not just the code under test.

### Giving `PlotterExtensionService` a new dependency: an eager `inject()` breaks its specs

**The trap.** About 40 spec files build `PlotterExtensionService`, and each stubs
only what its constructor touches (see the entry above). Add a field or constructor
`inject()` of another root service, and every one of those specs now builds the real
service. If that service starts an `effect()` in its constructor, as `CourseService`
does over `skres.routes()`, the specs that `await` run it against their stubbed
`SKResourceService`, and much of the suite fails. Wrapping the lookup in
`untracked()` because it happens inside a `computed` is a second dead end: it
changes nothing.

**Why.** Each spec hand-builds the service's dependency graph, so a new eager
dependency is a new node in all of them. The `untracked()` worry comes from Angular
refusing to create an `effect()` in a reactive context (NG0602). But the injector
already builds services with no active consumer (`R3Injector.hydrate` calls
`setActiveConsumer(null)`), so a service first constructed while a `computed` is
evaluating is fine.

**What to do instead.** If only a new code path needs the dependency, one the
existing specs never reach, look it up lazily and read it only on that path:

```ts
private get course(): CourseService {
  return this.injector.get(CourseService);
}
private injector = inject(Injector);
```

This is safe even inside a `computed`. The specs for the new path provide the
service themselves. `plotterext.resource-filters.spec.ts` also provides one whose
constructor creates an effect, to show that first construction inside the
`computed` works. If the common path needs the dependency, there is no shortcut:
add the stub to the existing specs.

---

### Rendering a `mat-tab-group`: only the active tab's body is in the DOM

**The trap.** Angular Material attaches the body of the **selected** tab only, so a
rendered `SettingsDialog` contains the markup of exactly one tab. Two consequences,
and the second is the dangerous one:

- A query for a control on another tab returns `null` — `#sectNotes` is simply absent
  until the Resources tab is selected.
- A **whole-dialog** assertion silently passes for the wrong reason. "This control
  appears exactly once in the dialog" is trivially true when eight of the nine tabs
  aren't rendered — it would pass just as happily if the control were duplicated on
  another tab, or absent from every tab.

**What to do instead.** Select the tab before asserting on it, and make a claim about
*one tab at a time*. Click the label and let the body attach:

```ts
const tab = Array.from(el.querySelectorAll<HTMLElement>('.mat-mdc-tab'))
  .find((t) => (t.textContent ?? '').trim() === label);
tab?.click();
fixture.detectChanges();
await fixture.whenStable();
fixture.detectChanges();      // the body attaches on this second pass
```

So "the option moved from Display to Resources" is naturally **two** tests — present
on Resources, absent on Display — not one uniqueness check.

**Worth knowing before you conclude the dialog is untestable:** `SettingsDialog` does
render in a spec. It needs `SettingsFacade`, `AppFacade`, `WakeLockService`,
`S57Service`, `RadarAPIService` and `MatDialogRef` stubbed, and the two big objects
come free from the app's own exports — `defaultConfig()` for `facade.settings` /
`app.config`, `initData()` for `app.data` (a child component reads
`app.data.vessels.prefAvailablePaths` during init). Give `facade` an `applySettings`
too: `persistModel()` calls it on every change, and without it a `change` handler
throws an *unhandled* error while the test still reports **passed**. Stubbing it as a
counter also makes "the control still persists" directly assertable.

---

### Driving a `mat-chip-option` in a spec: click the inner action, read the class

**The trap.** A chip listbox (`mat-chip-listbox` + `mat-chip-option`, e.g. the
waypoint dialog's category chips) looks easy to drive from a spec, and both obvious
moves fail without an error:

- **Clicking the `mat-chip-option` element does nothing.** The listbox never emits
  `change`, so the component's handler doesn't run and the test reads the old value.
- **`mat-chip-option[aria-selected="true"]` finds nothing.** The ARIA state sits on
  the chip's inner action element, not on the host.

A third one bites when a component has **two** chip lists. The waypoint dialog also
has position-format chips. "The selected chip" then matches whichever list comes
first in the DOM, so an assertion about the category reads `Latitude / Longitude`.

**What to do instead.** Click the chip's `.mat-mdc-chip-action`. Read the selection
from the `mat-mdc-chip-selected` class on the host. Pick chips by their text, not
by position:

```ts
const chip = (f: ComponentFixture<WaypointDialog>, label: string) =>
  Array.from(f.nativeElement.querySelectorAll('mat-chip-option')).find(
    (c) => c.textContent?.trim() === label
  ) as HTMLElement;

chip(fixture, 'Sightings')
  .querySelector<HTMLElement>('.mat-mdc-chip-action')!
  .click();
fixture.detectChanges();
await fixture.whenStable();

const selected = Array.from(
  fixture.nativeElement.querySelectorAll('mat-chip-option.mat-mdc-chip-selected')
).map((c) => c.textContent?.trim());
expect(selected).toContain('Sightings'); // not toBe: other chip lists count too
```

### Reading a `mat-select`'s shown value in a spec: wait a microtask first

**The trap.** A `mat-select` bound with `[value]` shows that value's label one
microtask after the first `fixture.detectChanges()`, not during it. So a spec
that opens the component and reads the trigger's text straight away gets an
empty string, even though the value is set and the options exist. A second
`detectChanges()` on its own doesn't help.

**What to do instead.** Wait for the microtask, then run change detection again
before reading the label:

```ts
const fixture = TestBed.createComponent(WeatherForecastModal);
fixture.detectChanges();
await fixture.whenStable(); // mat-select labels its initial value in a microtask
fixture.detectChanges();
expect(fixture.nativeElement.querySelector('mat-select').textContent).toContain('DMI');
```

The options are drawn in an overlay, outside the fixture. To pick one, click
`.mat-mdc-select-trigger`, call `detectChanges()` and `await whenStable()`, then
find the `mat-option` by its text in `document` and click it.

### Testing a virtual-scroll list: only about three rows are drawn

**The trap.** In a spec the `cdk-virtual-scroll-viewport` has no height, so the
scroller draws only the rows its buffer covers. With `itemSize="90"`, as the
Waypoints list uses, that is the first three. Rows past them are in the data but not
in the DOM. Two things follow:

- A query for a row further down finds nothing. A fixture built from a bug report's
  rows may never draw the row the report is about.
- A bug in how `*cdkVirtualFor` reuses row views can hide behind a short fixture. In
  #1575 a checkbox moved to another row because the list had no `trackBy`. A
  three-row fixture passed **without** the fix, because the reused views happened to
  land back on their own rows. Five rows, three of them drawn, reproduced it, but the
  stale tick landed on the first row, not on the next row as in the report. (The
  cause is under *When coding*: *A list rebuilt with new entries: track its rows by
  id*.)

**What to do instead.** Assert on the rows that are drawn, by name, not on a fixed
set:

```ts
const ticked = (el: HTMLElement) =>
  Array.from(el.querySelectorAll('mat-card-content'))
    .filter(
      (c) => c.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked
    )
    .map((c) => c.querySelector('b')?.textContent?.trim());

expect(ticked(fixture.nativeElement)).toEqual(['Three Sisters']);
```

Then prove the test catches the bug: take the fix out, run the spec and watch it
fail. For a view-reuse bug, a pass without the fix means the fixture is wrong, not
that the code is right.

**Also: `whenStable()` waits out the Waypoints list's note-count timer.** The rows
fetch their note counts once they have stayed put for 2 s, and
`fixture.whenStable()` waits that timer out in real time. A spec that calls it a few
times runs close to the 5 s test timeout. Call `vi.useFakeTimers()` in the test and
`vi.useRealTimers()` in `afterEach`, as the note-count tests do.

### Sharing one component fixture across tests: it goes inert, and looks fine

**The trap.** Mounting an expensive component once in `beforeAll` instead of per test
is the obvious way to speed up a slow spec — `SettingsDialog` costs ~285ms a mount
(`TestBed.createComponent` 168ms, first `detectChanges` 99ms), so three tests pay it
three times. Hoisting it appears to work: the fixture object survives the test
boundary, `fixture.nativeElement` still resolves, and DOM queries still return nodes.

It is **not** alive. Change detection no longer drives it, so anything that must
*re-render* silently stops happening. With `SettingsDialog` the tab labels keep
querying (all 8 of them) while tab bodies never attach again — a probe in a later test
reported `bodies=8 nonEmpty=0 sectNotes=false` after every switch, including one that
works fine in the first test. Assertions then run against markup that will never
appear, which is the same silently-passing-for-the-wrong-reason hazard described in
*Rendering a `mat-tab-group`* above.

**What to do instead.** Mount per test, in `beforeEach`. If a spec is genuinely too
slow, cut the number of *tests* that need a mount rather than sharing one between them
— merging two assertions that use the same tab is safe; sharing a fixture is not.

**Worth knowing before you optimise at all:** for this dialog the mount is the
component graph, not the rendering. Selecting a tab costs ~14ms against
`createComponent`'s 168ms, so "render fewer tabs" saves nothing measurable.

### Rendering a real `ol-map` in a spec: it mounts, but `mapReady` never fires

**The trap.** A component whose template holds an `ol-map` looks untestable in TestBed,
and some specs say so ("a TestBed fixture would need a whole map"). It isn't: the real
template, OpenLayers map included, mounts fine under jsdom. What doesn't happen is
anything that waits for the map to be ready. `MapComponent` creates the map in `ngOnInit`
but only calls `afterMapReady()` on the map's first `postrender`, and a map in jsdom has
no size, so it never renders a frame. So:

- `mapReady` never emits, and whatever the component does from its handler silently
  never runs. In the split view's second pane that is `setSecondaryMap()`, so
  `SplitViewService.secondaryActive()` stays `false` however you activate the pane.
- The map's event outputs (`mapClick`, `mapMoveEnd`, pointer events, …) are wired up in
  `afterMapReady()` too, so they never fire either.

Nothing errors or warns. The assertions just fail, and the failure points at your
feature, not at the test setup.

**What to do instead.** Render the real template, then do by hand what `mapReady` would
have done, and run change detection again:

```ts
const fixture = TestBed.createComponent(HostComponent);
fixture.detectChanges();
TestBed.inject(SplitViewService).setSecondaryMap(new OlMap());
fixture.detectChanges();
```

`SplitMapComponent: the status bar` in `split-map.component.spec.ts` is the worked
example. To drive the map's own events, call the handler directly on a bare instance, as
the other split-map specs do; don't wait for OpenLayers to emit them.

### Driving `MapComponent`'s pointer handlers in a spec: stub the pixel lookups

**The trap.** To test gesture logic in `ol-map` (the long-press hold timer, click
tagging), the direct route is the one `map.component.click-hits.spec.ts` uses: build
the component in an injection context and call its private handlers with synthetic
events. The click emitters work as-is. But `pointerDownHandler` and
`rightClickHandler` call `map.getEventPixel()` / `map.getEventCoordinate()`, which
need a map size and a rendered frame, and a map under jsdom has neither (see the
entry above). They fail with errors that point nowhere near your test:
`Cannot read properties of undefined (reading '0')` from `getEventPixel`, then
`Cannot read properties of null (reading 'length')` from `toLonLat` once you give
the map a size. `map.setSize()` alone doesn't help, because the coordinate still
needs a frame.

**What to do instead.** Where the coordinate isn't what's under test, stub both
lookups on the map:

```ts
map.getEventCoordinate = () => [0, 0];
map.getEventPixel = () => [10, 10];
map.forEachFeatureAtPixel = vi.fn() as typeof map.forEachFeatureAtPixel;
```

Give the `MapService` stub a `clearFeatureUrls` (the pointer-down path calls it).
To model a click, build `MapBrowserEvent`s that share one `originalEvent`, as
OpenLayers' `click` and `singleclick` do. `map.component.held-press.spec.ts` is the
worked example.

### Unit-testing a function that lives *inside* the stream worker

**The trap.** The logic you want to test (e.g. `apiGet`, `getVesselTrail`) is a
module-private function in `skstream.worker.ts`. There's no facade to reach it
through, and the file is a Web Worker entry — it calls `addEventListener('message',
…)` at top level — so it *looks* untestable without spinning up a real `Worker` and
driving `postMessage`.

**What to do instead.** Just `export` the function and import it directly in a
co-located `*.spec.ts`. Importing the worker module in a test is safe: the suite
runs under jsdom with `@vitest/web-worker` in `setupFiles` (see
`vitest-base.config.ts`), so the top-level `addEventListener` resolves against the
jsdom global and is a harmless no-op — you do **not** need a `Worker` or
`postMessage`. Stub browser globals the function uses with `vi.stubGlobal` (e.g.
`fetch`), and `vi.restoreAllMocks()` in `afterEach`:

```ts
import { expect, describe, it, vi, afterEach } from 'vitest';
import { apiGet } from './skstream.worker';

afterEach(() => vi.restoreAllMocks());

it('...', async () => {
  vi.stubGlobal('fetch', vi.fn((url: string) =>
    Promise.resolve({ json: () => Promise.resolve({ url }) } as unknown as Response)
  ));
  await expect(apiGet('/x')).resolves.toEqual({ url: '/x' });
});
```

Adding an `export` for a worker-internal helper doesn't change its runtime
behaviour (the worker still calls it directly), so it's a cheap, honest seam.

### Verifying a host-vs-extension bug through the extension API is circular

**The trap.** `dev-tools/fsk-mcp` makes it easy to verify a Plotter Extensions fix
by driving the host and reading the result back over the same API — and for a
whole class of bug that proves nothing. #592 was a `route.hide` that deleted the
route's registry mirror and emitted `route.hidden` while leaving the route drawn
on the chart. Calling `route.hide` and then `route.list` reports the route gone on
the **broken** build too, because `route.list` reads the `RouteBufferRegistry` —
the extension-facing mirror, which was the half that always worked. The defect
*was* the disagreement between that mirror and what the host displays, so an
assertion read back through the extension API can only ever confirm the mirror.

**What to do instead.** Assert against **host** state, not the capability you are
testing. For route visibility that means `selections.routes` in the app config
(readable from the Freeboard tab as
`JSON.parse(localStorage.freeboard_config).selections.routes`): `null` is the
unfiltered "show all" default, and a durable hide must materialise it into an
explicit array that excludes the hidden id. That transition is the real evidence.
Where the only oracle is pixels, get a human to look at the chart — an agent
driving the bridge cannot see it.

**A precondition worth checking first.** Bugs in this area often only reproduce
while the collection is *unfiltered* (`selections.routes === null`). The resource
list returns to `null` whenever every row ends up ticked, whether through
**select-all** or by ticking each row (`syncSelections()` in
`resource-list-baseclass.ts`). Unticking any row turns it into an explicit array
again. The way to get stuck filtered is select-all while the list's **filter box**
narrows the list: since #1446 that ticks only the listed rows, so the hidden rows
keep their old state and the array stays. Clear the filter box first, then confirm
the config value before concluding anything from a manual repro.

### Testing the Signal K relay: fake a server without `subscriptionIds` — that is what users run

**The trap.** The relay that serves `signalk.subscribe` to extensions keeps one
WebSocket for all of them and behaves differently depending on whether the
server's hello lists the `subscriptionIds` capability. With it, the relay ends a
path upstream when the last extension releases it. Without it, the relay can't
end one subscription, so a released path **stays streamed** and is never
subscribed again. The specs in `plotterext.signalk-relay.spec.ts` drive a
`FakeWebSocket` whose `open(capabilities)` picks the case, and passing
`['subscriptionIds']` is the natural choice. But **no released Signal K server
advertises it**: it is proposed in
[SignalK/signalk-server#3288](https://github.com/SignalK/signalk-server/pull/3288),
which is not merged (still true of 2.38.0). So a spec written only against
`subscriptionIds` tests a server nobody has. That is how the first commit of #1414
passed its tests while still failing for every user: it dropped a path's latest
value when the last extension released it, which is right only when the path is
also unsubscribed upstream.

**What to do instead.** Test any relay behaviour that involves releasing or
re-subscribing a path against `socket.open()` with **no** capabilities. Add a
`['subscriptionIds']` case only as the second, future-facing one.

**Check whether this still applies.** Before relying on this entry, look at
[SignalK/signalk-server#3288](https://github.com/SignalK/signalk-server/pull/3288).
If it has merged, find the first server release that includes it. Both cases then
matter, and the no-capability one stays the default until that release is what
most users run. If you find it merged and released widely, update or remove this
entry.

### End-to-end testing a host API feature no extension uses yet: a throwaway probe plugin

**The trap.** A new Plotter Extensions host capability usually lands before any
extension uses it, so there is nothing in the running app to exercise it with.
The obvious substitutes don't test the real thing:

- The specs (e.g. `plotterext.contexts.spec.ts`) drive real bus clients, but
  through jsdom iframes with a hand-built transport. No manifest discovery, no
  served assets, no toolbar.
- `fsk-mcp` is a single extension (`fsk-mcp`). It can't show anything that
  depends on *which* extension sent or received a message, such as per-extension
  scoping. For many host bugs, reading the result back over the same API is also
  circular (see *Verifying a host-vs-extension bug through the extension API is
  circular* above).

**What to do instead.** Write a throwaway probe plugin and link it into the
`node_modules` of the config directory of a Signal K server you own (not a shared
one). The plugin needs three things:

1. **Register a `plotterExtensions` resource provider.** Return one manifest per
   extension you need, for example `probe-a` and `probe-b` to test scoping.
2. **Give each manifest a background runtime,** plus any toolbar `buttons` you
   want to click. Serve the runtime page with `express.static` under a path such
   as `/plotterext/<probe>/`.
3. **In the runtime,** bundle the bus client with esbuild, `connectExtension()`,
   subscribe to the topics under test, and record what arrives on
   `window.__probe`, including a `publish` (or other) function to trigger.

Freeboard's extension iframes are **same-origin** (`sandbox="allow-scripts
allow-same-origin allow-forms"`). So from the Freeboard page (devtools, or an
agent's JavaScript tool) you can reach each probe through
`iframe.contentWindow.__probe`, read its log and call its functions. You don't
need a server endpoint or a log-collection channel. Clicking the probe's toolbar
buttons in the UI then tests the button path for real.

Two snags:

- **A linked plugin can't `require('express')`.** Node resolves modules from the
  plugin's *real* path, which is outside the server's tree. Require it by the
  server's absolute path (`<server>/node_modules/express`), or give the probe its
  own dependency.
- **Nothing loads before sign-in** on a server with security on. The
  `plotterExtensions` resource answers 401, so Freeboard discovers no extensions.
  Sign in before looking for the probe iframes.

Delete the probe when you're done. It is a test fixture, not something to commit.

### Clicking a map feature at a computed pixel: switch to North Up first

**The trap.** An end-to-end test often has to click one particular feature: a
waypoint for a pick, a vessel for an action. The obvious way to find it is to
take its `[lon, lat]` and map it into the view's bounds from `map.getView`
(linear in longitude, Mercator in latitude). That only works when the chart is
north up. A dev server replaying a boat (the `esea-replay` settings) can
start heading-up, with the map rotated, and then every computed pixel lands
somewhere else. The miss is hard to see. In the agent's browser pane a
screenshot can show the page as it was an action ago, and the status bar's
Lat/Lon readout under a hover reports the previous hover. Both look like a
map that is moving under you. In #1108 a waypoint pick took four missed
clicks before the rotation turned up.

**What to do instead.**

- **Press Show North Up** (toolbar) before clicking anything by its computed
  position. It is a view setting, not an interaction, so it ends nothing:
  a pick or a measure in progress stays on.
- **Scale to the click frame.** The browser pane's click coordinates are those
  of its screenshot (800 × 600, say), not the page's CSS pixels. Multiply the
  computed pixel by `800 / innerWidth`.
- **Zoom a screenshot on that spot before clicking.** Seeing the marker there
  confirms the mapping. Aim at a pin's body, a few pixels above its point (see
  *Targeting a waypoint on the map* above).
- **Judge the outcome from the DOM** (the probe's log, `fb-interact-help`,
  `ap-popover`), not from the next screenshot.

### Dragging a map feature in the browser pane: don't trust it, check by hand

**The trap.** Checking a drag-to-move (a waypoint's Move, a route vertex) with the
agent browser pane's drag action looks like a normal end-to-end step: zoom a
screenshot on the marker, drag from it, press Finish, expect the Save prompt. In
#1469 it missed almost every time. The drag panned the chart instead of moving the
waypoint, Finish found nothing changed, and the next screenshot showed the map
shifted, which looks like a bug. This happened with the popover's own Move, which
works in a real browser. It also missed at the pane's native size and when the drag
started at the pin's tip. One drag out of about eight registered. Telling a real
regression from a harness miss this way burns a lot of time.

**What to do instead.**

- **Test the logic in specs.** Check that the right feature reaches
  `startModifying()` or `modifyFeature()`.
- **Use the pane for what it does reliably:** check that Move is offered, that
  modify mode starts (the `fb-interact-help` panel with FINISH), and what Finish
  does when nothing changed.
- **Check the drag itself by hand** in a real browser, and say so in the PR.
- **Run the existing path as a control.** Before blaming new code for a missed
  drag, try the same drag with a path that already works, such as the popover's
  Move. If that misses too, the harness is the problem.

### Driving Freeboard through `fsk-mcp`: target your own tab — a move sent to a background tab lands later

**The trap.** `fsk_list_sessions` lists **every** connected Freeboard tab: the
maintainer's own tab, your agent's browser pane, and sessions from tabs since
reloaded, which linger in the list. Every other `fsk_*` tool defaults to the most
recently connected session, and passing the wrong `session` drives someone else's
chart. It fails quietly. A `map.center` / `map.fitBounds` sent to a tab in the
background returns `{}`, and `fsk_get_view` on that tab still shows the old view,
so it reads as a no-op. It isn't: the request sits in `AppFacade.mapMoveRequest`
until Angular's effects run for that tab again, so the chart **jumps when the user
comes back to it**. The move also turns follow-vessel off, as every requested move
does. Real near-miss: while checking antimeridian bounds, a move to Fiji went to the
maintainer's tab instead of the agent's.

**What to do instead.**

- **Identify your session before any tool that moves or edits.** After you reload
  your own tab, it is normally the newest `connectedAt`. Confirm it by comparing
  `fsk_get_view`'s `center` with the tab's own
  `JSON.parse(localStorage.freeboard_config).map.center` (read in your tab), and
  pass that `session` explicitly on every call.
- **If you did send a move to the wrong tab,** send that tab its current view
  (`fsk_set_view` with the `center` and `zoom` `fsk_get_view` just reported). The
  newer request replaces the held one, so nothing jumps. Tell the user their
  follow-vessel mode was turned off.
- A move that seems to have done nothing in a tab you aren't looking at has most
  likely been held, not dropped.

### The sample data has no true wind — inject it to test laylines and wind overlays

**The trap.** `bin/n2k-from-file` replays `samples/aava-n2k.data`, and its wind is
**apparent only** (every PGN 130306 frame carries the apparent reference). There is
no magnetic variation (PGN 127258), no `performance.beatAngle` / `gybeAngle`, and no
active destination. Anything Freeboard draws from true wind — laylines, the wind
vectors, any true-vs-magnetic comparison — has nothing to work with. It draws
nothing, which reads as "the feature is broken" or "my fix did nothing". A
recorded log of your own boat may lack the same paths.

**What to do instead.** Supply the missing data yourself:

- Set a destination through the Course API
  (`PUT /signalk/v2/api/vessels/self/navigation/course/destination` with
  `{"position": {"latitude": …, "longitude": …}}`).
- Push the missing paths into the server's stream from a small Node client (the `ws` package),
  about once a second, with a token from `POST /signalk/v1/auth/login`:

  ```js
  const ws = new WebSocket(`ws://localhost:3000/signalk/v1/stream?subscribe=none&token=${token}`);
  const rad = (d) => (d * Math.PI) / 180;
  const VAR = 12.8, TWD = 30; // a large variation makes true/magnetic mix-ups obvious
  ws.on('open', () => setInterval(() => ws.send(JSON.stringify({
    context: 'vessels.self',
    updates: [{ values: [
      { path: 'navigation.magneticVariation', value: rad(VAR) },
      { path: 'environment.wind.directionTrue', value: rad(TWD) },
      { path: 'environment.wind.directionMagnetic', value: rad(TWD - VAR) },
      { path: 'environment.wind.speedTrue', value: 7 },
      { path: 'performance.beatAngle', value: rad(45) },
      { path: 'performance.gybeAngle', value: rad(150) }
    ] }]
  })), 1000));
  ```

- Injected values stay in the server's state after the client stops, until the
  server restarts. Tell whoever owns the server what you left behind.

### Testing with several weather providers: one fake plugin per provider

**The trap.** A local Signal K server usually has **no** Weather API provider
installed. `/signalk/v2/features` still lists `weather` among its APIs, because
the server always mounts the API, so Freeboard's `weatherApi` flag is on while
every forecast request fails. A leftover settings file in `plugin-config-data/`
(e.g. `open-meteo.json` from a plugin since removed) makes it easy to believe a
provider is there. Check `GET /signalk/v2/api/weather/_providers` (signed in)
before assuming anything.

You also can't register several providers from one test plugin. The server
keys providers by the registering **plugin's id** and ignores a second
`registerWeatherProvider()` call from the same plugin.

**What to do instead.** Write one tiny throwaway plugin per provider you need,
each returning clearly different numbers so a switch is obvious on screen, and
link them into the server's `node_modules`:

```js
// weather-probe-north/index.js; package.json: keywords
// ["signalk-node-server-plugin"], "signalk-plugin-enabled-by-default": true
module.exports = (app) => ({
  id: 'weather-probe-north',
  name: 'Weather probe north (fake)',
  schema: () => ({ type: 'object', properties: {} }),
  start: () =>
    app.registerWeatherProvider({
      name: 'Probe North (fake)',
      methods: {
        getForecasts: async (_pos, _type, opts) =>
          Array.from({ length: opts?.maxCount ?? 24 }, (_, i) => ({
            date: new Date(Date.now() + i * 3600e3).toISOString(),
            type: 'point',
            outside: { temperature: 275.15 },
            wind: { speedTrue: 13, directionTrue: 0 }
          })),
        getObservations: async () => [],
        getWarnings: async () => []
      }
    }),
  stop: () => {}
});
```

The server finds new plugins only at startup, so linking or unlinking one needs
a restart. The first provider to register becomes the server default. Remove the
links when you're done, and the `weather-probe-*.json` files the server writes
into `plugin-config-data/`.

### Tile-layer image loads are invisible to Resource Timing — and a cache hit looks like "never fired"

**The trap.** Verifying that a raster chart re-fetches its tiles (auto-refresh,
a time-frame swap, a `LAYERS` change) by watching the page's own network record
does not work, twice over. First, the cross-origin `<img>` loads OpenLayers uses
for tiles produce **no `PerformanceResourceTiming` entry at all** — a
`PerformanceObserver` or `performance.getEntriesByType('resource')` poll in the
Freeboard tab records the app's own XHRs and nothing from the tile server, so a
refresh that fired every minute reads as "the timer isn't running". Second, when
a refresh re-requests the *same* URL, Chrome serves the image it already holds
from its in-memory cache for the life of the page — in 0 ms, with the old pixels
— **even when the server sent no caching headers at all** (IEM's NEXRAD WMS
sends none). No request leaves the browser, so nothing you can watch from the
page distinguishes "refreshed from cache" from "never refreshed", and the chart
looks stale either way. Two confident, wrong "the refresh isn't working" reads
came out of exactly this in one session; the mechanism was fine and the cache
was the bug (#793).

**What to do instead.** Instrument the one thing every tile goes through — the
image's `src` setter — and time the load:

```js
const d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
Object.defineProperty(HTMLImageElement.prototype, 'src', {
  configurable: true,
  get() { return d.get.call(this); },
  set(v) {
    if (/tileserver\.example/.test(v)) {
      const t0 = performance.now();
      this.addEventListener('load', () =>
        console.log(Math.round(performance.now() - t0), 'ms', v), { once: true });
    }
    return d.set.call(this, v);
  }
});
```

A load of ~0 ms is a memory-cache hit; tens to hundreds of ms is the network.
DevTools → Network shows the same thing by eye (memory-cache hits are labelled in
the *Size* column) but can't be scripted. And if the goal is a genuinely fresh
tile, don't rely on the server's `Cache-Control` — make the URL differ
(`startChartTileRefresh` in `chart-utils.ts` now stamps a `_refresh` query
parameter per tick for exactly this reason).

### Asserting on `toLocaleString` output — pin the locale, and reproduce its default

**The trap.** The CI matrix runs on Linux, macOS, Windows and armv7, and each leg
brings its own default locale and time zone. Any spec that asserts on the output of
`toLocaleTimeString()` / `toLocaleDateString()` therefore passes locally and is a
coin flip in CI.

The obvious fix — pass an explicit locale into the code under test — is usually
wrong here, because the behaviour you want to keep is precisely that the app calls
these with **no** locale so it follows the user's. Pinning the locale in the
*source* would delete the thing the test exists to protect.

**What to do instead.** Pin the environment rather than the call. Delegate
`Date.prototype.toLocaleTimeString` to a fixed `Intl.DateTimeFormat` for the
duration of the spec, and restore it afterwards:

```ts
const real = Date.prototype.toLocaleTimeString;
afterEach(() => { Date.prototype.toLocaleTimeString = real; });

Date.prototype.toLocaleTimeString = function (locales?, options?) {
  const opts =
    options && Object.keys(options).length !== 0
      ? options
      : { hour: 'numeric', minute: '2-digit', second: '2-digit' }; // the real default
  return new Intl.DateTimeFormat(locales ?? locale, {
    timeZone: 'UTC',
    ...opts
  }).format(this);
};
```

Fixing `timeZone` matters as much as the locale — without it the assertion still
depends on the CI host.

**The half that is easy to get wrong: reproduce the no-options default.**
`toLocaleTimeString()` called with no options means hour + minute + second, but
`new Intl.DateTimeFormat(locale, { timeZone: 'UTC' })` with no component options
formats a **date** and no time at all. A stub that forwards `undefined` straight
through therefore feeds the pre-fix code a string it never would have seen, and the
red run either fails for the wrong reason or — worse — passes, leaving a test that
looks like a regression guard and is not. Always confirm the red run fails with the
*reported* symptom (for #443: `expected '6:16' to match /^6:16\s?PM$/`).

**Match the day-period separator loosely.** ICU versions disagree on whether the
space before `AM`/`PM` is a plain space or U+202F (narrow no-break space), and the
matrix spans several Node versions. Asserting `'6:16 PM'` with a hard-coded space is
a latent cross-version failure; `/^6:16\s?PM$/` matches both, since JS `\s`
includes U+202F.


### Stubbing `fetch` in a spec: a real `Response` breaks on Node 22

**The trap.** A spec that stubs `fetch` with `async () => new Response(new
Blob([...]))` passes locally on Node 24 and fails every Node 22 leg of CI with
`TypeError: object.stream is not a function`. Under test, `Blob` is jsdom's, but
`Response` is Node's own (undici). Node 22's undici reads the body through
`blob.stream()`, which jsdom's `Blob` doesn't have; Node 24's copes. Nothing in
the code under test is wrong, and the stack points at the spec's own `new
Response(...)` line.

**What to do instead.** Don't build a real `Response` around a jsdom `Blob`.
Return a plain object with just the members the code reads, cast to `Response`:

```ts
const tileResponse = (status: number) =>
  ({ status, ok: status >= 200 && status < 300, blob: async () => new Blob(['png']) }) as unknown as Response;
```

And reproduce a CI-only failure on the Node version CI runs (`nvm use 22`), not the
one on your machine.

---

## When building & running locally

### Build outputs are gitignored

**The trap.** `public/` (the webapp) and `plugin/` (the compiled helper) are build
outputs and are **gitignored** — they won't be in a clean checkout.

**What to do instead.** Build them with `npm run build:web` / `npm run build:helper`
(or `build:all`). The server serves `public/` at the package mount point; see
[`docs/signalk/extension-model.md`](../signalk/extension-model.md) for the base-path
rule.

### Linking the FSK checkout into a server needs `build:all`, not just `build:web`

**The trap.** The package is *both* a `signalk-webapp` and a
`signalk-node-server-plugin`, and its `package.json` `main` is `plugin/index.js`. If
you symlink an FSK dev checkout into a server's `node_modules` with only the webapp
built (`build:web`), the server crashes during plugin registration with
`MODULE_NOT_FOUND` for `…/@signalk/freeboard-sk/plugin/index.js` — the webapp loads
fine, but the missing helper build takes the whole plugin scan down with it, so the
failure looks unrelated to Freeboard.

**What to do instead.** Build **both** sides before linking: `npm run build:all` (or
run `build:helper` alongside `build:web`). The helper compiles to `plugin/`, which is
what `main` resolves to.

### `externalDependencies` also reaches Vite's prebundle under `ng serve`

**The trap.** `angular.json` marks some Node built-ins (`url`, `module`, `fs`, …) as
`externalDependencies`, because wasmoon, the Lua engine behind S-101 charts,
references them and `ng build` cannot resolve them otherwise. Under `ng serve`,
Angular hands the same list to Vite's dependency prebundler. There it overrides
each package's own browser mapping: geotiff, under OpenLayers, maps `url` and
`fs` to `false` for browsers. The prebundled chunks then keep a bare
`import ... from "url"`, and the app dies at load with *Failed to resolve module
specifier "url"*. `ng build` is unaffected, so CI stays green (#1603).

The fix is the `dev-server` build configuration, which empties the list. The
development serve target combines it with `build:development`. Vite then stubs
the built-ins itself (`browser-external:url`). The config looks like dead weight
and JSON can't hold a comment to say otherwise. Folding the serve target back to
plain `build:development` brings the crash back.

**What to do instead.**

- **Keep `dev-server` on the development serve target.** When you add a package
  that needs a new `externalDependencies` entry, run `npm start` as well as
  `build:web`. Only the dev server shows this failure.
- **Don't add `dev-server` to `ng serve -c production`.** Script optimization
  turns prebundling off there, so esbuild bundles `node_modules` and needs the
  externals, just as `ng build` does.
- **A development serve without prebundling won't build.** That covers
  `--no-prebundle` and a disabled Angular cache. With no list, esbuild can't
  resolve wasmoon's `url`. Leave prebundling on.

---

## When submitting a PR

### A PR title is literally a line in the App Store Changelog

**The trap.** Freeboard's App Store "Changelog" tab is generated from PR titles, not
from any hand-written changelog.

**What to do instead.** Treat the title as a release note. The chain is *PR title →
GitHub auto-generated release notes (on a `v*` tag) → App Store Changelog tab*,
colour-coded by `feat`/`fix`/breaking prefix. This is the real reason the
`type(scope):` title convention and one-change-per-PR rule matter so much. (Details:
[`docs/signalk/plugin-publishing.md`](../signalk/plugin-publishing.md).)

### CodeRabbit reviews the PR branch, not the merged result

**The trap.** CodeRabbit diffs against the merge-base and reads context from the
head branch — so if `master` moved after you branched, CR (and CI) reason about a
stale tree and may flag issues already fixed elsewhere.

**What to do instead.** Rebase onto current `master` before relying on a re-review
(`git fetch && git rebase origin/master`, force-push). This rebase is the one
routine exception to the no-force-push rule in
[`CONTRIBUTING.md`](../../CONTRIBUTING.md) — it preserves your individual commits.
The review fixes themselves go in as new commits and a plain `git push`.

### Waiting on a CodeRabbit review — poll the review endpoints, not its prose

Relevant if you script the wait (an agent polling a PR, a CI helper); a human
watching the page sees the comments appear and none of this bites.

**The trap.** Two plausible-looking signals both fail:

- **Grepping the summary comment for wording.** CodeRabbit's summary issue-comment
  does *not* reliably contain "no actionable comments", "Nitpick" or similar — a
  review can complete with its findings only in the review body and inline
  comments, leaving the summary with none of the phrases you matched on. A poller
  gated on that text waits forever on a review that finished minutes ago.
- **Waiting for a rate-limited review to resume by itself.** It never does. When
  CodeRabbit declines to start, that push has spent its trigger: once the window
  passes it does **not** come back to the PR, so a poller waiting for it to
  restart waits forever. The notice *does* now carry a figure — **"Next included
  review available in N minutes"** (38 minutes, observed on an upstream PR in
  August 2026) — so you can schedule a single nudge instead of retrying blind.
  Compute the deadline from the notice comment's `updated_at`, not from when you
  happened to read it.
- **Treating any new CodeRabbit comment as the review.** It posts an
  **acknowledgement** ("Action performed: Review triggered") and then a
  **"currently processing"** notice, both before a review exists. Worse, the
  in-progress notice contains the word *Walkthrough*, so a poller grepping for
  completion wording matches it immediately. Both mistakes produced false "review
  landed" reports in a single session. The reliable completion signal is the
  disappearance of the `review in progress by coderabbit.ai` marker.

  **Do not additionally require the finding count to rise.** A clean review posts
  no `/reviews` entry, no inline comments and no findings at all — its summary
  simply reads *"No actionable comments were generated in the recent review. 🎉"*.
  Waiting for a count above the pre-push baseline therefore hangs forever on the
  most common good outcome. Take the marker's disappearance as completion, then
  read the finding count to decide *what kind* of completion it was.

- **Reading a `/reviews` entry's `commit_id` as "this commit was reviewed".**
  When CodeRabbit **replies on an inline thread** (it acknowledges every fix you
  answer it with), GitHub records that reply as a review too — an entry on
  `/pulls/{n}/reviews` with an **empty body**, stamped with whatever the head
  commit is at that moment. Push a fix, reply on the thread, and seconds later
  there is a CodeRabbit "review" on your new head that is not a review of
  anything. A poller that takes the newest entry's `commit_id` as coverage then
  reports the push as reviewed-clean while the real review is still rate-limited
  (this happened on #779: the status check said *Review rate limited* and the
  summary's coverage marker still named the previous commit). A real review
  entry always has a body; ignore the empty ones, and prefer the summary
  comment's `final_review_risk_coverage` marker (`"coveredCommitId"` with
  `"kind":"reviewed"`) as the statement of which commit was actually reviewed.

**What to do instead.** Watch both signals, because each catches a different
outcome. A count higher than before your push on
`GET /repos/{owner}/{repo}/pulls/{n}/reviews` or `.../pulls/{n}/comments` means
the review landed **with findings** — compare against a baseline, not against
empty, since a re-review adds to what the first one left. But a **clean**
re-review adds nothing to either endpoint, so an unchanged count is not evidence
of anything; there its only trace is CodeRabbit's summary comment updating to
*Review finished* / *no actionable comments*. Poll the counts for findings and
the summary for completion.

After a rate-limited review you must **ask again by hand** — post
`@coderabbitai review` as a PR comment once the window the notice states has
passed. You can also read the budget **without** hitting the limit: every
*successful* review's summary ends with *"Included review availability: Your plan
provides up to N included reviews per hour; M remain after this review."* Reading
`M` after a review tells you whether the next one is free or will be refused, which
is the cheapest way to plan a follow-up push.

Limits are **per repository, per developer**: each person who triggers a review has
their own hourly allowance on each repo. So `M` is the allowance of whoever
triggered that review, not a shared pool. A fork and its upstream don't share one,
and neither do two people working on the same PR. If you're rate-limited, a
collaborator or a maintainer can post `@coderabbitai review` for you, and that
review comes out of their allowance.

Compute the deadline from the notice comment's `updated_at`, not from
when you read it, and allow a small buffer; if it is refused again, a fresh
notice with a fresh figure appears, so repeat against that. For the same reason
a rate-limit report can be **stale**: `cr-status.sh` reads whichever notice is on
the PR, so a `CR-STATUS: RATE-LIMITED` left from an earlier round still shows long
after its window closed. Treat it as current only when the `WINDOW-OPENS` line is
in the future — printed in the past (`-1 min from now`) it is history, and the
real state is "not triggered yet". And remember the green **CodeRabbit** status
check means "the integration ran", not "a review happened" — it is green for a
rate-limited non-review too, with the description reading *Review rate limited*.

### If you stage PRs on your own fork first, CodeRabbit will not review them

**The trap.** Opening a PR on your own fork before sending it upstream is a
reasonable way to get a review privately first — but CodeRabbit skips repositories
with **fewer than 10 stars**, which nearly every personal fork is. It reports the
skip as *"this repository does not receive automatic reviews"*, and its status
check still goes **pass**, so a fork PR looks reviewed and clean when nothing
looked at it at all.

**What to do instead.** Trigger it by hand, as a PR **comment**:

```
@coderabbitai review
```

It is not a body directive — `@coderabbitai ignore` is the only one CodeRabbit
documents as working in a pull request description. The acknowledgement claims the
command is "applicable only when automatic reviews are paused"; that is wrong for
this case and the trigger works regardless.

Two consequences worth planning for, because both cost a rate-limited review:

- **Every push to the fork PR needs the nudge again**, since the skip is a property
  of the repository, not of the PR.
- **Rebuttals do not carry across repos.** CodeRabbit's project learnings are
  per-repo, so every finding you argued down on the fork gets raised again on the
  upstream PR, and only the upstream rebuttal teaches it anything. Keep your
  rebuttal text and expect to post it twice.

Upstream `SignalK/freeboard-sk` is well past the star threshold and reviews
automatically, so none of this applies there.

### A PR that builds on another unmerged PR: open it as a draft, then merge `master` in

**The trap.** A pull request from a fork can only target a branch of the upstream
repository, not your other PR's branch. So a change that depends on an unmerged PR
has to be opened against `master`, and its diff includes every commit of the PR it
builds on. Open it as a normal PR and CodeRabbit reviews that code a second time.
That uses a rate-limited review that the first PR already needed, and it mixes
findings about both changes on the second PR.

The second trap comes after the first PR merges. Maintainers **squash-merge**, so
`master` gains one new commit, not the first PR's commits. Your branch still holds
the original commits, and git treats them as different work. A plain
`git rebase origin/master` replays them on top of the squash commit that already
contains them, so you get conflicts or empty commits to skip.

**What to do instead.**

1. Branch the dependent work from the first PR's branch. Open its PR against
   `master` as a **draft**, and say in the description which PR it builds on.
   CodeRabbit does not review drafts by default. It posts *"Draft PR not reviewed"*,
   and no review is used.
2. If the first PR changes during review, merge its branch into yours again
   (`git merge <first-branch>`). Don't wait until the end, or the two drift apart.
3. Once the first PR is merged, **merge `master` into your branch** and push with a
   plain `git push`:
   ```sh
   git fetch origin && git merge origin/master
   git push
   ```
   Git's three-way merge compares contents, so the first PR's commits and the
   squash commit line up, usually without conflicts. No force-push is needed, so a
   maintainer who has pushed to your branch loses nothing, and CodeRabbit's
   re-review stays incremental. The merge commit disappears when your PR is
   squash-merged.
4. **Build and run the tests before you push.** A merge with no conflicts can
   still produce broken code. On #1475 the first PR's code had been revised after
   the second branched from it, and the merge kept both versions of one block:
   the same variable was declared twice and the build failed.
5. Check that the PR diff now contains only your own commits, and mark it ready
   for review. If no review starts, post `@coderabbitai review` as a comment.

If you would rather keep a linear branch, `git rebase --onto origin/master
<last commit of the first PR>` replays only your own commits. It needs a
force-push, though, so prefer the merge.

### The Prettier CI gate covers only `ts|html` — don't `prettier --write` the CSS or the docs

**The trap.** CI's format check runs `format:check` =
`prettier --check "src/**/*.+(ts|html)"`, so **CSS/SCSS are out of scope**, and the
repo's `.css` files use **4-space** indent (not Prettier's 2). Run a bare
`npx prettier --write some.css` — or even `--check`, which flags every CSS file — and
Prettier reformats the *entire* file to 2-space, burying your one-line change in a
whole-file diff CI never asked for.

**Markdown is out of scope too, and bites harder.** The docs here are hand-wrapped
and use `*emphasis*` and compact tables. Running Prettier over one — say to tidy an
entry you just added to this file — rewrites the **whole** document: every `*` becomes
`_` and every table is re-padded, turning a 50-line addition into a many-hundred-line
diff. `prettier --check` *will* flag these files; that is not a CI failure, it is
Prettier being run somewhere CI never looks.

**What to do instead.** Edit `.css` and `.md` by hand in each file's existing style;
don't run Prettier on them, and don't treat a `--check` warning on one as something to
fix. Only `ts`/`html` go through Prettier (`npm run format`).

### A few old files have CRLF endings — editing one rewrites the whole file

**The trap.** `.gitattributes` sets `* text=auto eol=lf`, but about two dozen
files were committed with Windows line endings before that rule existed (e.g.
`src/app/modules/map/popovers/popover.component.scss` and other stylesheets). Git
leaves them alone until you touch one; then it renormalises the whole file to LF in
your commit. A two-line edit shows up as a 376-line rewrite: CodeRabbit spends a
rate-limited review on it, and a reviewer cannot find your change. Editors and
scripts that rewrite the file in text mode (Python's default `open()`, for one)
convert it too, so it can happen even when you meant to preserve the endings.

**What to do instead.** Before editing a file that hasn't been touched in a while,
check it:

```bash
git ls-files --eol <path>     # i/crlf = it will be renormalised when you commit it
```

If it is `i/crlf`, prefer to make the change somewhere else (an inline style or
template binding instead of the stylesheet, say). If the edit genuinely belongs in
that file, do the renormalisation as its own commit or PR
(`git add --renormalize <path>`) so the real change stays reviewable. Check the
size of your diff (`git diff --stat`) before you push: a line count far bigger than
the change you made is the tell.

---

## Environment-specific

Lessons that apply to a class of setups rather than everyone. Scope each by the
condition that makes it relevant (e.g. *"If you're developing on Windows, …"*, *"If
your charts live on a Raspberry Pi microSD, …"*).

### If an agent drives Freeboard with synthetic mouse drags, the whole app can slide sideways

**The condition.** An AI agent testing in a browser it controls (a built-in
browser pane, a CDP/DevTools-driven tab) pans the chart with synthetic
`left_click_drag` events.

**The trap.** A drag that starts near the left edge of the window, over or beside
the toolbar, can scroll the `mat-sidenav-container` horizontally instead of panning
the map. One observed case moved it 250px. The whole app slides left, leaving a blank
strip on the right and the toolbar partly off-screen. It looks exactly like a layout
bug in whatever you just changed, and it persists until reload.

**What to do instead.** Start drags from the middle of the map, well clear of the
toolbars. Better, move the map through `dev-tools/fsk-mcp` (`fsk_set_view`,
`fsk_fit_bounds`), which is exact and needs no pointer at all. If the app has slid,
reset it from the page instead of reloading:

```js
document.querySelector('mat-sidenav-container').scrollLeft = 0
```

### If you need to debug the armv7 (Cerbo GX) CI leg, reproduce it in Docker

**The condition.** The `test / armv7 (Cerbo GX) / Node 20` job runs the suite under
QEMU emulation and is the only leg that ever shows emulation-timing failures (#689).
You cannot reason about it from a native run — natively the whole suite finishes in
~12s, emulated it takes ~15 minutes.

**The recipe.** Any machine with Docker can run the real thing; `process.arch` comes
back as `arm`, so the `EMULATED_ARM` branches in `vitest-base.config.ts` are exercised
exactly as they are on CI:

```sh
docker volume create fsk_arm_nm && docker volume create fsk_arm_cache
docker run --rm --platform linux/arm/v7 --cpuset-cpus="0,1" \
  -v "$PWD":/app -v fsk_arm_nm:/app/node_modules -v fsk_arm_cache:/app/.angular \
  -w /app node:20-bullseye-slim \
  bash -lc "npm ci --no-audit --no-fund && npm run test:ci"
```

The volumes matter: they keep the emulated `node_modules` and Angular cache off your
host checkout, which holds darwin/arm64 binaries you don't want overwritten. `npm ci`
takes ~45s (prebuilt packages, I/O-bound); the suite takes ~15 min.

**Use `--cpuset-cpus`, never `--cpus`.** `--cpus` caps the CPU *quota* without reducing
the visible core count, and **`os.cpus().length` ignores cgroup limits** — inside a
container pinned to 2 CPUs, `nproc` reports 2 while Node reports the host's count. So
vitest sizes its fork pool from the host, oversubscribes ~8×, and you get 60 workers
failing to start with *"Timeout waiting for worker to respond"* — a dramatic failure
that has nothing to do with whatever you were investigating.

