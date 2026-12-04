import {
  computed,
  effect,
  inject,
  Injectable,
  Injector,
  signal,
  untracked
} from '@angular/core';
import { AppFacade } from 'src/app/app.facade';
import { Position } from 'src/app/types';
import { SKStreamFacade } from 'src/app/modules/skstream/skstream.facade';
import { PlotterExtensionService } from 'src/app/modules/plotterext/plotterext.service';
import { ResourceTemplatesService } from './resource-templates.service';
import { templateFields } from './resource-templates';
import { fieldUnit } from './template-units';
import {
  SearchableWaypoint,
  WaypointSearch,
  criterionLabel,
  distanceLabel,
  liveSearch,
  matchesSearch
} from './waypoint-search';

/** How often a distance search is checked again as the boat moves. */
export const DISTANCE_RECHECK_MS = 10_000;

/**
 * How long the map waits after the name filter last changed before it
 * follows. Each change redraws the whole waypoint layer, so typing a name
 * redraws it once, not once per key. The list follows at once.
 */
export const MAP_NAME_DELAY_MS = 300;

const samePosition = (a: Position | null, b: Position | null) =>
  a === b || (!!a && !!b && a[0] === b[0] && a[1] === b[1]);

type NamedWaypoint = SearchableWaypoint & { name?: string | null };

/** The search's chips: the template, the distance, one per field condition. */
export interface WaypointSearchChips {
  template: string | null;
  distance: { label: string; noFix: boolean } | null;
  criteria: Array<{ key: string; label: string }>;
}

/**
 * The Waypoints list's filter: its name filter and its search. Held here
 * rather than in the list so it lasts the session: closing the list to look
 * at the chart and opening it again keeps it. It is never saved, so a reload
 * starts with the full list.
 *
 * The map shows the same waypoints as the list: while the filter is active,
 * it is Freeboard's own entry in the map's display filters, with a chip whose
 * ✕ clears it.
 */
@Injectable({ providedIn: 'root' })
export class WaypointSearchService {
  private templates = inject(ResourceTemplatesService);
  private injector = inject(Injector);
  private readonly current = signal<WaypointSearch | null>(null);
  private readonly nameText = signal('');
  /** The name filter as the map applies it: nameText, debounced. */
  private readonly mapNameText = signal('');
  private nameTimer?: ReturnType<typeof setTimeout>;
  /** Bumped every DISTANCE_RECHECK_MS while a distance search is active. */
  private readonly recheck = signal(0);
  private onMap = false;
  /**
   * Bumped when the map chip's ✕ removes the entry, so the map effect runs
   * again even if the filter is active once more before it does: from its
   * point of view the filter never stopped.
   */
  private readonly removedFromMap = signal(0);

  /** The search as it applies to the templates there are now. */
  readonly active = computed(() =>
    liveSearch(this.current(), this.templates.waypointTemplates())
  );

  /** The name filter: waypoints whose name contains it, any case. */
  readonly name = this.nameText.asReadonly();

  /** Whether the list shows only some waypoints. */
  readonly filtering = computed(() => !!this.nameText() || !!this.active());

  /** Whether the map does: the list's filter, with the name debounced. */
  private readonly mapFiltering = computed(
    () => !!this.mapNameText() || !!this.active()
  );

  private readonly hasDistance = computed(
    () => this.active()?.withinMetres !== undefined
  );

  /**
   * Where the vessel was when a distance search was last checked: null
   * without a distance search or without a current fix. Re-read every
   * DISTANCE_RECHECK_MS rather than on every position update, so rows and
   * markers don't flicker at the limit. Unchanged while the boat is still,
   * so a re-check at anchor redraws nothing.
   */
  readonly vesselAt = computed<Position | null>(
    () => {
      if (!this.hasDistance()) {
        return null;
      }
      this.recheck();
      const self = this.app.data.vessels.self;
      return self.positionReceived &&
        self.position &&
        !this.stream.selfPositionStale()
        ? [self.position[0], self.position[1]]
        : null;
    },
    { equal: samePosition }
  );

  /** The search's chips, or null without a search. */
  readonly chips = computed<WaypointSearchChips | null>(() => {
    const search = this.active();
    if (!search) {
      return null;
    }
    const template = this.templates
      .waypointTemplates()
      .find((t) => t.id === search.templateId);
    const fields = new Map(templateFields(template).map((f) => [f.key, f]));
    const baseUnits = this.templates.baseUnits();
    const distance =
      search.withinMetres === undefined
        ? null
        : {
            label: distanceLabel(
              search.withinMetres,
              fieldUnit(
                { kind: 'number', category: 'distance' },
                baseUnits,
                this.app.config.units
              )
            ),
            noFix: !this.vesselAt()
          };
    return {
      template:
        search.templateId === null
          ? null
          : (template?.name ?? search.templateId),
      distance,
      criteria: search.criteria.flatMap((c) => {
        const f = fields.get(c.key);
        return f
          ? [
              {
                key: c.key,
                label: criterionLabel(
                  c,
                  f,
                  fieldUnit(f, baseUnits, this.app.config.units)
                )
              }
            ]
          : [];
      })
    };
  });

