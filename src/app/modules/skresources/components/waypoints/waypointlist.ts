import {
  Component,
  ChangeDetectionStrategy,
  signal,
  effect,
  output,
  inject,
  input,
  DestroyRef,
  computed,
  untracked
} from '@angular/core';
import { CommonModule } from '@angular/common';

import { MatTooltipModule } from '@angular/material/tooltip';
import { MatIconModule } from '@angular/material/icon';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatButtonModule } from '@angular/material/button';
import { FormsModule } from '@angular/forms';
import { MatInputModule } from '@angular/material/input';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatDialog } from '@angular/material/dialog';
import { MatChipsModule } from '@angular/material/chips';
import { MatSelectModule } from '@angular/material/select';

import { AppFacade } from 'src/app/app.facade';
import { Position } from 'src/app/types';
import { FBWaypoints, FBWaypoint, FBResourceSelect } from 'src/app/types';
import { SKResourceService } from '../../resources.service';
import { ResourceListBase } from '../resource-list-baseclass';
import { SKResourceGroupService } from '../groups/groups.service';
import { SingleSelectListDialog } from 'src/app/lib/components';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AppIconDef,
  getResourceIcon,
  symbolRegistryRevision
} from 'src/app/modules/icons';
import { SKWaypoint } from '../../resource-classes';
import { ResourceTemplatesService } from '../../templates/resource-templates.service';
import { summaryLine } from '../../templates/template-display';
import { templateFields } from '../../templates/resource-templates';
import { fieldUnit } from '../../templates/template-units';
import {
  criterionLabel,
  distanceLabel,
  matchesSearch
} from '../../templates/waypoint-search';
import { SKStreamFacade } from 'src/app/modules/skstream/skstream.facade';
import { WaypointSearchService } from '../../templates/waypoint-search.service';
import {
  WaypointSearchDialog,
  WaypointSearchDialogData,
  WaypointSearchDialogResult
} from './waypoint-search-dialog';
import { DisplayBaseline, showModeOf } from '../../waypoint-display';

/** How often a distance search is checked again as the boat moves. */
const DISTANCE_RECHECK_MS = 10_000;

@Component({
  selector: 'waypoint-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './waypointlist.html',
  styleUrls: ['../resourcelist.css'],
  styles: [
    `
      /* Rows are a fixed height for the virtual scroller, so the summary
         line takes its room from the padding above the name. */
      mat-card-content.with-summary {
        padding-top: 2px;
      }

      /* The icon sits in the column of the action row's first icon:
         actions are inset 8px + 6px inside a 36px button, the name row
         16px + 5px. The summary moves with it to stay under the name. */
      .wpt-icon {
        vertical-align: middle;
        width: 24px;
        height: 24px;
        margin-left: -7px;
      }

      .search-chips {
        flex: 0 0 auto;
        padding: 2px 4px;
        background: var(--mat-app-background-color);
        border-bottom: silver 1px outset;
      }

      .show-row {
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 0 8px 4px 8px;
        min-height: 36px;
      }

      .show-mode {
        width: 130px;
        font-size: 12px;
      }
      .show-mode ::ng-deep .mat-mdc-text-field-wrapper {
        padding-top: 0;
        padding-bottom: 0;
      }
      .show-mode ::ng-deep .mat-mdc-form-field-infix {
        min-height: 30px;
        padding-top: 6px;
        padding-bottom: 4px;
      }
      .show-mode ::ng-deep .mat-mdc-select-value {
        font-size: 12px;
      }

      .show-row button {
        min-width: 0;
        padding: 0 4px;
        font-size: 12px;
        white-space: nowrap;
      }

      .wpt-summary {
        font-size: 9pt;
        line-height: 14px;
        padding-left: 17px;
        opacity: 0.8;
        text-overflow: ellipsis;
        overflow: hidden;
        white-space: nowrap;
      }
    `
  ],
  imports: [
    CommonModule,
    MatTooltipModule,
    MatIconModule,
    MatCardModule,
    MatCheckboxModule,
    MatButtonModule,
    FormsModule,
    MatInputModule,
    ScrollingModule,
    MatProgressBarModule,
    MatChipsModule,
    MatSelectModule
  ]
})
export class WaypointListComponent extends ResourceListBase {
  activeWaypoint = input<string | null>(null);
  editingWaypointId = input<string | null>(null);
  select = output<FBResourceSelect>();
  goto = output<FBResourceSelect>();
  deactivate = output<{ id: null }>();
  closed = output<void>();
  center = output<Position>();
  notes = output<{ id: string; readOnly: boolean }>();

  protected override fullList: FBWaypoints = [];
  protected override filteredList = signal<FBWaypoints>([]);
  protected disableRefresh = false;

