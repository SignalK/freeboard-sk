# Plotter Extension Provider plugins

A _plotter extension provider_ is a Signal K server plugin that adds optional
UI and behaviour to **chartplotter applications** — widgets overlaid on the
chart, interactive panels, toolbar buttons, resource display filters and
headless background runtimes — without the chartplotter needing to know the
plugin exists. The user installs your plugin from the App Store; any host
chartplotter that supports the mechanism then offers what your plugin
contributes. Freeboard-SK is the reference host.

This guide is the how-to for **writing one**. The wire contract it builds on —
the `plotterExtensions` resource type, the manifest shape, capability
negotiation, the message bus and the host API — is defined in the
[Plotter Extensions API](./plotter-extensions-api.md); keep
it open alongside this guide. General plugin mechanics (`start`/`stop`,
`schema`, `npm link`, debugging) are **not** repeated here — see [Server plugins](https://github.com/SignalK/signalk-server/blob/master/docs/develop/plugins/README.md) for those.
The one exception is the [package keywords](#package-keywords) an extension
must declare.

## It is more than "iframes on a chart"

The visible part of an extension is an iframe (a widget or panel). What makes
it powerful is what that iframe is plugged into:

- **A host API.** From inside the iframe you call host methods to manipulate the plotter UI — drive the map, add a button to open a panel, subscribe to
  live Signal K values, filter resource queries, listen for and react to events.
- **A publish/subscribe message bus.** Every context (widget, panel,
  background runtime) and the host share an event bus. The host emits contract
  events (`state.changed`, `sk.<path>`, `filters.changed`); your code
  (`client.publish`) or a button can publish a topic; contexts from the _same
  or different_ plugins can coordinate over it.
- **Headless background runtimes.** A hidden iframe that runs while your plugin
  is enabled — a client-side service that holds session state and reacts to
  events, so a panel can close without losing work.
- **New resource types with UI around them.** Because a plugin can be a
  resource provider _and_ contribute the panels/widgets/filters that present
  those resources, a single plugin can introduce an entirely new kind of data
  and everything needed to work with it on the chart.

So a "Display value" widget and a route-optimising background service are the
same mechanism at different points on a spectrum.

### Good candidates

- Glanceable instrument readouts overlaid on the chart (a single SK value).
- A search/filter panel over a resource type ("show anchorages within 10 nm").
- A workflow that creates or curates resources (a dive-site logger that
  provides a custom resource type, drops symbols for it, and offers a panel to
  search and route to sites).
- A route tool that reshapes the route the user is editing (the `routes`
  capability) — an auto-router that detours around land, a leg optimiser, a
  "reverse this route" button.
- A chart-layer helper (the `charts` capability) — a button or panel that turns
  a set of charts on or off together, swaps between chart presets, or dims an
  overlay's opacity, driving the host's own chart layers.
- A weather-radar or satellite playback panel (the `charts.time`
  sub-capability) — a scrubber that steps one time-varying chart through its
  frames, with the host doing the drawing.
- A background service that reacts to host events (a route shown or edited, a
  chart shown or hidden, config changed) and computes something.

### Poor candidates

- A full-screen standalone application with its own navigation — that is a
  [webapp](https://github.com/SignalK/signalk-server/blob/master/docs/develop/webapps.md), not an extension. Extensions are guests inside the
  host's chrome.
- Anything that needs to take over the chart, the host's menus, or the whole
  viewport. Extensions interact only through the host API, never the host DOM.
- Heavy, always-running computation in a visible widget. Put work in a
  background runtime and keep widgets glanceable.

## Who does what

The single most important thing to understand before building:

| Concern              | The **host** provides                                                                            | Your **plugin** provides                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| Integration surface  | The bus, the handshake, the capabilities it advertises, the host API methods, the iframe sandbox | A manifest declaring contributions, and the iframe assets that fill them |
| Widget **placement** | The widget areas, the placement UI, and persistence of the chosen layout                         | Only the widget's **size** (`1x1`…`2x2`) and its content                 |
| Panel **chrome**     | The drawer/dialog the panel is shown in, and the open/close controls                             | The panel's content and behaviour                                        |
| Live data, resources | A multiplexed Signal K connection and authenticated resource access, relayed over the bus        | The calls that consume them                                              |
| Enablement           | Nothing — there is no host-side per-extension switch                                             | Enablement _is_ the server plugin being enabled                          |

Two consequences worth stating plainly because they surprise people:

- **A widget never chooses where it appears.** It declares a size; the _user_
  picks the area and cells through host UI, and the host persists that. Your
  code receives a stable `instanceId` for each placement and nothing about
  position, or about which area it is in. (The spec does not prescribe a
  layout to the host either. The reference host happens to offer five areas
  on the chart: 4×2-cell corners and 2×2-cell centers. A host may also offer
  areas off the chart, such as the pages of a side panel.)
- **There is no "enable extension" step in the host.** Presence in the
  `plotterExtensions` collection — i.e. the providing plugin is installed and
  enabled — _is_ the consent signal.

### What is the minimum?

- **Minimum a plugin must deliver:** register the `plotterExtensions` resource
  provider returning a manifest with `apiVersion`, `requires`, and **one**
  contribution (e.g. a single widget), plus the iframe asset that contribution
  points at. That is a working extension.
- **Minimum a host must support to run it:** the bus handshake plus every
  capability your manifest lists in `requires`. A host that cannot meet your
  `requires` simply does not offer your extension; capabilities in `optional`
  are used when present and skipped when not. The reference host implements all
  version-1 capabilities.

## Server side: two responsibilities

The plugin's Node code is deliberately tiny — all UI lives in iframes. It does
two things.

### 1. Register the manifest as a read-only resource

Expose your manifest as a single, read-only resource of the custom type
`plotterExtensions`. No server upgrade is required — it works on current
servers as a user-defined resource type. The manifest is code, not user data,
so the write methods reject:

```js
module.exports = (app) => {
  const PLUGIN_ID = 'my-plotter-extension'
  let running = false

  const buildManifest = () => ({
    /* see "The manifest" below */
  })

  return {
    id: PLUGIN_ID,
    name: 'My Plotter Extension',
    start() {
      running = true
      app.registerResourceProvider({
        type: 'plotterExtensions',
        methods: {
          listResources: async () =>
            running ? { [PLUGIN_ID]: buildManifest() } : {},
          getResource: async (id) => {
            if (!running || id !== PLUGIN_ID) {
              throw new Error(`No such plotterExtensions resource: ${id}`)
            }
            return buildManifest()
          },
          setResource: async () => {
            throw new Error(`${PLUGIN_ID} is a read-only provider`)
          },
          deleteResource: async () => {
            throw new Error(`${PLUGIN_ID} is a read-only provider`)
          }
        }
      })
    },
    stop() {
      running = false
    }
  }
}
```

`registerResourceProvider` is the same server method used by every
[resource provider plugin](https://github.com/SignalK/signalk-server/blob/master/docs/develop/plugins/resource_provider_plugins.md); here the resource
type just happens to be your manifest.

### 2. Serve the iframe assets

Widget, panel and background pages must be reachable from the browser at the
server-relative URLs your manifest declares. The `app` object passed to your
plugin is the Signal K server API — a copy of the server's Express application
extended with the server methods — so it also exposes Express's `use()`. Mount
your asset directory as a top-level static route during startup:

```js
const path = require('path')
const ASSET_BASE = `/plotterext/${PLUGIN_ID}`
const PUBLIC_DIR = path.join(__dirname, '..', 'public')

// in start():
app.use(ASSET_BASE, require('express').static(PUBLIC_DIR))
// manifest urls then point at `${ASSET_BASE}/<page>.html`
```

Express is provided by the server, so requiring it adds no runtime dependency
of your own. A namespaced prefix such as `/plotterext/<package-name>/` keeps
the top-level path collision-free.

Two routes to **avoid**:

- **`/plugins/*`** (e.g. via `registerWithRouter`) — the server gates the
  entire `/plugins` path behind _admin_ authentication, so read-only users
  could not load the assets.
- **The `signalk-webapp` keyword** — it auto-mounts `public/` at
  `/<package-name>/`, but it also lists the package in the server's Webapps
  launcher. Extension assets are only ever loaded inside the host's iframe,
  never launched standalone, so they should not appear there. Omit the keyword
  and self-mount instead.

Serving the asset _bytes_ publicly is not a data-exposure concern: the files
are inert UI code, all data flows through the bus over the user's own
authenticated session, and extension _discovery_ is gated by the authenticated
resources API — an unauthenticated user sees no extensions regardless of how
the assets are served.

## The manifest

The manifest is the contract between your plugin and any host. It names your
required and optional capabilities and lists your contributions. A real one
(from `signalk-poi-search`, which contributes all three visible kinds):

```js
{
  name: 'POI Search',
  description: 'Search points of interest (notes) by name, category and distance.',
  version: pkg.version,
  apiVersion: '1',                                  // extension API major version
  requires: ['panels.iframe', 'resources', 'resources.filter'],
  optional: ['buttons', 'widgets', 'map', 'units'],
  buttons: [
    {
      id: 'open-poi-search',
      title: 'POI Search',
      slot: 'mapToolbar',                           // host-defined placement
      icon: 'travel_explore',                       // Material icon name
      action: { type: 'togglePanel', panel: 'poi-search-panel' }
    }
  ],
  panels: [
    {
      id: 'poi-search-panel',
      title: 'POI Search',
      type: 'iframe',
      url: `${ASSET_BASE}/panel.html`,
      lifecycle: 'keepAlive'                        // stay alive when hidden
    }
  ],
  widgets: [
    {
      id: 'poi-results',
      title: 'POI Search Results',
      type: 'iframe',
      url: `${ASSET_BASE}/widget.html`,
      size: '2x1',                                  // 2 cols × 1 row
      lifecycle: 'whileEnabled'
    }
  ]
}
```

**Top-level fields**

- `apiVersion` (**required**) — the extension API major version your manifest
  targets; this document and spec define `"1"`. A host ignores manifests
  targeting a newer version.
- `requires` — capability ids the host **must** support or it will not offer
  your extension at all. List only what you genuinely cannot work without.
- `optional` — capabilities you _use when present_. Absence must not stop your
  extension running; check at runtime with `client.hasCapability(id)` and
  degrade gracefully.
- Contribution arrays — `widgets`, `panels`, `buttons`, `actions`,
  `background`, `overlays`. Include
  only the ones you provide.

**Capabilities you will reach for** (full list in the spec):

| Capability          | What it lets you do                                           |
| ------------------- | ------------------------------------------------------------- |
| `widgets`           | Contribute chart-overlay widgets (and config panels)          |
| `panels.iframe`     | Contribute iframe panels                                      |
| `panels.state`      | Know when your panels are on screen (`ui.listPanels`, `panel.state` event) |
| `buttons`           | Add toolbar buttons                                           |
| `buttons.visibility` | Show and hide your toolbar buttons as your state changes (`buttons.setVisibility`) |
| `buttons.decorations` | Show state on your toolbar buttons — on/off, a warning, a count (`buttons.decorate`) |
| `actions`           | Add your actions to the host's menus and popovers on chart targets (`action.invoked`) |
| `events.publish`    | Publish your own events onto the bus (`client.publish`)       |
| `signalk.stream`    | Subscribe to live SK path values (`client.signalk.subscribe`) |
| `signalk.put`       | Send SK PUT requests (`client.signalk.put`)                   |
| `resources`         | Run resource queries (`resources.list`)                       |
| `resources.filter`  | Push display filters (`resources.setFilter`)                  |
| `resources.display` | Show and hide individual stored resources — one waypoint, note, region, route or chart (`resources.show` / `resources.hide`) |
| `resources.displayMatch` | Display every resource matching a property `match`, all or none of a type (`all`), or exactly a selection (`exclusive`) |
| `map`               | Read/drive/follow the map view (`map.*`, `map.view` event)    |
| `map.pick`          | Ask the user to pick a point or feature (`map.pick`, `map.picked` event) |
| `routes`            | Read & edit the routes on the chart (`route.*`)               |
| `charts`            | Manage chart-layer display — visibility/opacity/order (`chart.*`) |
| `units`             | Read the user's display-unit preferences (`units.get`)        |
| `nightMode`         | Read/set the host's night-vision display state (`nightMode.*`) |
| `display`           | Draw your widget like the host's own panels — its theme and panel background opacity (`display.get`, `display.changed` event) |
| `resourceGroups`    | Apply a stored resource group to the display (`resourceGroup.apply`) |
| `ui.reload`         | Reload the host's whole page when the user asks — a refresh control for kiosk and touch-only displays (`ui.reload`) |
| `background.iframe` | Run a headless background runtime                             |
| `overlays.image`    | Draw a map layer the host composites (`overlay.*`)            |
| `overlays.data`     | Supply data + a MapLibre style the host draws on the map (`overlay.*`) |
| `actions.overlay`   | Make your data-overlay features selectable, with your actions on them |
| `actions.handlers`  | Take over the host's own Edit and Delete for the waypoints, notes, routes and regions you serve |

**Contribution fields**

- **Widget:** `id`, `title`, `type: 'iframe'`, `url`, `size`
  (`1x1`|`2x1`|`1x2`|`2x2`), optional `configPanel` (id of a panel in the same
  manifest), optional `lifecycle`.
- **Panel:** `id`, `title`, `type: 'iframe'`, `url`, optional `lifecycle`.
- **Button:** `id`, `title`, `slot` (`mapToolbar` is the well-known slot),
  `icon` (Material icon name), `symbol?` (your own art; see *Your own button
  art* below), `visible?` (capability `buttons.visibility`:
  start hidden, then `client.call('buttons.setVisibility', { ids, visible })`
  from your code; not remembered across reloads), `style?` / `colors?` /
  `badge?` (capability `buttons.decorations`: the starting decorations, then
  `client.call('buttons.decorate', { ids, style, colors, badge })` — `style`
  is `normal`, `active` (the function is switched on), `warning` or `alarm`
  and is drawn in the host's own colours; `colors: { fg, bg }` (`#rrggbb`)
  overrides them, also at night, so follow `nightMode.changed` if you set
  them; `badge` is a count, `0` hides it; not remembered across reloads),
  `action` — one of
  `{ type: 'togglePanel'|'openPanel', panel }`,
  `{ type: 'openWindow'|'toggleWindow', panel, …window options }` (capability
  `windows`; see *Windows* below) or
  `{ type: 'publish', topic, params?, scope? }` (see *Publishing your own
  events* below; `sendMessage` is its deprecated alias).
- **Action:** `id`, `title`, `icon?`, `symbol?`, `targets`, `action` (the button action
  types), `default?`, `visible?`, `handles?` — see *Adding actions to the chart* and
  *Taking over Edit and Delete* below.
- **Background:** `id`, `title?`, `type: 'iframe'`, `url`.

**Lifecycle** controls when the host loads a context's iframe:

- **Panels** take `onOpen` or `keepAlive`:
  - `onOpen` (the default) — load when shown, unload when closed (good for
    config panels).
  - `keepAlive` — load on first open, keep running hidden; state survives
    close/reopen.

  A panel never loads before it is first opened; any other value is treated
  as `onOpen`. For work that must run as soon as the extension is available,
  declare a `background` runtime instead.
- **Widgets and background runtimes** are `whileEnabled` — loaded while the
  extension is available (a widget, while it is also placed). It is implied,
  so `lifecycle` can be left out. A host may unload a placed widget while its
  area is not shown, such as a closed side panel, and load it again later, so
  keep settings in instance state rather than in memory.

### Your own button art

A Material icon is the quick choice, but a button or action can carry your own
art. Publish it as a symbol of the Signal K `symbols` resource type (see the
[Symbols API](symbols-api.md)) and name it in `symbol`; keep `icon` as the
fallback for a host that cannot resolve it:

```js
buttons: [
  {
    id: 'open-sights',
    title: 'Sights',
    slot: 'mapToolbar',
    icon: 'explore',                 // fallback
    symbol: 'my-sights:sextant',     // your own art
    action: { type: 'togglePanel', panel: 'sights' }
  }
]
```

To publish the symbol, register your plugin as a read-only `symbols` provider
(the Symbols API's *Provider Behavior* section has the methods) and list the
SVG under an alias in a namespace of your own (`my-sights:sextant`). Serve the
SVG outside `/plugins`, as you serve your iframe assets, so read-only users can
load it. Draw it square, with explicit colours: hosts draw it as authored,
whatever the button's `style` and by day and by night alike, so it must read
on every background the button can show.

## Inside an extension iframe

All the reference contributions are plain JavaScript built on the reference
client library [`signalk-plotterext-bus`](https://github.com/joelkoz/signalk-plotterext-bus)
(the `/extension` entry point). No framework, no TypeScript required. You
connect once, then talk to the host through the returned `client`:

```js
import { connectExtension } from 'signalk-plotterext-bus/extension'

const client = await connectExtension() // resolves after the host handshake

client.context // { kind, id, instanceId, targetInstance, targetWidget }
// (a window context also carries windowId and params; a panel or window an
// action opened carries invocation)
client.hasCapability('map') // is an optional capability available?

await client.call('method', params) // call any host API method (table in spec)
await client.subscribe(['event.name'], (name, params) => {}) // bus events
```

`client` also wraps the most common calls so you do not hand-assemble them:

- `client.state.get(keys?, scope?)` / `client.state.set(values, scope?)` —
  host-persisted key/value storage. Scope defaults to the widget `instance`;
  pass `'extension'` for state shared across all your contexts. Values follow
  the user to every device by default. For a choice that belongs to one screen
  (which windows were open, a layout picked for a phone), pass an options
  object instead of the scope string:
  `client.state.set({ titleBars }, { scope: 'extension', storage: 'device' })`,
  and read it back the same way. `'device'` values stay in this browser and
  are separate from the user's values (capability `state.storage`; a host
  without it keeps everything per user). Never keep secrets in state: a server
  can preset users' values from its defaults.
- `client.signalk.subscribe(paths, ev => …)` — live SK values; the callback
  gets `{ path, value, … }`. Returns an unsubscribe function.
- `client.signalk.put(path, value)` — a SK PUT through the user's session.
- `client.publish(topic, params?, scope?)` — publish your own event onto the
  bus (capability `events.publish`; see *Publishing your own events* below).

The full host method list and the contract events (`state.changed`,
`sk.<path>`, `filters.changed`) are in the
[Host API section of the spec](./plotter-extensions-api.md#host-api-version-1).
The two examples below show the surface in practice.

## Example: a widget (the simplest contribution)

The "Display value" widget shows one Signal K value as text. The HTML is
trivial — a single mount point — so this section is all host API:

```
<!-- display.html (skeleton) -->
<div id="root"></div>
<script type="module" src="display.js"></script>
```

The whole widget lifecycle is four host interactions: **load config**,
**follow the configured path**, **reload when the config panel saves**, and
**open the config panel on long-press**.

```js
import { connectExtension } from 'signalk-plotterext-bus/extension'

const root = document.getElementById('root')
const client = await connectExtension()

let unsubscribe = null

async function applyConfig() {
  // Per-instance config — two placements of this widget are independent.
  const config = await client.state.get() // default scope: this instance

  if (unsubscribe) await unsubscribe()
  root.textContent = config.path ? '--' : 'Not configured'

  if (config.path) {
    // Live values arrive over the host's multiplexed SK connection.
    unsubscribe = await client.signalk.subscribe([config.path], (ev) => {
      root.textContent = ev.value ?? '--'
    })
  }
}

// The config panel writes instance state, which fires state.changed; reload.
await client.subscribe(['state.changed'], () => applyConfig())
await applyConfig()

// Pointer events inside a sandboxed iframe are invisible to the host, so the
// widget detects its own long-press and asks the host to open its config panel.
let timer
addEventListener('pointerdown', () => {
  timer = setTimeout(
    () => client.call('ui.openConfigPanel').catch(() => {}),
    1500
  )
})
addEventListener('pointerup', () => clearTimeout(timer))
```

Points that generalise to every widget:

- **It never positions itself.** It declares `size: '1x1'`; the user placed it
  and the host gave this placement an `instanceId`. `client.state.get()` is
  scoped to that instance automatically.
- **Live data is relayed, not fetched.** `client.signalk.subscribe` rides the
  host's single upstream Signal K connection — you do not open your own.
- **The config loop is the bus.** The config panel saves to this instance's
  state → the host emits `state.changed` → the widget re-reads and re-renders.

(The reference plugin factors this shared wiring into a `common.js` so each
widget file is just a `render()` — but the calls above are exactly what it
does.)

### The config panel side

A widget names a panel with `configPanel: 'instrument-config'`. When the host
opens it, `client.context.targetInstance` is the widget instance being
configured, and `state.set` writes **that** instance's scope:

```js
const client = await connectExtension()
const target = client.context.targetInstance
// read current settings, render a form, then on save:
await client.state.set({ path: chosenPath /* … */ }) // fires state.changed
```

A widget with no `configPanel` still gets a host-provided dialog on long-press
so the user can remove it; the host always provides a Remove affordance.

### Looking like the host's panels

A widget sits on the chart next to the host's own panels, so it should look
like them. With capability `display` the host tells you its theme and how
see-through the user wants panels on the chart:

```css
/* Canvas is the theme's background colour, so it follows color-scheme. */
.card { background: color-mix(in srgb, Canvas var(--card-alpha), transparent); }
```

```js
function applyDisplay({ panelOpacity, colorScheme }) {
  // The host's theme, not the browser's: prefers-color-scheme inside your
  // iframe reflects only the browser, and the host may differ from it.
  document.documentElement.style.colorScheme = colorScheme
  // The card background only; text and marks stay opaque so readings remain
  // legible. null: the user made no common choice, so keep your own look.
  const alpha = panelOpacity ?? MY_DEFAULT_ALPHA
  document.documentElement.style.setProperty('--card-alpha', `${alpha * 100}%`)
}

if (client.hasCapability('display')) {
  applyDisplay(await client.display.get())
  await client.subscribe(['display.changed'], (_name, state) => applyDisplay(state))
}
```

- **Keep your own look when you have to.** On a host without `display`, or
  when `panelOpacity` is `null`, draw the card as you would anyway.
- **Night mode wins.** It applies on top of both fields; follow
  `nightMode.changed` as well (see the `nightMode` capability).

## Example: a panel that drives the host

`signalk-poi-search` is a `keepAlive` panel opened by a toolbar button. It runs
a resource query, shows only the matches on the chart with a display filter,
and fits the map to them — exercising `resources.list`, `resources.setFilter`,
`map.*` and extension-scope state. The form HTML is ordinary (`<input>`s and a
`<button>`); the host API is the interesting part:

```js
import { connectExtension } from 'signalk-plotterext-bus/extension'

const client = await connectExtension()
// Extension-scope state: shared with the companion results widget and a
// reopened panel (a keepAlive panel survives hide/show, but this also lets a
// sibling widget read the summary).
const saved = await client.state.get(undefined, 'extension').catch(() => ({}))

// …render the form from `saved`…

async function runSearch(keyword, category, distanceNm) {
  // Relayed through the host's authenticated session — same auth as the user.
  const collection = await client.call('resources.list', {
    type: 'notes',
    query: { position: [lon, lat], distance: distanceNm * 1852 }
  })

  const matches = Object.entries(
    collection ?? {}
  ).filter(/* keyword/category */)
  const label = `POI: ${matches.length} matches`

  if (matches.length) {
    // Display-only: the host shows just these ids and renders a clearable
    // chip with `label`. It never modifies the stored resources.
    await client.call('resources.setFilter', {
      type: 'notes',
      filter: { mode: 'include', ids: matches.map(([id]) => id), label }
    })

    // `map` is optional — guard before using it.
    if (client.hasCapability('map')) {
      await client.call('map.fitBounds', { bounds }).catch(() => {})
    }
  } else {
    await client.call('resources.clearFilter', { type: 'notes' })
  }

  // Publish a summary for the results widget; also survives reopen.
  await client.state.set({ label, count: matches.length }, 'extension')
}

// The host renders the active filter as a chip the user can dismiss without
// reopening this panel. Reflect that so our UI/state stay in sync.
await client.subscribe(['filters.changed'], (_name, params) => {
  if (params.type === 'notes' && params.active === false) {
    // clear our own state / status
  }
})
```

Points that generalise:

- **Prefer the relayed calls over direct REST.** `resources.list` keeps you
  inside the host's auth/session and its resource semantics. (You _may_ call
  the server REST API directly same-origin when the host API does not suffice —
  the reference panel does that for the vessel position.)
- **Filters are display-only and user-owned.** You push an id set or a property
  `match`; the host must surface it as something the user can clear. Watch
  `filters.changed` so an externally-cleared filter updates your UI.
- **A filter narrows; `resources.show` adds.** A filter can only hide, and it
  lasts only until the user clears it. To change what the user has chosen to
  display — bring one waypoint into view, hide one note — use `resources.show`
  / `resources.hide` (capability `resources.display`) instead. With
  `resources.displayMatch`, `show` also takes a `match` in the filter grammar,
  and `exclusive: true` makes the display exactly the matches: "show every
  marina with diesel, and nothing else" is one call. A `match` is a standing
  choice — marinas the host loads later, as the user pans, follow it too — and
  `all: true` on `show` or `hide` resets the type to everything or nothing.
  Check for the capability first — an older host may ignore these fields.
- **Create, edit and delete through the server.** The host API has no resource
  CRUD: write with the server's resources API (`POST`/`PUT`/`DELETE` on
  `/signalk/v2/api/resources/<type>`), and the host follows the change. Call
  `resources.show` with the new id afterwards, since the user may have narrowed
  that type's display to a chosen few.
- **Follow the viewport, don't poll it.** If your results depend on what the
  user is looking at, subscribe to `map.view` and re-run when it fires — the
  host emits it once the pan/zoom settles, so you get one refresh per gesture.
  Seed with `map.getView` so you have a view before the first change.
- **Bounds can cross the antimeridian.** Every box is `[west, south, east,
  north]` with longitudes in `[-180, 180]`, so a view around 180° has `west`
  greater than `east`. Width is not `east - west` there — see *Bounding boxes*
  in the API spec. `signalk-plotterext-bus` (0.14.0 and later) exports
  `boundsLonSpan`, `boundsContainsLon` and `normalizeBounds` for this, the last
  also converting a map library's unwrapped box. Signal K's own APIs use the
  same convention, so a box passes between them unchanged.
- **Guard optional capabilities** with `hasCapability` and carry on without
  them.

## Example: editing a route

The `routes` capability lets an extension read and rewrite the routes the user
is actively working with — the one or two on the chart, never the whole stored
catalogue. An auto-router is the motivating case: the user draws a route, the
extension reshapes it (below, just *reversing* it as a stand-in for a real
routing engine), and the user saves when happy. The host owns the chart, the
edit buffer and the Save dialog; the extension only supplies geometry.

```js
import { connectExtension } from 'signalk-plotterext-bus/extension'

const client = await connectExtension()

// `routes` is optional — degrade gracefully if the host doesn't offer it.
if (!client.hasCapability('routes')) {
  document.body.textContent = 'This host does not support route editing.'
}

// Lock onto a route. The visible set is small; take the most recent (or, with
// several, let the user pick). A routeId is an opaque handle — never parse it.
async function pickRoute() {
  const { routes } = await client.call('route.list')
  return routes[routes.length - 1]?.routeId ?? null
}

let routeId = await pickRoute()

// Re-read whenever a route changes — by us, by the user's own editing, or by
// another extension. `route.dirty` is the catch-all "it changed, re-fetch"
// signal; `route.visible` means a route entered the set.
await client.subscribe(['route.**'], async (name) => {
  if (name === 'route.visible') routeId = await pickRoute()
  if (name === 'route.dirty' && routeId) {
    render(await client.call('route.get', { routeId }))
  }
})
if (routeId) render(await client.call('route.get', { routeId }))

// The panel's one button: reshape the route. Hand the host a whole new point
// list with `route.replace`; it re-renders the chart and marks the route
// `dirty` (unsaved). Nothing is written to the server.
async function reshape() {
  if (!routeId) return
  const { points } = await client.call('route.get', { routeId })
  const reworked = points.slice().reverse() // ← a real routing engine goes here
  await client.call('route.replace', { routeId, points: reworked })
}

// Save on demand: the host persists it through the user's session and (with
// `dialog: true`) prompts for a name. The route stays on the chart, now saved.
async function save() {
  if (routeId) await client.call('route.save', { routeId, dialog: true })
}
```

Points that generalise:

- **You edit the visible set, not the catalogue.** `route.list` is the one or
  two routes on the chart. Pull a stored route in with `route.show({ ref })`
  first; to browse the whole catalogue, read `/resources/routes` directly.
- **Geometry is staged, never written through.** `route.replace` changes the
  in-memory route and marks it `dirty` — the chart updates, the server does not.
  Only `route.save` persists, and a server-rejected save reports
  `routes.saveFailed` (distinct from the user cancelling the dialog,
  `routes.saveCancelled`).
- **Re-read on `route.dirty`.** It fires for every change whoever made it, so a
  single "on dirty, `route.get`" keeps you in sync without tracking who edited.
- **`routeId` is an opaque handle**, distinct from the saved resource's `href`
  (which `route.save` returns) — the two are not interchangeable.

## Example: playing back a time-varying chart

A plugin that serves weather radar or satellite tiles as a chart resource can
let the user scrub through the last few hours. Declare the chart as
time-addressable — a `time` block on the chart resource, described under
*Time-varying charts* in the API contract — and the host with `charts.time`
retargets that **one** chart to whatever instant the extension asks for. There
is no need to publish one chart resource per frame and swap their visibility.

```js
import { connectExtension } from 'signalk-plotterext-bus/extension'

const client = await connectExtension()
if (!client.hasCapability('charts.time')) {
  document.body.textContent = 'This host cannot scrub time-varying charts.'
}

// Find our chart. Ids are opaque — match on the name we published, or on the
// resource identifier if the host happens to reuse it; never parse them.
const { charts } = await client.call('chart.list')
const radar = charts.find((c) => c.time && c.name === 'NOAA NEXRAD composite')

// Our own plugin knows the real timeline (it serves the frames), so ask it —
// the `time.values` the host reports are only what it last learned.
const frames = await fetch('/plugins/my-radar/timeline/noaa').then((r) => r.json())

// Scrub: retarget the chart to a frame, or back to live with `null`.
async function showFrame(iso) {
  await client.call('chart.setTime', { ids: [radar.id], time: iso })
}
async function live() {
  await client.call('chart.setTime', { ids: [radar.id], time: null })
}

// Animate at our own cadence; the host keeps the previous frame drawn until
// the next has loaded, so a slow or offline link degrades to a still, not a
// blank layer.
let i = 0
const playing = setInterval(() => showFrame(frames[i++ % frames.length]), 900)

// Stay in sync whoever moves the time — the user's own scrubber in the host
// counts too.
await client.subscribe(['chart.time'], (_name, { id, time }) => {
  if (id === radar.id) renderPosition(time)
})
```

Points that generalise:

- **One chart, many instants.** The resource's `url` is the live frame and
  `time.url` (with `{time}`) is the template for a specific one. WMS/WMTS
  sources need no template — the host uses the standard `TIME` dimension.
- **The host does not snap.** It passes the instant through; resolve it to a
  real frame on your tile endpoint (nearest is friendliest), or pick from a
  timeline you trust.
- **`null` means live**, and a chart with a `refreshInterval` only
  auto-refreshes while it is live.
- **Declaring `time` is harmless on a host without `charts.time`** — it draws
  the chart from `url` exactly as before.

## Background runtimes

A `background` contribution is a hidden iframe with no UI that the host loads
**while your plugin is enabled** (capability `background.iframe`), independent
of any panel or widget being open. It speaks the same bus protocol; its
`client.context.kind` is `'background'`.

The canonical pattern: a panel does its real work in a runtime that holds the
session state, so the panel can **close itself** (`ui.closePanel`) without
losing it and reattach on reopen. To poke a runtime, give a button a
`publish` action, or call `client.publish` from a panel, with a topic the
runtime subscribed to with `client.subscribe`; results flow back through the
normal events (`state.changed`, `filters.changed`) or a topic the runtime
publishes in return. A runtime drives the host, not the other way around, in
this version.

## Publishing your own events

With the `events.publish` capability your contexts can publish events as well
as subscribe to them. Any subscriber whose pattern matches receives it, exactly
as it would a host event:

```js
// Panel: tell the background runtime to re-run, and keep it in the family.
await client.publish('poi-search.refresh', { radius: 20 }, 'extension')

// Background runtime: listen, then broadcast the result to anyone interested.
await client.subscribe(['poi-search.refresh'], async (_name, { radius }) => {
  const count = await runSearch(radius)
  await client.publish('poi-search.results', { count }) // scope defaults to 'all'
})
```

- **Scope.** `'all'` (the default) reaches every subscribed context, in any
  extension. `'extension'` reaches only your own extension's contexts.
- **You hear yourself.** A context that subscribed to the topic it publishes
  receives its own event too.
- **No sender, no reply.** The event carries only the topic and `params`, so
  include anything receivers need (e.g. who sent it) in `params`. Nothing comes
  back; `client.publish` resolves once the host has delivered it.
- **Namespace your topics with dots** (`<extension-id>.<name>`), so one
  `client.subscribe(['poi-search.*'], …)` catches them all; wildcards match
  whole dot-separated segments, so a colon-joined `poi-search:refresh` can only
  be subscribed to by its full name (it still works). Traffic you publish with
  `'extension'` scope never reaches other extensions, so collisions matter less
  there, but your subscriptions still hear other extensions' `'all'` events of
  the same name. Publishing a host event name (e.g. `route.saved` after you
  changed a route on the server yourself) is allowed and deliberate: other
  contexts react as if the host had sent it.

The same thing from a toolbar button, with no code:

```json
{
  "id": "refresh-pois",
  "title": "Refresh nearby POIs",
  "slot": "mapToolbar",
  "icon": "refresh",
  "action": { "type": "publish", "topic": "poi-search.refresh", "scope": "extension" }
}
```

On a host without `events.publish`, `client.publish` fails and a `publish`
button does nothing. A manifest that must still work there uses the deprecated
`sendMessage` action type without a `scope`; it reaches every subscribed
context.

## Knowing when your panel is on screen

A `keepAlive` panel stays loaded when the user closes it or opens another panel
in its place, so it keeps running out of sight. With the `panels.state`
capability (list it under `optional`) it can tell, and stop work nobody can
see: here a panel showing a camera feed drops the stream while hidden.

```js
const client = await connectExtension() // a keepAlive panel
const self = client.context.id

function apply({ visible }) {
  if (visible) startStream()
  else stopStream()
}

if (client.hasCapability('panels.state')) {
  // Subscribe first, then read the current state, so no change is missed.
  await client.subscribe(['panel.state'], (_name, state) => {
    if (state.panel === self) apply(state)
  })
  const { panels } = await client.call('ui.listPanels')
  apply(panels.find((p) => p.panel === self) ?? { visible: true })
} else {
  startStream() // no visibility reports: behave as before
}
```

Things to know:

- **Every context of your extension gets the event**, not only the panel it is
  about, so a background runtime can follow whether its panels are showing.
  Filter on `panel` (and `targetInstance` for a configuration panel).
- **`visible` is the host's presentation**, not the browser tab: a hidden tab
  leaves it `true`. Combine it with `document.visibilityState` if you care
  about both.
- **`collapsed`** means the host shows the panel reduced to its header. The
  panel is still `visible`; decide for yourself whether that counts as out of
  sight. Hosts without the feature always report `false`.
- A panel in a floating window is a `window` context: follow it with
  `window.state` instead (see *Windows* below).

## Windows

With the `windows` capability, any of your iframe panels can also open in a
**floating window** over the chart, instead of in the host's drawer. Your code
opens it at runtime with `ui.openWindow`, positions and sizes it, and can open
the same panel several times with different `params`. The host owns the frame,
the title bar and the close control; your page fills the rest. The full
contract is in the spec's [Windows section](./plotter-extensions-api.md#windows).

The simplest way in needs no code at all: a toolbar button whose action is
`toggleWindow` opens the panel in a window, and pressing it again hides or
closes it:

```json
{
  "id": "show-sounder",
  "title": "Echo sounder",
  "slot": "mapToolbar",
  "icon": "waves",
  "action": {
    "type": "toggleWindow",
    "panel": "viewer",
    "params": { "app": "/signalk-wifish/" },
    "geometry": { "anchor": "bottom-right", "width": 480, "height": 240 },
    "userClose": "hide",
    "restoreKey": "sounder"
  }
}
```

For anything more (several windows, reopening them at startup, reacting to the
user closing one), drive windows from code. Here a background runtime keeps an
echo sounder webapp running in a window that the user can hide and bring back
without losing its history:

```js
import { connectExtension } from 'signalk-plotterext-bus/extension'

const client = await connectExtension() // a background runtime
if (!client.hasCapability('windows')) {
  // No windows on this host: fall back to the drawer, or do nothing.
}

const sounder = await client.call('ui.openWindow', {
  panel: 'viewer', // an iframe panel in this manifest
  params: { app: '/signalk-wifish/' },
  title: 'Echo sounder',
  geometry: { anchor: 'bottom-right', offset: { x: 16, y: 16 }, width: 480, height: 240 },
  userClose: 'hide', // the user's close control hides it; it keeps running
  restoreKey: 'sounder' // reopen where the user last left it
})

// The toolbar button publishes this topic (a `publish` button action).
await client.subscribe(['my-ext.toggle-sounder'], async () => {
  const { windows } = await client.call('ui.listWindows')
  const w = windows.find((x) => x.windowId === sounder.windowId)
  await client.call('ui.updateWindow', {
    windowId: sounder.windowId,
    visible: !w?.visible
  })
})
```

The `viewer` panel reads what to show from its handshake:

```js
const client = await connectExtension()
client.context // { kind: 'window', id: 'viewer', windowId, params: { app } }
document.querySelector('iframe').src = client.context.params.app
```

Things to know:

- **What you ask for is a request.** The host clamps every window to its window
  area and may show it as a full-width `sheet` or `fullscreen` (on a phone, for
  example). Read the actual geometry from the returned state, and subscribe to
  `window.bounds` / `window.state` if you need to follow it.
- **The user can always close a window on screen** from its title bar; listen
  for `window.closed` and do not reopen a window the user just closed
  (`reason: 'user'`) unless they ask for it. **A window you hide is yours to
  bring back:** hosts are not required to offer one, so give the user a way back,
  such as a `toggleWindow` button.
- **Windows end with the page.** They do not survive a reload, and the host
  never reopens them by itself; reopen them from a background runtime, with a
  `restoreKey` so they come back where the user put them.
- **Hidden windows keep running**, but the browser may throttle their drawing.
  Use them for state you cannot rebuild cheaply, not as a free place to park
  work.
- **`modal: true`** is for something the user must answer now. Only one modal
  window can be open at a time, and it cannot be hidden.

## Drawing a map layer

With `overlays.image`, your plugin draws a layer **on the chart** — a depth
survey, a radar picture, a heatmap — and the host stacks it with its own
layers. You do not bring a map library: the host tells you exactly which box to
draw, at what size, and you hand back a transparent image.

```jsonc
{
  "requires": ["background.iframe", "overlays.image"],
  "background": [{ "id": "renderer", "type": "iframe", "url": "/plotterext/my-plugin/renderer.html" }],
  "overlays": [{ "id": "depth", "title": "Live depth", "type": "image",
                 "runtime": "renderer", "band": "aboveCharts", "opacity": 0.85 }]
}
```

The runtime answers each `overlay.request` with one frame. Do the drawing in a
Worker, so a heavy render never stalls the chart:

```js
// renderer.html — the background runtime
const client = await connectExtension()
const worker = new Worker('./render-worker.js') // draws into an OffscreenCanvas
let latest = null   // the newest request
let busy = false    // one frame in flight

async function draw() {
  if (busy || !latest) return
  busy = true
  const req = latest
  // the worker renders req.extent at req.width x req.height and replies with
  // canvas.transferToImageBitmap()
  const image = await renderInWorker(worker, req)
  const res = await client.call(
    'overlay.frame',
    { overlayId: req.overlayId, requestId: req.requestId, extent: req.extent, image },
    { transfer: [image] }
  )
  busy = false
  if (!res.accepted || latest !== req) draw() // a newer request arrived meanwhile
}

await client.subscribe(['overlay.request'], (_name, req) => { latest = req; draw() })
await client.subscribe(['overlay.state'], (_name, st) => {
  if (!st.visible || st.suspended) worker.postMessage({ release: true }) // free the GPU
})
```

Things to know:

- **Draw north-up, in Web Mercator.** The image is an axis-aligned box in
  EPSG:3857 metres, pixels spaced evenly in Mercator — not evenly in latitude.
  The host rotates it with the map. Use the advisory `rotation` only to keep
  text and symbols upright.
- **Live data:** when your data changes, send a frame **without** a `requestId`
  for the extent of the last request. The host may drop some to keep pace.
- **Respect the budget.** Draw exactly `width` × `height`; the host chose
  `pixelRatio` to fit the device's memory. Release your WebGL context while the
  overlay is hidden or suspended.
- The user shows, hides and fades the layer in the host's own layer controls;
  your manifest's `visible` and `opacity` are only the starting point.
- **Settings belong on the layer.** Name a panel in the overlay's `configPanel`
  and the host offers it from the overlay's row in its layer controls, with
  `client.context.targetOverlay` set to the overlay id — no separate toolbar
  button needed. Ask for the density you need with `preferredPixelRatio` (the
  host still clamps it), and pace live frames by the request's `liveInterval`.

### Animating a map layer

Wind or current particles, a radar sweep, a moving front: an animated layer is
an image overlay that sends live frames at a steady rate. Declare the rate you
want with `preferredLiveInterval` (milliseconds between frames: `33` is about
30 frames a second, `100` is 10), and list `overlays.animated` in `optional`.
A host without it gives you its normal live-frame pace, and the layer still
works, just less smoothly.

```jsonc
{
  "requires": ["background.iframe", "overlays.image"],
  "optional": ["overlays.animated"],
  "overlays": [{ "id": "wind-flow", "title": "Wind flow", "type": "image",
                 "runtime": "renderer", "band": "aboveCharts",
                 "preferredLiveInterval": 33 }]
}
```

The host decides the actual rate. It may grant a longer interval than you asked
for, animate only one overlay at a time, slow you down when compositing gets
expensive, or not animate at all when the user asks for reduced motion. Pace by
the interval you were given, not the one you asked for. Building on the runtime
above:

```js
let interval = null // the host's latest grant
let timer = null

function tick() {
  timer = setTimeout(tick, interval ?? 200)
  if (latest && !busy) sendLiveFrame(latest) // no requestId: a live frame
}

await client.subscribe(['overlay.request'], (_name, req) => {
  latest = req
  interval = req.liveInterval ?? interval
  draw() // answer the request first
  if (!timer) tick()
})
await client.subscribe(['overlay.state'], (_name, st) => {
  if (st.liveInterval !== undefined) interval = st.liveInterval
  if (!st.visible || st.suspended) {
    clearTimeout(timer)
    timer = null
    worker.postMessage({ release: true })
  }
})
```

- **Advance the animation in the Worker,** and draw each frame there
  (`OffscreenCanvas`, then `transferToImageBitmap()`). Keep one frame in flight:
  await each `overlay.frame` before sending the next.
- **A refused frame is normal.** During a pan or zoom the host keeps moving the
  last frame and refuses live frames (`overlays.throttled`) until the view
  settles, then sends a new request. Skip the frame; don't reset your particles.
- **Stop when hidden or suspended.** Stop the timer and release your graphics
  resources until the overlay is shown again.

## Drawing a map layer from data

With `overlays.data` you do not draw at all. You serve your data — depth grids
as `raster-dem` tiles, contours and points as GeoJSON or vector tiles — and
describe how it should look in a **MapLibre style**. The host draws it with its
own map stack. This is the cheaper and more portable choice whenever your layer
can be expressed as data plus a style; keep `overlays.image` for pictures that
genuinely need your own renderer.

```jsonc
{
  "requires": ["overlays.data"],
  "optional": ["background.iframe", "signalk.stream", "units"],
  "background": [{ "id": "live", "type": "iframe", "url": "/plotterext/my-plugin/live.html" }],
  "overlays": [{ "id": "depth", "title": "Live depth", "type": "data",
                 "band": "aboveCharts", "opacity": 0.85,
                 "style": "/plotterext/my-plugin/depth-style.json" }]
}
```

The style is an ordinary MapLibre style document with `version`, `sources`,
`layers` and, if you use them, `state` variables. Serve it and the tiles from
your plugin's public path. Without a runtime the layer is static. Add one when
your data changes while the user watches:

```js
// live.html — keeps the layer current
const client = await connectExtension()
const DRAFT = 'design.draft.maximum'

// 1. Colours follow the draft: rebuild the ramp's literal stops and send them.
await client.signalk.subscribe([DRAFT], (ev) =>
  client.call('overlay.setLayer', {
    overlayId: 'depth', layer: 'shading',
    paint: { 'color-relief-color': rampFor(ev.value) }
  }))

// 2. Labels follow the user's depth unit.
const { units } = await client.call('units.get')
await client.call('overlay.setState', {
  overlayId: 'depth', values: { unitFactor: metresTo(units.depth) }
})

// 3. New soundings: once the plugin has folded one in, refetch only the tiles
//    it touched — one per zoom level of your pyramid.
onSoundingStored(({ lon, lat }) =>
  client.call('overlay.refresh', {
    overlayId: 'depth', source: 'depth', tiles: tilesAt(lon, lat, 0, 18)
  }))
```

Things to know:

- **Depth is negative elevation.** Encode metres as `terrarium` (or `mapbox`,
  or `custom`) and declare `tileSize` if it is not 512.
- **The ramp is a plain `interpolate` with literal stops.** No `step`, no
  `global-state` inside `color-relief-color`; for a hard colour edge put two
  stops a hair apart. To make colours follow draft or tide, rebuild the stops
  and send them with `overlay.setLayer`, as above.
- **No data** is a value below any real depth (terrarium black, −32768 m)
  given transparent stops; answer 404 or 204 for an empty tile. Serve opaque
  pixels: hosts differ on whether a transparent one is drawn.
- **Contours are yours to generate**, as line features. Label them, and your
  points, with `symbol` layers. The host picks the font.
- **Check what was drawn.** `overlay.list` reports any layer the host could not
  draw in `skippedLayers`. Keep to the core in the spec (*Data overlays → What a
  host draws*) and the list stays empty.
- **Serve changing tiles with `Cache-Control: no-cache`**, and refresh only the
  tiles that changed. The host may merge several changes into one redraw.
- Points you compute in the browser go straight in with `overlay.setData`
  (whole collections, or `upsert` / `remove` by feature id).
- Settings, the band, and the user's show, hide and fade work as for an image
  overlay (see above).

## Adding actions to the chart

With the `actions` capability you add your own entries to what the user can do
on the chart: "Smart route to here" on an empty spot, "Take bearing" on a
landmark, "Weather-optimise" on a route. You declare them in the manifest; the
host shows them in its own menus and popovers and tells you when one is chosen.

```jsonc
{
  "requires": ["actions", "routes", "background.iframe", "panels.iframe"],
  "optional": ["windows", "events.publish"],
  "background": [{ "id": "router", "type": "iframe", "url": "/plotterext/my-router/router.html" }],
  "panels": [{ "id": "optimiser", "title": "Optimise route", "type": "iframe",
               "url": "/plotterext/my-router/optimiser.html" }],
  "actions": [
    {
      "id": "route-to",
      "title": "Smart route to here",
      "icon": "alt_route",
      "targets": ["position", "waypoint", "note"],
      "action": { "type": "publish", "topic": "my-router.routeTo", "scope": "extension" }
    },
    {
      "id": "optimise",
      "title": "Weather-optimise",
      "targets": ["route"],
      "action": { "type": "openWindow", "panel": "optimiser" }
    }
  ]
}
```

The background runtime does the work for the first action:

```js
// router.html
const client = await connectExtension()
await client.subscribe(['my-router.routeTo'], async (_name, { target }) => {
  const to = target.featurePosition ?? target.position
  const points = await planRoute(await boatPosition(), to)
  await client.call('route.create', { points, name: `To ${target.name ?? 'here'}` })
})
```

The window for the second reads the route it was opened on: from its handshake
when the action opens it, and from the event when the user chooses the action
again while the window is open (the host raises the same window):

```js
// optimiser.html
const client = await connectExtension()
const load = async ({ target }) => show(await client.call('route.get', { routeId: target.routeId }))

if (client.context.invocation) load(client.context.invocation)
await client.subscribe(['action.invoked'], (_name, inv) => inv.actionId === 'optimise' && load(inv))
```

Things to know:

- **`targets` narrow what an action applies to.** A target kind on its own
  applies to all of its kind. Add `match` (the `resources.setFilter`
  conditions) to narrow it: notes with the anchorage icon, chart features of
  class `LNDMRK`. Vessels narrow with `self: true` or `false`. The full list of
  kinds is in the spec (*Actions → Targets*).
- **The host shows the name, your title stays short.** The host labels the
  menu or popover with the target's name, so title the action "Take bearing",
  not "Bearing to …".
- **Use `featurePosition` for the thing, `position` for the click.** A tap
  lands near a landmark, not on it. Bearings, ranges and routes to a feature
  start from `featurePosition`.
- **A target is identity, not content.** Resources come with `id` and `href`;
  fetch the object if you need more. A route the user has on the chart also has
  a `routeId` for the `route.*` methods.
- **Every action also emits `action.invoked`.** A `publish` action therefore
  reaches you twice: as its own topic, with `actionId` and `target` added to its
  `params`, and as `action.invoked`. Listen to one of them. On a host without
  `events.publish` the topic goes to every subscribed context, other
  extensions' included; `action.invoked` always stays yours.
- **Actions that depend on your state** — "Resolve fix" only while a session
  is running — start hidden with `"visible": false` and are switched by your
  code as the state changes. The host does not remember this across reloads,
  so set it again when your runtime starts:

  ```js
  await client.call('actions.setVisibility', { ids: ['resolve-fix'], visible: sessionActive })
  ```

- **Nothing of yours has to be running** for an action to be offered: the host
  builds its menus from the manifest. The action loads whatever it opens.
- **`togglePanel` and `toggleWindow` act as open** for an action: choosing it
  again on another target should show that target, not close the panel.
- Unknown target kinds are ignored, so a host that predates a kind simply does
  not offer the action there.

### Actions on your own map features

With `actions.overlay` the features of a data overlay can be selected like the
host's own. Mark the overlay `interactive`, give your features ids, and target
them with `overlayFeature`:

```jsonc
{
  "requires": ["overlays.data", "actions", "panels.iframe"],
  "optional": ["actions.overlay", "windows", "events.publish"],
  "panels": [{ "id": "buoy", "title": "Buoy", "type": "iframe",
               "url": "/plotterext/my-buoys/buoy.html" }],
  "overlays": [{ "id": "buoys", "title": "Weather buoys", "type": "data",
                 "style": "/plotterext/my-buoys/style.json",
                 "interactive": true, "interactiveLayers": ["buoy-icons"],
                 "titleProperty": "station" }],
  "actions": [
    { "id": "details", "title": "Buoy details", "default": true,
      "targets": [{ "kind": "overlayFeature", "overlays": ["buoys"] }],
      "action": { "type": "openWindow", "panel": "buoy" } },
    { "id": "route-to", "title": "Route to buoy",
      "targets": [{ "kind": "overlayFeature", "overlays": ["buoys"] }],
      "action": { "type": "publish", "topic": "my-buoys.routeTo", "scope": "extension" } }
  ]
}
```

- **A tap runs the `default` action**, here the details window. Without a
  default the host shows a popover titled by `titleProperty`, with your actions
  as its buttons. A right-click or long-press shows the actions in a menu
  either way.
- **Every selectable feature needs an id**: the top-level `id` of a GeoJSON
  feature, or a `promoteId` on a vector source. Features without one cannot be
  selected.
- `target.properties` are your feature's own properties and `target.featureId`
  its id, so you rarely need to look it up.
- Only your own overlays' features are your targets; other extensions cannot
  put actions on them.

### Taking over Edit and Delete

A plugin that serves resources often has rules the host can't know: a dive
site's mooring must belong to a site, a site with moorings can't be deleted.
With `actions.handlers` you take over the host's own **Edit** and **Delete**
for the resources you serve. The user presses the same Edit and Delete they
always do — in a popover, an info panel, a list — and your action runs instead
of the host's editor or delete.

```jsonc
{
  "requires": ["actions", "panels.iframe"],
  "optional": ["actions.handlers", "windows"],
  "panels": [
    { "id": "editor", "title": "Dive site", "type": "iframe", "url": "/plotterext/my-dive-sites/editor.html" },
    { "id": "delete", "title": "Delete dive site", "type": "iframe", "url": "/plotterext/my-dive-sites/delete.html" }
  ],
  "actions": [
    { "id": "edit-site", "title": "Edit dive site", "handles": "edit",
      "targets": [{ "kind": "waypoint", "match": [{ "path": "type", "op": "in", "value": ["divesite:site", "divesite:mooring"] }] }],
      "action": { "type": "openWindow", "panel": "editor" } },
    { "id": "delete-site", "title": "Delete dive site", "handles": "delete",
      "targets": [{ "kind": "waypoint", "match": [{ "path": "type", "op": "in", "value": ["divesite:site", "divesite:mooring"] }] }],
      "action": { "type": "openWindow", "panel": "delete", "modal": true } }
  ]
}
```

- **One action per control.** `handles` is `"edit"` or `"delete"`; the
  action's `targets` say which resources. Waypoints, notes, routes (stored
  ones) and regions can be handled.
- **The host does nothing itself.** It doesn't open its editor, confirm a
  delete or write anything. Your panel or window does all of it, and writes
  through the resources API. The host picks up the change like any other.
  Delete attached notes yourself if they should go too.
- **Read the target, as for any action.** `context.invocation` (or
  `action.invoked`) carries `{ actionId, target, handles }`. From a list or a
  dialog there is no tap, so the target has no `position`. Use
  `featurePosition` (a waypoint, a note with a position) or fetch `href`; a
  note attached to a route or region may have no location at all.
- **Move stays with the host.** It saves the new position through the
  resources API, so enforce position rules in your resource provider. The host
  tells the user when the server refuses.
- **Don't use `readOnly` to steer users to your editor.** `readOnly` means
  nobody edits it, and the host disables Edit and Delete even with a handler.
  Keep it for what really can't be changed.
- **Older hosts show it as a normal action**, next to their own Edit, which
  still opens their editor. Keep the rules that must always hold in your
  resource provider, so a write that breaks them is refused whoever makes it.
- **Hiding the action** (`actions.setVisibility`) gives Edit or Delete back
  to the host.

## Asking the user to pick something

Sometimes your panel needs the user to choose something on the chart: a
destination, a waypoint to route to. With `map.pick` the host shows your prompt
and a cancel control, and hands you what the user taps:

```js
await client.subscribe(['map.picked'], (_name, picked) => {
  if (picked.cancelled) return status('Cancelled')
  setDestination(picked.target)
})
pickButton.onclick = () =>
  client.call('map.pick', { prompt: 'Select a waypoint or tap a spot',
                            targets: ['waypoint', 'position'] })
```

- **The answer is an event**, `map.picked`. Subscribe before you call.
- **`targets` say what may be picked**, as for actions. Without them it is a
  point. List only feature kinds and taps elsewhere are ignored until the user
  picks one or cancels.
- **One pick, one select.** To collect several points, pick again after each
  answer. A new pick from anywhere replaces the one that is on (`reason:
  'superseded'`).
- **The pick can end without you.** The user cancels, or starts drawing a
  route, and you get `cancelled: true` with the reason. Reset your UI on it.
- `map.pick` is refused with `map.pickBusy` while the user is drawing, measuring
  or editing.

## Reference implementations

Copy these — they are written to be read and adapted (an AI coding agent does
well pointed at the spec plus one of these as a template):

- [`signalk-instrument-widgets`](https://github.com/joelkoz/signalk-instrument-widgets)
  — gauge, meter, switch and display-value widgets with a shared, unit-aware
  configuration panel. The smallest end-to-end example.
- [`signalk-poi-search`](https://github.com/joelkoz/signalk-poi-search) — a
  toolbar button, a `keepAlive` search panel and a results widget exercising
  resource queries, display filters and map control.
- [`signalk-plotterext-bus`](https://github.com/joelkoz/signalk-plotterext-bus)
  — the client/host library and the authoritative wire-format documentation.

## Package keywords

Your `package.json` `keywords` decide whether users can find your extension.
Declare:

```json
{
  "keywords": [
    "signalk-node-server-plugin",
    "signalk-category-plotter-extensions",
    "signalk-category-chart-plotters"
  ]
}
```

- **`signalk-node-server-plugin`** (required) — lists the package in the
  Signal K App Store and makes the server start it, which is when your plugin
  registers its manifest and mounts its assets. A package without it can be
  neither installed from the App Store nor run.
- **`signalk-category-plotter-extensions`** (required) — marks the package as
  a plotter extension, and does two things:
  - **It lists your extension under the App Store's _Plotter Extensions_
    category** (Signal K server 2.36.0 and later). Without it, users browsing
    that category will not see your extension.
  - **It lets hosts find your extension.** Hosts find installable extensions
    by searching the npm registry for this keyword
    (`keywords:signalk-category-plotter-extensions`), so a host can offer to
    send the user to the App Store to install one.
- **At least one other `signalk-category-*` keyword** (recommended) — the
  App Store category that fits what your extension does: `chart-plotters`,
  `weather`, `ais`, `utility`, and so on. This also places your extension in
  a category on servers older than 2.36.0, which don't know _Plotter
  Extensions_. The server only shows categories it knows and silently ignores
  the rest; the current list is `CAT_KEYWORDS_TO_NAMES` in the server's
  [`src/categories.ts`](https://github.com/SignalK/signalk-server/blob/master/src/categories.ts).

## Declaring companion plugins

When your extension is more useful alongside another plugin (e.g. it searches
resources another plugin provides), declare the relationship through the App
Store recommendation mechanism rather than a hard dependency:

```json
{
  "signalk": { "recommends": ["<plugin-name>"] }
}
```
