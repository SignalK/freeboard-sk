# Driving Freeboard-SK from an agent (fsk-mcp)

`dev-tools/fsk-mcp` is a **development-only** Signal K plugin that lets an AI
coding agent control a running Freeboard-SK — set the map view, inspect and edit
routes, run resource queries, push display filters, read live Signal K values —
through [MCP](https://modelcontextprotocol.io/). It turns "put the chart at these
coordinates and this zoom, then tell me what's rendered" into a tool call instead
of a manual click-through, which is far more reliable in a verify-fix loop.

This is the **one-time setup guide**. Once you've wired it up, you don't need to
re-read this — the tools are self-describing to the agent.

## How it works

```text
agent ──MCP/HTTP──► fsk-mcp plugin ──WebSocket──► background runtime ──host bus──► Freeboard-SK
        (:3013/mcp)   (Signal K server)            (hidden iframe in the FSK tab)
```

A browser page cannot listen on a port, so the connection is established
_outward_: Freeboard loads the plugin's headless **background runtime** (a
standard Plotter Extension — see
[`freeboard-plotter-ext-support.md`](../freeboard/freeboard-plotter-ext-support.md)),
which dials the plugin's WebSocket. The plugin also serves an **MCP endpoint**
the agent connects to, and relays each tool call down the WebSocket to the
runtime, which invokes the host API and returns the result.

Nothing here is Freeboard-specific — the runtime drives whatever host answered
the Plotter Extensions handshake — but Freeboard-SK is the reference host and the
usual target.

## Prerequisites

- A **local Signal K server** you can link dev modules into and a Freeboard-SK
  dev build in front of it. If you don't have that yet, set it up first:
  [`../signalk/local-dev-environment.md`](../signalk/local-dev-environment.md).
- An MCP-capable agent (e.g. Claude Code).
- **Node 22.18 or later** for working on `fsk-mcp`: its build script and tests
  are TypeScript that Node runs directly. The built plugin the server loads is
  plain JavaScript.

## Setup

### 1. Install (builds the plugin and the runtime)

```sh
cd dev-tools/fsk-mcp
npm install          # runs the build; emits plugin/index.js and public/runtime.html + bundle
```

The server loads the bundled `plugin/index.js`, not `src/`: after changing the
sources, run `npm run build` (type check + bundle) and restart the server.

`fsk-mcp` has its own `package.json` and is **not** part of the Freeboard build
or npm workspace, so this install is separate from the repo-root `npm i` and
never runs in Freeboard's CI.

### 2. Link the plugin into your local Signal K server

Same mechanism as any dev plugin (see the local-dev guide):

```sh
# in dev-tools/fsk-mcp
npm link

# in your signalk-server checkout
npm link fsk-mcp
```

Restart the server so it re-scans `node_modules` and discovers the plugin.

### 3. Enable it in the server admin UI

**Plugins start disabled.** Open _Server → Plugin Config → "FSK MCP Bridge
(dev)"_, enable it, and (optionally) set the port — default **3013**, bind
address **127.0.0.1**. Save. The plugin status should read something like
`MCP on http://127.0.0.1:3013/mcp, bridge on ws://127.0.0.1:3013/bridge`.

**Then restart the server once more.** The plugin tells Freeboard it exists by
registering a `plotterExtensions` resource provider as it starts, and a provider
registered part-way through a server session doesn't make it into the collection
Freeboard reads. Until you restart, every signal looks healthy — plugin enabled,
port listening, `runtime.html` served, MCP handshake answering — while Freeboard
is never told the extension is there and `fsk_list_sessions` stays empty.

### 4. Open Freeboard-SK