  /** The map chip's label, e.g. `Waypoints: Marina, Diesel: yes`. */
  readonly mapLabel = computed(() => {
    const chips = this.chips();
    const name = this.mapNameText();
    const parts = [
      ...(chips?.template ? [chips.template] : []),
      ...(chips?.criteria.map((c) => c.label) ?? []),
      ...(chips?.distance
        ? [
            chips.distance.label +
              (chips.distance.noFix ? ' (no position)' : '')
          ]
        : []),
      ...(name ? [`"${name}"`] : [])
    ];
    return `Waypoints: ${parts.join(', ')}`;
  });

  constructor() {
    effect((onCleanup) => {
      if (!this.hasDistance()) {
        return;
      }
      const timer = setInterval(
        () => this.recheck.update((n) => n + 1),
        DISTANCE_RECHECK_MS
      );
      onCleanup(() => clearInterval(timer));
    });
    effect(() => {
      const filtering = this.mapFiltering();
      this.removedFromMap();
      untracked(() => this.showOnMap(filtering));
    });
  }

  /**
   * Whether a waypoint passes the list's filter. The map applies the same
   * test with the debounced name. Reads the filter's signals, so a computed
   * that calls it follows them.
   */
  matches(waypoint: NamedWaypoint, name = this.nameText()): boolean {
    const text = name.toLowerCase();
    if (text && !waypoint.name?.toLowerCase().includes(text)) {
      return false;
    }
    const search = this.active();
    return (
      !search ||
      matchesSearch(
        search,
        this.templates.waypointTemplates(),
        waypoint,
        this.vesselAt()
      )
    );
  }

  set(search: WaypointSearch | null) {
    this.current.set(search);
  }

  setName(text: string) {
    const name = text ?? '';
    this.nameText.set(name);
    clearTimeout(this.nameTimer);
    // Clearing reaches the map at once; a name it waits for.
    if (!name) {
      this.mapNameText.set('');
    } else {
      this.nameTimer = setTimeout(
        () => this.mapNameText.set(name),
        MAP_NAME_DELAY_MS
      );
    }
  }

  /** Clear the whole filter: the name and the search. */
  clear() {
    this.current.set(null);
    this.setName('');
  }

  /** Drop the template and its field conditions, keeping the distance. */
  removeTemplate() {
    this.current.update((s) =>
      s ? { ...s, templateId: null, criteria: [] } : s
    );
  }

  /** Drop the distance limit, keeping the rest of the search. */
  removeDistance() {
    this.current.update((s) => {
      if (!s) {
        return s;
      }
      const rest = { ...s };
      delete rest.withinMetres;
      return rest;
    });
  }

  /** Drop the condition on one field, keeping the rest of the search. */
  removeCriterion(key: string) {
    this.current.update((s) =>
      s ? { ...s, criteria: s.criteria.filter((c) => c.key !== key) } : s
    );
  }

  /**
   * Add or remove the map's entry. Its test and label read this service's
   * signals, so the map follows the filter without the entry being replaced.
   */
  private showOnMap(filtering: boolean) {
    if (filtering === this.onMap) {
      return;
    }
    this.onMap = filtering;
    this.plotter.setHostResourceFilter(
      'waypoints',
      filtering
        ? {
            label: () => this.mapLabel(),
            test: (_id, resource) =>
              this.matches(resource as NamedWaypoint, this.mapNameText()),
            // The ✕ has removed the entry already.
            onClear: () => {
              this.onMap = false;
              this.removedFromMap.update((n) => n + 1);
              this.clear();
            }
          }
        : null
    );
  }

  // The collaborators below are looked up on first use rather than injected:
  // the specs that build this service (and the dialog and list that use it)
  // stub only what they reach, and these are reached only once a filter is
  // active (see DEV-LESSONS-LEARNED, "Giving PlotterExtensionService a new
  // dependency").
  private get plotter(): PlotterExtensionService {
    return this.injector.get(PlotterExtensionService);
  }
  private get app(): AppFacade {
    return this.injector.get(AppFacade);
  }
  private get stream(): SKStreamFacade {
    return this.injector.get(SKStreamFacade);
  }
}
