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
import { SKResourceService, SKResourceType } from '../../resources.service';
import { SKWorkerService } from 'src/app/modules/skstream/skstream.service';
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
  private worker = inject(SKWorkerService);
  private dialog = inject(MatDialog);
  private skgroups = inject(SKResourceGroupService);
  private destroyRef = inject(DestroyRef);
  private templates = inject(ResourceTemplatesService);

  constructor(protected override skres: SKResourceService) {
    super('waypoints', skres);
    // resources delta handler
    effect(() => {
      if (this.worker.resourceUpdate().path.includes('resources.waypoints')) {
        this.initItems(true);
      }
    });
    // A display choice made elsewhere (an extension, a resource group)
    // changes the cached flags: show them in the checkboxes.
    effect(() => {
      this.skres.waypoints();
      untracked(() => this.alignWithCache());
    });
  }

  ngOnInit() {
    this.initItems();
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
   * @description Initialise the waypoint list.
   * @param silent Do not show progress bar when true.
   */
  protected async initItems(silent?: boolean) {
    if (this.app.sIsFetching()) {
      this.app.debug('** isFetching() ... exit.');
      return;
    }
    this.app.sIsFetching.set(!(silent ?? false));
    if (!silent) {
      this.templates.refresh();
    }
    try {
      this.fullList = await this.skres.listFromServer<FBWaypoint>(
        this.collection as SKResourceType
      );
      this.app.sIsFetching.set(false);
      this.doFilter();
      this.skres.selectionClean(
        this.collection,
        this.fullList.map((i) => i[0])
      );
    } catch (err) {
      this.app.sIsFetching.set(false);
      this.app.parseHttpErrorResponse(err);
      this.fullList = [];
    }
  }

  /** Set each entry's checkbox to whether the waypoint is shown. */
  private alignWithCache() {
    let changed = false;
    const isShown = this.skres.waypointShownResolver();
    for (const entry of this.fullList) {
      const shown = isShown(entry[0], entry[1]);
      if (entry[2] !== shown) {
        entry[2] = shown;
        changed = true;
      }
    }
    if (changed) {
      this.doFilter();
    }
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
    // A waypoint not loaded yet: load the list's copy, so the map shows it now.
    const entry = this.fullList.find((w) => w[0] === id);
    if (checked && entry && !this.skres.fromCache('waypoints', id)) {
      this.skres.mergeWaypoints([[id, entry[1], true]], true);
    }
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