Open your Freeboard-SK dev build against that server in a browser. Because the
plugin is enabled, its background runtime loads automatically and connects to the
bridge — no UI appears (it's headless). Each open Freeboard tab is one "session".

### 5. Wire the MCP endpoint into your agent

For **Claude Code**:

```sh
claude mcp add --transport http fsk http://127.0.0.1:3013/mcp
```

(or add an `fsk` entry under `mcpServers` with that URL to your project's
`.mcp.json`). Any MCP client that speaks Streamable HTTP works the same way.

Confirm the chain end-to-end by asking the agent to call **`fsk_list_sessions`**
— it should show your open Freeboard tab with the host name, version and
capabilities. If the list is empty, see _Troubleshooting_.

## Tools

| Tool                                  | Drives                                | Purpose                                                                                                                   |
| ------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `fsk_list_sessions`                   | —                                     | list connected Freeboard tabs (session id, host, version, capabilities)                                                   |
| `fsk_call`                            | any host method                       | **generic passthrough** — call any host API method by name (covers methods without a dedicated tool, and any added later) |
| `fsk_get_view`                        | `map.getView`                         | read center / zoom / bounds                                                                                               |
| `fsk_set_view`                        | `map.center`                          | center on a coordinate, optionally set zoom                                                                               |
| `fsk_fit_bounds`                      | `map.fitBounds`                       | fit the map to a bounding box                                                                                             |
| `fsk_list_resources`                  | `resources.list`                      | query a resource collection (relayed, authenticated)                                                                      |
| `fsk_set_filter` / `fsk_clear_filter` | `resources.setFilter` / `clearFilter` | display-only resource filters                                                                                             |
| `fsk_show_resources` / `fsk_hide_resources` | `resources.show` / `resources.hide` | show or hide stored resources by `ids` (same as ticking them in the resource list), or `all` of a type. Show only, waypoints only: a standing `match` and `exclusive` (exactly a selection); notes take `match` as the whole layer. Notes can only be shown or hidden as a layer |
| `fsk_list_routes` / `fsk_get_route`   | `route.list` / `route.get`            | inspect the visible routes                                                                                                |
| `fsk_apply_resource_group`            | `resourceGroup.apply`                 | apply a stored resource group to the display (same as checking it in the Resource Groups list)                            |
| `fsk_publish`                         | `events.publish`                      | publish an event onto the extension bus, e.g. to poke an extension's background runtime as its toolbar button would        |
| `fsk_open_window` / `fsk_update_window` | `ui.openWindow` / `ui.updateWindow` | open the bridge's **window probe** in a window over the chart (pass `url` to embed a page from the server, e.g. a webapp), then move, resize, show or hide it |
| `fsk_list_windows` / `fsk_close_window` | `ui.listWindows` / `ui.closeWindow` | list and close the windows the bridge opened |
| `fsk_list_overlays` | `overlay.list` | list the bridge's own overlays — its **scratch layer** (`scratch`), with any `skippedLayers` |
| `fsk_set_overlay_data` | `overlay.setData` | draw GeoJSON on the chart through the scratch layer, showing it (it starts hidden); a feature's `color` and `label` properties style it. The layer is interactive (`actions.overlay`): a feature with an `id` is selectable, headed by its `label`, once the probe action is shown |
| `fsk_set_overlay_state` / `fsk_set_overlay_layer` | `overlay.setState` / `overlay.setLayer` | change the scratch layer's `global-state` (`color`) or one of its style layers (`areas`, `lines`, `points`, `labels`) |
| `fsk_set_action_visibility` | `actions.setVisibility` | show (or hide) the bridge's **probe action**, which applies to every target kind and starts hidden; then choose "FSK MCP probe (dev)" in the chart menu or a feature popover |
| `fsk_set_button_visibility` | `buttons.setVisibility` | show (or hide) the bridge's **probe button** (`bug_report`, "FSK MCP probe (dev)"), which starts hidden; shown, it joins the right-hand toolbar and toggles the window probe |
| `fsk_decorate_button` | `buttons.decorate` | set the probe button's `style` (`normal`, `active`, `warning`, `alarm`), custom `colors` or `badge`; `null` returns one to the manifest value |
| `fsk_list_action_invocations` | `state.get` | the latest choices of the probe: each `action.invoked` with the exact target object the host delivered, newest first |
| `fsk_pick` | `map.pick` | ask the user to pick a point or a feature in Freeboard (prompt and `targets` as an action's); returns `{ pickId }` at once |
| `fsk_cancel_pick` | `map.cancelPick` | end the bridge's pick if it is still on |
| `fsk_list_picks` | `state.get` | the latest answers to the bridge's picks: each `map.picked`, with the exact target or the cancel reason, newest first |

**Targeting a specific tab.** With more than one Freeboard tab open, pass a
`session` id (from `fsk_list_sessions`) to any tool; omit it to use the most
recently connected tab.

**Anything not listed** is reachable via `fsk_call` — e.g.
`fsk_call({ method: "route.create", params: { points: [...] } })`,
`fsk_call({ method: "signalk.put", params: { path, value } })`,
`fsk_call({ method: "units.get" })`. The full method table is in
[`../api/plotter-extensions-api.md`](../api/plotter-extensions-api.md).

**`ui.reload` is the exception.** The bridge is a background runtime, and the
host refuses `ui.reload` from one (`ui.notAllowed`), so `fsk_call` cannot reload
Freeboard. Reload the tab through your browser tools instead.

## Security

- **Dev only, never on a production/boat server.** It is a remote-control channel
  whose only boundary is network reachability. It is excluded from the published
  `@signalk/freeboard-sk` package and has no App Store presence.
- **Default bind is `127.0.0.1`**, so only your machine can reach the bridge and
  MCP endpoint — correct for the usual all-on-one-laptop dev setup. On a loopback
  bind the MCP endpoint also enables DNS-rebinding protection (it rejects requests
  whose `Host` header isn't localhost), so a web page you happen to be browsing
  can't reach it.
- If you must bind to a LAN interface (`0.0.0.0`) to reach a Freeboard tab on
  another machine, set a **token** in the plugin config. It then guards **both**
  the WebSocket bridge and the MCP endpoint (which otherwise takes commands from
  anyone who can reach the port). Point your agent at it with the header:

  ```sh
  claude mcp add --transport http fsk http://<host>:3013/mcp \
    --header "Authorization: Bearer <token>"
  ```

  It's still a _light_ guard — the runtime receives the token via the public
  `bridge-config.json`, so treat it as friction against accidental/casual
  connections, not a real secret. Prefer loopback whenever you can.

## Troubleshooting

- **`fsk_list_sessions` is empty.** Freeboard isn't open, isn't pointed at the
  server running the plugin, or the plugin isn't enabled (the classic disabled
  plugin — step 3). Reload the Freeboard tab after enabling.
- **`fsk_list_sessions` stays empty and the plugin looks fine.** Check whether the
  server is actually advertising the extension — from the Freeboard tab's console:

  ```js
  fetch('/signalk/v2/api/resources/plotterExtensions', { credentials: 'include' })
    .then((r) => r.json())
    .then((j) => console.log(Object.keys(j)));
  ```

  If `fsk-mcp` isn't among the keys, Freeboard has no way to know the extension
  exists and reloading the tab will never help — restart the server (step 3).
  Plugin health is not a useful signal here: `enabled: true`, a listening port, a
  served `runtime.html` and a working MCP handshake are all equally true of an
  unregistered extension.
- **`fsk_list_sessions` stays empty and Freeboard is served over `https`.** The
  bridge is a plain (non-TLS) WebSocket, so a browser blocks the connection from
  an `https` page (mixed content) and no session ever registers. Run Freeboard
  over `http`/`localhost` for this tool. The runtime logs a warning to the browser
  console in this case.
- **Agent can't reach the MCP endpoint.** Check the plugin status line for the
  actual host/port, and that your agent URL matches it. A `127.0.0.1` bind is not
  reachable from another machine.
- **Port already in use.** Change the port in the plugin config (keep it off
  3000, the Signal K server's own port).
- **Commands time out.** The Freeboard tab may have been closed (its session went
  away) or the host doesn't implement that capability — a capability error comes
  back as a tool error naming the reason.
