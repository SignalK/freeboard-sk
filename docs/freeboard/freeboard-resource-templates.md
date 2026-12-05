# Freeboard-SK: Resource Templates and Structured Waypoints

A **resource template** declares, as a JSON Schema, the typed fields that a
Signal K resource carries in its existing properties bag. A resource names its
template in its root `type`. A waypoint whose `type` names a template is a
**structured waypoint**: a marina with fuel and depth, a dive site with its
maximum depth. That data can be displayed, edited as a form, filtered and
exported, without needing a change to Signal K, the server or Freeboard.

Freeboard-SK is the **reference client**. This document is written for agents
and contributors working on that support. It gives:

1. a summary of the contract (the two RFCs below), so you know the rules before
   you touch the code;
2. a map of how Freeboard implements it;
3. the invariants a change must not break, and how to test.

## Where the contract lives

The contract is defined in two RFCs on `SignalK/signalk-server`. **They are
authoritative, and they are still changing.** Sections 1 and 2 below summarise
them, but where this document and an RFC disagree, the RFC wins. Read the live
issue before you rely on a detail, and before any change that implements or
interprets the spec:

| RFC | What it covers |
|---|---|
| [SignalK/signalk-server#3407](https://github.com/SignalK/signalk-server/issues/3407): **Structured Resources** | The core contract, for any resource type: the template reference in `type`, the `templates` resource, schema rules, reserved names, property names, display hints and **views**, and the requirements on providers and clients. |
| [SignalK/signalk-server#3077](https://github.com/SignalK/signalk-server/issues/3077): **Waypoint profile** | What is specific to waypoints: built-in templates for existing `type` values, the symbol convention (`icon`, `icons`, `skIcon`), navigation, positioned fetch, GPX round trip, and compatibility with older clients. |

Section numbers below (§1.5 and so on) are the RFCs' own, so they can be looked
up there. The comments in Freeboard's code cite the same numbers.

Related packages:

| Package | Role |
|---|---|
| [`signalk-resource-template-manager`](https://github.com/joelkoz/signalk-resource-template-manager) | The reference **template provider**: a `templates` resource provider, plus a web app for authoring templates and their views. |
| [`signalk-template-views`](https://www.npmjs.com/package/signalk-template-views) ([repo](https://github.com/joelkoz/signalk-template-views)) | The reference **view renderer** (#3407 §1.7). Freeboard depends on it (`^0.2.0`). It ships language-neutral test cases. |
| [`signalk-activecaptain-structured`](https://github.com/joelkoz/signalk-activecaptain-structured) | The reference **structured data source**: ActiveCaptain points of interest as read-only structured waypoints, with `actcapt:*` templates and views. |

---

## 1. The core contract in brief (#3407)

### Scope and terms

- A **template** applies to exactly one resource type and describes that
  type's properties bag. The resource types in scope are:
  - `waypoints`, `routes` and `regions`, whose bag is `feature.properties`;
  - `notes`, whose bag is the root `properties`;
  - custom types, whose bag is `properties` by convention.

  `charts` (their `type` names a data format) and `logentries` are out of scope.
- A **structured resource** is one whose `type` names a template.
- A **profile** holds the per-type conventions on top of the core. Waypoints
  (#3077) is the only profile so far. Freeboard implements templates **for
  waypoints only**.

### The template reference: `type` (§1.3)

1. A resource is structured when its `type` **equals the `id`** of a template
   registered for its resource type. A client's built-in templates count as
   registered.
2. A `type` containing `:` is always a template reference. If no template
   matches, the template is **unknown**, and the resource is treated as an
   ordinary resource of its type.
3. A bare `type` (no `:`) is a template reference only if such a template is
   registered. Otherwise it keeps whatever meaning it has today.
4. Comparison is **exact and case-sensitive**. Never normalise `type`, for
   example by lowercasing it.

### The data: flat in the bag (§1.4, §1.6)

- Template fields are stored **flat** in the bag, beside any other keys.
- Numbers are stored in the **base unit** of the field's `x-sk-category`.
- **Root metadata stays at the root:** `name`, `description` and `type` are
  never template fields. A template provider warns if a schema declares them.
- **Reserved bag names** are never template fields: anything matching
  `^sk[A-Z]` (`skIcon`, `skType`, …), `readOnly`, and `coordinatesMeta` on
  routes. Clients strip reserved keys before applying a schema.
- **The bag stays open.** A schema describes only the fields it defines. It
  never closes the bag: a client treats `additionalProperties: false` as
  `true`. Keys a template doesn't declare are legitimate and must be
  preserved.

### The `templates` resource (§1.5)

- Templates are themselves resources of the custom type `templates`, served by
  any number of providers. The server merges their listings.
- A template's **key** is `<resourceType>:<id>`, and the key is split at its
  **first** colon:
  - `waypoints:marina` is the bare id `marina`;
  - `waypoints:custom:marina` is the id `custom:marina`.

  A listing can be filtered: `GET /signalk/v2/api/resources/templates?resourceType=waypoints`.
- **Id namespaces**, which follow the Symbols API:
  - a **bare id** is shared vocabulary, and a provider's template with the same
    key **overrides** a client's built-in;
  - `custom:<id>` is user-defined (made with a template manager);
  - `<plugin-id>:<id>` is plugin-private.

  Template ids and symbol ids are independent namespaces.
- **Members:**
  - `resourceType`, `id`, `name` and `schema` are **required**;
  - the optional members are `description`, `summary`, `includeDescription`,
    `views`, plus the profile's `icon` and `icons`;
  - clients ignore members they don't know.
- **`schema`** is a JSON Schema (2020-12) document per OGC API – Features
  Part 5. A v1 form supports `string` (including `enum`), `number` / `integer`
  and `boolean`, with `title`, `description`, `required`, `readOnly`,
  `minimum` / `maximum`, `pattern` and `format`. Nested objects and arrays are
  validated but not editable. A `readOnly: true` field is provider-managed.
- **`x-sk-category`** on a number field names a Signal K **Unit Preferences
  category** (`depth`, `speed`, …). The value is stored in that category's
  base unit and displayed in the user's preferred unit.
- **`includeDescription: true`** makes an editor offer the root `description`
  in the data-entry form. It never hides or removes an existing description.
- **`userCreatable: false`** is *proposed in a #3407 comment*, not yet in the
  issue body. It marks a template that only its provider creates resources
  for (for example, ActiveCaptain's), so a client leaves it out of its "new
  resource" template picker. Freeboard already honours it.

### Property names (§1.8)

A name a template declares must match `^[A-Za-z_][A-Za-z0-9_:-]*$`. That rules
out `.`, `|`, `@`, `,`, whitespace and braces, which views give meaning to.
Colons are ordinary characters (`seamark:harbour:category`, `ac:reviewScore`).
The rule applies only to declared names; the bag stays open.

### Display hints and views (§1.7)

- **`summary`** is an ordered list of field names for one-line display. It is
  the baseline, and the fallback for a summary view.
- **`views`** are Mustache templates that render a resource as Markdown:
  - `detail` replaces the client's field display;
  - `summary` is one line, for list rows and popups.
- The language is Mustache with no partials, no delimiter changes and no
  helpers. Formatting and comparison go in the **tag name**:
  - `{{depth}}`, `{{depth|ft}}`, `{{depth|value}}`, `{{depth|raw}}`;
  - `{{kind|eq:full}}`, and as a section `{{#kind|eq:full}}…{{/kind|eq:full}}`;
  - comma lists for "any of" in a section, like `{{#a,b}}`;
  - `@` members: `@name`, `@description`, `@position`, `@latitude`,
    `@longitude`, `@template`.
- Values are escaped for Markdown, and **the rendered output is untrusted**:
  the client sanitizes it.
- If a detail view **prints** `@description`, the client doesn't show the
  description again.
- When a view is absent, has an unsupported `format`, or fails to render, the
  client falls back to its own field display, or to the `summary` list.
- Views are display only, never an editing form.

**Do not reimplement these rules in Freeboard.** `signalk-template-views`
implements all of §1.7. Freeboard supplies only its own number, date-time and
position formatting. If the package's behaviour looks wrong, the fix belongs in
the package (and possibly the spec), not in a Freeboard workaround.

### What a client must do (§1.9)

- Fetch `/resources/templates` and merge the result with its built-ins. A
  published template overrides a built-in that has the same key.
- Strip reserved keys before validating against a template.
- Treat a resource whose template is **unknown** as an ordinary resource. An
  unknown template is never a reason to hide or drop a resource.
- **Preserve `type` and every bag member it doesn't understand when it edits a
  resource.** Never rewrite an unrecognised `type` to a default, and never
  rebuild the bag from only the fields it knows.
- Compare `type` exactly.
- Offer `description` only when `includeDescription` is `true`, and never drop
  an existing description.
- When rendering views, follow §1.7.
- Ignore unknown template members.

Querying on template fields server-side is **not** part of the contract
(§1.10). Clients fetch by position and filter on the client.

---

## 2. The waypoint profile in brief (#3077)

- **The bag is `feature.properties`.**
- **Built-in templates (§1.2).** The `type` values a client already writes
  become built-in templates with no fields, so existing waypoints need no
  migration. A waypoint with no `type`, or a `type` that no template matches,
  is a **plain waypoint**, exactly as before. Built-in ids are bare, so a
  provider's template can override them. Behaviour (for example, pseudo-AtoN
  styling) stays the client's business.
- **Symbols (§1.3).** This convention applies to every resource type drawn
  with a symbol.
  - A template's `icon` is the default symbol, as a Symbols API reference.
  - `icons` lists the allowed symbols:
    - absent means *free*: the full picker;
    - one entry means *fixed*: no picker;
    - several entries mean *constrained*.

    Entries are globs with `*` as the only wildcard. An entry with `:` matches
    the full `namespace:id`, and one without matches the id in any namespace.
    Listing a symbol is an explicit adoption.
  - A provider writes **`skIcon`** on every structured waypoint, so that
    template-unaware clients still draw the right symbol.
  - Search and filtering key on `type`, **never** on `skIcon`.
- **Navigation (§1.4).** "Go to" works on any waypoint. When the Course API
  copies a waypoint's `type` into `nextPoint.type`, it can carry a template id
  that the schema doesn't allow. That is tracked in
  [SignalK/signalk-server#3414](https://github.com/SignalK/signalk-server/issues/3414).
- **Positioned fetch (§1.5).** Large point-of-interest sources answer only
  positioned queries (`position` + `distance`, or `bbox`). A client **must**
  fetch waypoints by position to see them, with a minimum zoom to keep the
  on-screen set bounded.
- **GPX (§1.6).** The root `type` is written as
  `<extensions><signalk><template>`, and each template field as a flat child
  of `<extensions><signalk>`. Import reverses both. `feature.properties.type`
  is GPX's free-text `<type>`, unrelated to the root `type`.
- **Older clients (§1.7).** Older Freeboard releases rewrite an unrecognised
  waypoint `type` to `waypoint` on save. The fix (#1413) shipped first, on its
  own, ahead of any template support.

---

## 3. How Freeboard implements it

`T/` below means `src/app/modules/skresources/templates/`, and `W/` means
`src/app/modules/skresources/components/waypoints/`. The code headers in `T/`
are the next level of detail after this document.

### Template registry and resolution

- **`T/resource-templates.service.ts`, `ResourceTemplatesService`:**
  - `waypointTemplates` is a signal holding the built-ins merged with the
    provider templates.
  - `refresh()` fetches the template listing and the Unit Preferences
    categories (`baseUnits`) together, one request at a time.
    - A 404 resets to the built-ins only.
    - Any other error **keeps the last good set**.
  - Resolution: `waypointTemplate(type)`. Summaries: `waypointSummary()`.
  - Number and view formatters: `formatNumber` and `viewFormatters`.
- **`T/resource-templates.ts`** holds the pure functions:
  - `parseTemplateListing` drops entries that lack a required member, drops
    malformed optional members, and strips any `builtin` flag a provider sends.
  - `mergeTemplates` replaces a built-in when a provider template has the
    same id.
  - `findTemplate` is the §1.3 resolver. It is exact and case-sensitive, with
    one legacy exception: a mixed-case spelling of a built-in (`pseudoAtoN`)
    still resolves to the built-in. `undefined` means a plain waypoint.
  - `offeredTemplates` is the picker list. It leaves out `userCreatable:
    false` templates, except the one the waypoint already has.
- **Only the listing is fetched:**
  `GET /resources/templates?resourceType=waypoints`. Freeboard never fetches a
  single template by key.
- **The loader keeps `type` byte for byte** (`resources.service.ts`, tested by
  `resources-waypoint-type.spec.ts`). Legacy `feature.properties.skType` is
  moved into `type` on load.

### Built-in templates and overrides

- `BUILTIN_WAYPOINT_TEMPLATES` (in `T/resource-templates.ts`) defines one
  built-in per legacy type: `waypoint`, `pseudoaton`, `whale`, `pob`,
  `start-boat` and `start-pin`.
  - Each has an empty schema, `includeDescription: true` and `builtin: true`.
  - They mirror `WAYPOINT_CATEGORIES` in `src/app/modules/icons/app.icons.ts`.
- **Overrides:** `overridesBuiltin()` identifies a provider template with a
  built-in id. Every built-in may be overridden, `waypoint` included.
  - An override's `required` fields are **treated as optional**
    (`ignoredRequiredFields`, with one `console.warn`). Existing waypoints of
    that type were never made to fill them in, and none may become unsaveable.
  - Built-in behaviour (pseudo-AtoN styling, GPX `sym`) still applies to an
    overridden type.
- A built-in has no summary and no detail view. An override can have both.

### Display

- **`T/template-display.ts`:**
  - `formatTemplateNumber` routes the categories Freeboard has display presets
    for (speed, depth, distance, length, temperature, angle, …) through
    `app.formatValueForDisplay` (see `docs/signalk/unit-preferences.md`).
    Other categories show the base value with its base unit.
  - `viewUnit` resolves `{{x|<unit>}}`. Read the related entry in
    `DEV-LESSONS-LEARNED.md` first: the server can rename unit symbols.
  - `formatViewPosition` uses the user's position format.
  - `displayFields` is the fallback field grid.
  - `detailView` wraps the package's `renderView(…, 'detail')` and reports
    whether the view places the description.
  - `summaryText` reduces the package's `renderSummary` to one plain line.
- **Supporting files:** `T/template-units.ts` (base units and entry parsing)
  and `T/template-datetime.ts` (date-time display and input).
- **`W/waypoint-details.ts` / `.html`** (`<waypoint-details>`) is shared by
  the info panel (`W/waypoint-panel.ts`) and the read-only details dialog
  (`W/waypoint-info-dialog.ts`). It shows:
  - the description, unless the view prints it;
  - then the detail view, or the field grid;
  - then the source (`$source`).
- The popover summary (`map/popovers/resource-popover.component.ts`) and the
  list rows (`W/waypointlist.ts`, `summaryOf`) use `waypointSummary`, which
  renders as "Template name · summary".
- **Markdown** goes through `src/app/lib/markdown.ts` (remark + GFM) and
  `ngx-remark`. Angular's own sanitization of `[innerHTML]` and of
  `[href]` / `[src]` is what makes view output safe. **Never bypass it**
  (`bypassSecurityTrust*`) for view output. `W/waypoint-panel.spec.ts` checks
  this.

### Editing

- **`W/waypoint-dialog.ts`** is the waypoint edit dialog.
  - Its template picker replaces the old type picker.
  - An unresolved `type` opens as the plain `waypoint` template.
  - On save, `type` is rewritten **only** if it was empty or the user picked a
    different template.
  - `showDescription` is true when `includeDescription` is `true` or the
    waypoint already has a description. A hidden description is still saved
    unchanged.
- **`T/template-details.ts`, `TemplateDetails`** holds the schema-driven form
  state.
  - `apply(fields, bag)` writes only fields the user changed and never
    touches keys the form doesn't show. Clearing a shown field deletes its key.
  - `readOnly` fields are skipped.
  - The whole form is locked when the waypoint's `properties.readOnly` is set.
- **JSON Schema support** (`templateFields`):
  - types `string`, `number`, `integer` and `boolean`;
  - `enum` (a non-empty list of strings) becomes a choice;
  - keywords: `title`, `description`, `required`, `readOnly`, `minimum` /
    `maximum`, `maxLength`, `format: date-time` and `x-sk-category`.
  - Objects, arrays and type lists are not shown, and their values are kept.
- **Reserved names:** `isReservedName` (`^sk[A-Z]`, `readOnly`, and
  `coordinatesMeta` on routes).
- **GPX:** `src/app/modules/gpx/gpx-template-fields.ts` writes and reads
  `<signalk><template>` and the flat fields. `gpx-waypoint-filter.ts` filters
  the export list by template.

### Icons

- **Picker rules** (`T/resource-templates.ts`):
  - `iconMode` returns free, fixed or constrained;
  - `allowedIcons` and `iconGlobMatch` implement the §1.3 globs.
- **On save**, the dialog writes `skIcon` on **every** waypoint it saves, from
  the chosen icon or the template default.
- **Map drawing never reads the template.** It uses `waypointCategory(type)`
  and `skIcon`:
  - `app.icons.ts` (`waypointCategory`, `persistSkIcon`, `resolveSkIcon`);
  - `map/ol/lib/map-image-registry.service.ts` (`getWaypoint`);
  - `.../resources/layer-waypoints.component.ts`.

  So a template's `icon` and `icons` take effect through the `skIcon` the
  dialog writes, and a provider must write `skIcon` itself.

See also `docs/freeboard/freeboard-symbol-support.md`.

### Loading and visibility (ActiveCaptain scale)

Waypoint sources can hold tens of thousands of points that are only queryable
by position.

- **Area loading** (`src/app/modules/skresources/waypoint-area.ts`, and the
  WAYPOINTS section of `resources.service.ts`):
  - Each provider is probed with `limit=501`. A provider that returns more
    than `LARGE_PROVIDER_COUNT` (500), or refuses the probe, is loaded **by
    area** around the view, with the radius clamped to 10–100 km and behind a
    minimum zoom (`resources.waypoints.minZoom`, default 10). Smaller providers
    load in full.
  - Area loads add to the cache and never evict from it.
  - The active waypoint and waypoints linked to a route are always loaded and
    always shown (`alwaysLoadedWaypointIds`).
  - A per-provider override (`auto` / `full` / `area`) is in Settings.
- **Visibility** (`src/app/modules/skresources/waypoint-display.ts`, plus
  `mergeWaypoints` in `resources.service.ts`):
  - **The default baseline is `all`.** Hiding classes of waypoints is done
    with **filters**, not hide lists.
  - Explicit shows by id persist in `selections.waypoints`. Show rules persist
    as rules in `selections.waypointDisplay`, never expanded into ids.
  - **Hides are deliberately session-only.** A saved hide would make a
    waypoint vanish with no visible reason.
  - The Waypoints list's filter (name, template, field conditions, distance)
    also filters the map.

### Plotter Extensions API surface

- **Showing and hiding by rule:** `resources.show` / `resources.hide` with
  `match` / `all` / `exclusive`. `match` and `exclusive` are supported for
  waypoints only (`plotterext/resource-display-methods.ts`).
- **Filtering:** `resourceFilters` conditions use paths on the waypoint object,
  for example `type` or `feature.properties.<field>`
  (`plotterext/filter-condition.ts`). The list's own filter appears under the
  source `freeboard:list`.
- The specs are in `docs/api/plotter-extensions-api.md` ("Selecting by
  property") and `docs/freeboard/freeboard-plotter-ext-support.md`.

### Not implemented yet

- Templates for **notes, routes and regions**. The core contract covers them,
  but Freeboard reads only `waypoints` templates.
- The plain "GPX waypoint" built-in and the note-to-structured-waypoint
  migration helper. Both are open questions in #3077.
- Server-side filtering on template fields (a separate proposal).

---

## 4. Invariants: don't break these

1. **Never normalise or default `type`.** Keep it byte for byte on load, and on
   save unless the user picked a template. The `pseudoAtoN` read is the only
   exception, and it never rewrites the stored value.
2. **Never drop bag keys.** Write only the fields the user changed, and keep
   undeclared keys, reserved keys and nested values.
3. **An unknown template is a plain waypoint.** It is never hidden, never
   dropped and never an error.
4. **All view rendering goes through `signalk-template-views`.** Freeboard
   supplies only formatters.
5. **Never bypass Angular's sanitizer** for view output or `{{{…}}}` values.
6. **Numbers are stored in the category's base unit** and displayed through
   `formatValueForDisplay`. Never store a display-unit value.
7. **A failed template refresh keeps the last good set.** Waypoints must not
   lose their template because one fetch failed.
8. **Search, filters and the GPX template filter key on `type`,** never on
   `skIcon`.
9. **An override of a built-in can never make an existing waypoint
   unsaveable.** Its `required` fields are ignored.
10. **Fetch waypoints by position for large providers.** A full-store read
    returns nothing from position-only sources.

## 5. Testing

- **Unit specs:**
  - in `T/`: `resource-templates`, `resource-templates.service`,
    `template-display`, `template-details`, `template-units`,
    `template-datetime`, `waypoint-search`, `waypoint-search.service`;
  - in `W/`: `waypoint-dialog`, `waypoint-panel`, `waypoint-info-dialog`,
    `waypointlist`, `waypoint-search-dialog`;
  - in `src/app/modules/skresources/`: `resources-waypoint-type`,
    `resources-waypoint-display`, `resources-waypoint-area`,
    `waypoint-display`, `waypoint-area`;
  - elsewhere: `resource-popover.summary`, `app.icons`,
    `map-image-registry.service`, the three `gpx-template-*` /
    `gpx-waypoint-filter` specs, and the `plotterext` resource-display and
    resource-filter specs.
- **Fixtures are inline** in the specs, using ids like `custom:marina`. The
  repo has no template fixture directory.
- **End to end:** run a Signal K server with
  `signalk-resource-template-manager` (to author templates and views) and
  `signalk-activecaptain-structured` (real read-only structured data at scale),
  and test against both. To test area loading without a real source, a small
  plugin that registers a `waypoints` provider answering only positioned
  queries is enough.
- **Views:** test behaviour that is Freeboard's (formatters, placement,
  fallback, sanitization). The package's own test cases cover the §1.7 rules.

## Keeping this document current

- When an RFC changes, update sections 1–2 to match, and keep the RFC
  authoritative.
- When code moves, update section 3.
- When a new invariant is learned the hard way, add it to section 4.
- Once the contract lands as a server document, replace the issue links with
  links to it.