  protected app = inject(AppFacade);
  private dialog = inject(MatDialog);
  private skgroups = inject(SKResourceGroupService);
  private destroyRef = inject(DestroyRef);
  private templates = inject(ResourceTemplatesService);
  protected searchSvc = inject(WaypointSearchService);
  private skstream = inject(SKStreamFacade);
  /** Where the vessel was when the list was last filtered by distance. */
  private vesselAt: Position | null = null;
  /** Bumped by each distance re-check, so the chips re-read the position
   *  fix, which is not a signal. */
  private readonly recheck = signal(0);

  /** The search's chips: the template, then one per field condition. */
  protected readonly searchChips = computed(() => {
    const search = this.searchSvc.active();
    if (!search) {
      return null;
    }
    this.recheck();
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
            noFix: !this.vesselPosition()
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

  constructor(protected override skres: SKResourceService) {
    super('waypoints', skres);
    // The list is the cache: follow its loads, deltas and display choices.
    effect(() => {
      const cache = this.skres.waypoints();
      untracked(() => this.listCache(cache));
    });
    // A search change re-filters, and so does a template change (a new
    // template can change which template a loaded waypoint has) and the
    // vessel's position fix coming or going.
    effect(() => {
      this.searchSvc.active();
      this.templates.waypointTemplates();
      this.skstream.selfPositionStale();
      untracked(() => this.doFilter());
    });
    // A distance search follows the boat, re-checked now and then rather
    // than on every position update, so rows don't flicker at the limit.
    const timer = setInterval(() => {
      if (this.searchSvc.active()?.withinMetres !== undefined) {
        this.doFilter();
        this.recheck.update((n) => n + 1);
      }
    }, DISTANCE_RECHECK_MS);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }

  protected override doFilter() {
    this.vesselAt =
      this.searchSvc.active()?.withinMetres !== undefined
        ? this.vesselPosition()
        : null;
    super.doFilter();
  }

  /** The vessel's position, or null without a current fix. */
  private vesselPosition(): Position | null {
    const self = this.app.data.vessels.self;
    return self.positionReceived &&
      self.position &&
      !this.skstream.selfPositionStale()
      ? self.position
      : null;
  }

  ngOnInit() {
    this.initItems();
    if (this.skres.waypointsComplete()) {
      this.cleanShows();
    }
  }

  ngOnChanges() {
    this.initItems();
    const editingId = this.editingWaypointId();
    if (editingId && editingId.indexOf('waypoint') !== -1) {
      this.disableRefresh = true;
    } else {
      this.disableRefresh = false;
    }
  }

  /**
   * The template name and summary fields of a templated waypoint, e.g.
   * `Marina · Diesel · 2.1m`. Empty for a plain waypoint or a built-in
   * template, whose rows are unchanged.
   */
  protected summaryOf(w: SKWaypoint): string {
    const t = this.templates.waypointTemplate(w.type);
    if (!t || t.builtin) {
      return '';
    }
    const summary = summaryLine(
      t,
      w.feature.properties ?? undefined,
      this.templates.formatNumber
    );
    return summary ? `${t.name} · ${summary}` : t.name;
  }

  /**
   * The waypoint's own icon, as the map draws it. Reads the symbol
   * registry's revision so rows redraw once provider symbols load.
   */
  protected iconOf(w: SKWaypoint): AppIconDef {
    symbolRegistryRevision();
    return getResourceIcon('waypoints', w);
  }

  protected override includeItem(item: FBWaypoint): boolean {
    const search = this.searchSvc.active();
    return (
      !search ||
      matchesSearch(
        search,
        this.templates.waypointTemplates(),
        item[1],
        this.vesselAt
      )
    );
  }

  /** Whether the list shows only some of the loaded waypoints. */
  protected isNarrowed(): boolean {
    return this.filterText.length > 0 || !!this.searchSvc.active();
  }

  /** Open the search form; a chip opens it too, to change the search. */
  protected openSearch() {
    this.templates.refresh();
    const data: WaypointSearchDialogData = {
      waypoints: this.fullList.map((w) => w[1]),
      loadedByArea: this.skres.waypointsLoadedByArea(),
      total: this.fullList.length,
      hasFix: !!this.vesselPosition()
    };
    this.dialog
      .open(WaypointSearchDialog, { data })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((r?: WaypointSearchDialogResult) => {
        if (r) {
          this.searchSvc.set(r.search);
        }
      });
  }

  protected removeTemplate() {
    this.searchSvc.removeTemplate();
  }

  protected removeDistance() {
    this.searchSvc.removeDistance();
  }

  protected removeCriterion(key: string) {
    this.searchSvc.removeCriterion(key);
  }

  /**
   * @description Close waypoint list
   */
  protected close() {
    this.closed.emit();
  }

  /**
   * @description Initialise the waypoint list from the waypoint cache.
   */
  protected initItems() {
    this.templates.refresh();
    this.listCache(this.skres.waypoints());
  }

  /**
   * Load the waypoints again from the server: the Reload button.
   */
  protected async reload() {
    if (this.app.sIsFetching()) {
      return;
    }
    this.app.sIsFetching.set(true);
    this.templates.refresh();
    try {
      const { ok, complete } = await this.skres.refreshWaypoints();
      if (!ok) {
        this.app.showAlert(
          'Waypoints',
          'Some waypoints could not be loaded from the server.'
        );
      } else if (complete) {
        this.cleanShows();
      }
    } finally {
      this.app.sIsFetching.set(false);
    }
  }

  /**
   * Drop the explicit shows of waypoints that no longer exist. Only once the
   * cache holds every stored waypoint: a waypoint not loaded is not gone.
   */
  private cleanShows() {
    this.skres.selectionClean(
      'waypoints',
      this.skres.waypoints().map((w) => w[0])
    );
  }

  /**
   * List the cached waypoints, each checked when it is shown. The entries are
   * copies: a checkbox is marked on the list's own entry before the cache's
   * flag changes.
   */
  private listCache(cache: FBWaypoints) {
    this.fullList = cache.map((w): FBWaypoint => [w[0], w[1], w[2]]);
    this.doFilter();
  }

  /** The Include dropdown's value: the saved baseline. */
  protected showMode(): DisplayBaseline {
    return showModeOf(this.app.config.selections.waypointDisplay.baseline);
  }

  /**
   * Pick an Include option: a reset, which also clears the show rules and the
   * checked waypoints.
   */
  protected setShowMode(mode: DisplayBaseline) {
    this.skres.resetWaypointDisplay(mode);
  }

  /**
   * Check all / Clear all: only the listed rows, as ticking each one would.
   * The destination stays shown, as its own row's checkbox does.
   * @param checked Check the rows when true, clear them when false
   */
  protected checkListed(checked: boolean) {
    const active = this.activeWaypoint();
    const ids = this.filteredList()
      .map((w) => w[0])
      .filter((id) => checked || id !== active);
    const listed = new Set(ids);
    this.filteredList.update((fl) => {
      fl.forEach((w) => {
        if (listed.has(w[0])) {
          w[2] = checked;
        }
      });
      return fl;
    });
    this.alignSelections();
    this.skres.setWaypointsShown(ids, checked);
  }

  /**
   * @description Handle waypoint entry check / uncheck
   * @param checked Value indicating entry is checked / unchecked
   * @param id Waypoint identifier
   */
  protected itemSelect(checked: boolean, id: string) {
    this.markItem(checked, id);
    this.skres.setWaypointsShown([id], checked);
  }

  /**
   * @description Show waypoint properties
   * @param id waypoint identifier
   */
  protected itemProperties(id: string) {
    this.select.emit({ id: id });
  }

  /**
   * @description Center the map at the supplied position
   * @param position Position at which to center the map
   */
  protected emitCenter(position: Position) {
    this.center.emit(position);
  }

  /**
   * @description Show delete waypoint dialog
   * @param id waypoint identifier
   */
  protected itemDelete(id: string) {
    this.skres.deleteWaypoint(id);
  }

  /**
   * @description Navigate to waypoint
   * @param id waypoint identifier
   */
  protected itemGoTo(id: string) {
    this.itemSelect(true, id); // ensure active resource is selected
    this.goto.emit({ id: id });
  }

  /**
   * @description Clear waypoint as destination
   */
  protected itemClearActive() {
    this.deactivate.emit({ id: null });
  }

  /**
   * @description Show related Notes dialog
   * @param wpt waypoint object
   */
  protected itemViewNotes(wpt: FBWaypoint) {
    this.notes.emit({
      id: wpt[0],
      readOnly: wpt[1].feature?.properties?.readOnly ?? false
    });
  }

  /**
   * @description Show select Group dialog
   * @param id waypoint identifier
   */
  protected async itemAddToGroup(id: string) {
    try {
      const groups = await this.skgroups.listFromServer();
      const glist = groups.map((g) => {
        return { id: g[0], name: g[1].name };
      });
      this.dialog
        .open(SingleSelectListDialog, {
          data: {
            title: 'Select Group',
            icon: { name: 'category' },
            items: glist
          }
        })
        .afterClosed()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(async (selGrp) => {
          if (selGrp) {
            try {
              await this.skgroups.addToGroup(selGrp.id, 'waypoint', id);
              this.app.showMessage(`Waypoint added to group.`);
            } catch (err) {
              this.app.parseHttpErrorResponse(err);
            }
          }
        });
    } catch (err) {
      this.app.parseHttpErrorResponse(err);
    }
  }
}
