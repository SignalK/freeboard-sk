import {
  Component,
  ChangeDetectionStrategy,
  signal,
  effect,
  output,
  inject,
  input,
  DestroyRef,
  untracked,
  viewChild,
  AfterViewInit
} from '@angular/core';
import { CommonModule } from '@angular/common';

import { MatTooltipModule } from '@angular/material/tooltip';
import { MatIconModule } from '@angular/material/icon';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatBadgeModule } from '@angular/material/badge';
import { MatButtonModule } from '@angular/material/button';
import { FormsModule } from '@angular/forms';
import { MatInputModule } from '@angular/material/input';
import {
  CdkVirtualScrollViewport,
  ScrollingModule
} from '@angular/cdk/scrolling';
import { ListRange } from '@angular/cdk/collections';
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
import { SKStreamFacade } from 'src/app/modules/skstream/skstream.facade';
import { WaypointSearchService } from '../../templates/waypoint-search.service';
import {
  WaypointSearchDialog,
  WaypointSearchDialogData,
  WaypointSearchDialogResult
} from './waypoint-search-dialog';
import { DisplayBaseline, showModeOf } from '../../waypoint-display';
import { LazyNoteCounts, noteCountLabel } from '../../lazy-note-counts';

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

      /* Everything that narrows the list, in one captioned box. The grey
         reads on both the light and the dark theme. */
      .filter-box {
        margin: 0 8px 6px 8px;
        padding: 2px 8px 6px 8px;
        min-width: 0;
        border: 1px solid rgba(128, 128, 128, 0.55);
        border-radius: 6px;
      }
      .filter-box legend {
        padding: 0 4px;
        font-size: 12px;
        font-weight: 500;
      }

      .filter-name {
        width: 100%;
        font-size: 13px;
      }
      .filter-name ::ng-deep .mat-mdc-text-field-wrapper {
        padding-right: 0;
      }
      .filter-name ::ng-deep .mat-mdc-form-field-infix {
        min-height: 34px;
        padding-top: 7px;
        padding-bottom: 5px;
      }
      .filter-name ::ng-deep .mat-mdc-form-field-icon-suffix {
        align-self: center;
      }

      /* The chips wrap; past three rows they scroll, so a long search
         never pushes the list off a short screen. */
      .search-chips {
        display: block;
        max-height: 116px;
        overflow-x: hidden;
        overflow-y: auto;
      }
      /* A phone held sideways: one row, or the list gets no room at all. */
      @media (max-height: 500px) {
        .search-chips {
          max-height: 40px;
        }
      }

      /* Looks like the chips it adds to, dashed to read as an action. */
      .add-condition {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        height: 32px;
        margin: 4px 0 0 8px;
        padding: 0 12px 0 6px;
        border: 1px dashed rgba(128, 128, 128, 0.8);
        border-radius: 8px;
        background: transparent;
        color: inherit;
        font: inherit;
        font-size: 14px;
        cursor: pointer;
      }
      .add-condition:hover {
        background: rgba(128, 128, 128, 0.12);
      }
      .add-condition:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 1px;
      }
      .add-condition mat-icon {
        width: 18px;
        height: 18px;
        font-size: 18px;
      }

      .filter-status {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        column-gap: 4px;
        margin-top: 4px;
        min-height: 32px;
      }
      .filter-hint {
        display: flex;
        align-items: center;
        gap: 4px;
        flex: 1 1 auto;
        font-size: 12px;
        font-weight: 500;
      }
      .filter-hint mat-icon {
        width: 18px;
        height: 18px;
        font-size: 18px;
      }
      .filter-actions {
        display: flex;
        margin-left: auto;
      }
      .filter-actions button {
        min-width: 0;
        padding: 0 6px;
        font-size: 12px;
        white-space: nowrap;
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
    MatBadgeModule,
    MatButtonModule,
    FormsModule,
    MatInputModule,
    ScrollingModule,
    MatProgressBarModule,
    MatChipsModule,
    MatSelectModule
  ]
})
export class WaypointListComponent
  extends ResourceListBase
  implements AfterViewInit
{
  activeWaypoint = input<string | null>(null);
  editingWaypointId = input<string | null>(null);
  select = output<FBResourceSelect>();
  goto = output<FBResourceSelect>();
  deactivate = output<{ id: null }>();
  closed = output<void>();
  center = output<Position>();
  notes = output<{ id: string }>();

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

  /** The search's chips: the template, then one per field condition. */
  protected readonly searchChips = this.searchSvc.chips;
  private readonly scroller = viewChild(CdkVirtualScrollViewport);
  /** The rows the scroller has drawn: those on screen and a few beside. */
  private readonly renderedRange = signal<ListRange>({ start: 0, end: 0 });
  /** The note counts on the rows' Notes buttons, fetched only for the rows
   * drawn, once they have stayed put for 2 s. */
  private readonly noteCounts = new LazyNoteCounts((id) =>
    this.skres.countRelatedNotes('waypoints', id)
  );
  protected readonly noteCountLabel = noteCountLabel;
  /** Track rows by waypoint id. Each check rebuilds every entry, and tracking
   * by entry would recycle a row's view, checkbox and all, onto another
   * waypoint (#1575). */
  protected readonly trackById = (_: number, w: FBWaypoint) => w[0];

  constructor(protected override skres: SKResourceService) {
    super('waypoints', skres);
    // The list is the cache: follow its loads, deltas and display choices.
    effect(() => {
      const cache = this.skres.waypoints();
      untracked(() => this.listCache(cache));
    });
    // The filter lives in the search service, so it outlives the list and
    // the map's filter chip can clear it. A change to it re-filters, and so
    // does a template change (a new template can change which template a
    // loaded waypoint has) and each distance re-check.
    this.filterText = this.searchSvc.name();
    effect(() => {
      const name = this.searchSvc.name();
      // Typing has filtered already; this catches a change made elsewhere,
      // the map chip's ✕.
      untracked(() => {
        if (name !== this.filterText) {
          this.filterText = name;
          this.doFilter();
        }
      });
    });
    effect(() => {
      this.searchSvc.active();
      this.searchSvc.vesselAt();
      this.templates.waypointTemplates();
      untracked(() => this.doFilter());
    });
    effect(() => {
      const { start, end } = this.renderedRange();
      const ids = this.filteredList()
        .slice(start, end)
        .map((w) => w[0]);
      untracked(() => this.noteCounts.show(ids));
    });
    effect(() => {
      this.skres.notesChanged();
      untracked(() => this.noteCounts.invalidate());
    });
    this.destroyRef.onDestroy(() => this.noteCounts.destroy());
  }

  /**
   * The virtual scroller measures its height only on start and on a window
   * resize, but the Filter box above it grows and shrinks as conditions come
   * and go. Without a re-measure, rows past the old height stay unrendered.
   */
  ngAfterViewInit() {
    const scroller = this.scroller();
    scroller?.renderedRangeStream
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((r) => this.renderedRange.set(r));
    if (!scroller || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(() => scroller.checkViewportSize());
    observer.observe(scroller.elementRef.nativeElement);
    this.destroyRef.onDestroy(() => observer.disconnect());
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

  /** How many notes link to the waypoint, once counted; 0 until then. */
  protected noteCount(id: string): number {
    return this.noteCounts.counts().get(id) ?? 0;
  }

  /** The row's summary line: see ResourceTemplatesService.waypointSummary. */
  protected summaryOf(w: SKWaypoint): string {
    return this.templates.waypointSummary(w);
  }

  /**
   * The waypoint's own icon, as the map draws it. Reads the symbol
   * registry's revision so rows redraw once provider symbols load.
   */
  protected iconOf(w: SKWaypoint): AppIconDef {
    symbolRegistryRevision();
    return getResourceIcon('waypoints', w);
  }

  /** The list's test is the map's: the search service's. */
  protected override includeItem(item: FBWaypoint): boolean {
    return this.searchSvc.matches(item[1]);
  }

  protected override filterKeyUp(value: string) {
    if ((value ?? '') === this.searchSvc.name()) {
      return;
    }
    this.searchSvc.setName(value);
    super.filterKeyUp(value);
  }

  /** Whether the list shows only some of the loaded waypoints. */
  protected isNarrowed(): boolean {
    return this.searchSvc.filtering();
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
    this.notes.emit({ id: wpt[0] });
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
