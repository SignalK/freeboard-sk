import {
  Component,
  ChangeDetectionStrategy,
  signal,
  effect,
  output,
  inject,
  input,
  DestroyRef,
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

import { AppFacade } from 'src/app/app.facade';
import { Position } from 'src/app/types';
import { FBWaypoints, FBWaypoint, FBResourceSelect } from 'src/app/types';
import { SKResourceService } from '../../resources.service';
import { ResourceListBase } from '../resource-list-baseclass';
import { SKResourceGroupService } from '../groups/groups.service';
import { SingleSelectListDialog } from 'src/app/lib/components';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { waypointCategory } from 'src/app/modules/icons';
import { SKWaypoint } from '../../resource-classes';
import { ResourceTemplatesService } from '../../templates/resource-templates.service';
import { summaryLine } from '../../templates/template-display';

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

      .wpt-summary {
        font-size: 9pt;
        line-height: 14px;
        padding-left: 28px;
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
    MatProgressBarModule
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
  protected readonly category = waypointCategory;

  protected app = inject(AppFacade);
  private dialog = inject(MatDialog);
  private skgroups = inject(SKResourceGroupService);
  private destroyRef = inject(DestroyRef);
  private templates = inject(ResourceTemplatesService);

  constructor(protected override skres: SKResourceService) {
    super('waypoints', skres);
    // The list is the cache: follow its loads, deltas and display choices.
    effect(() => {
      const cache = this.skres.waypoints();
      untracked(() => this.listCache(cache));
    });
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

  /**
   * @description Toggle selections on / off
   * @param checked Determines if all checkboxes are checked or unchecked
   */
  protected override toggleAll(checked: boolean) {
    this.markAll(checked);
    this.skres.setAllStoredVisible('waypoints', checked);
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
