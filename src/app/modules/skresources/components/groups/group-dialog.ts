import { Component, DestroyRef, OnInit, inject } from '@angular/core';

import { FormsModule } from '@angular/forms';
import { MatInputModule } from '@angular/material/input';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatTabsModule } from '@angular/material/tabs';
import { MatListModule } from '@angular/material/list';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatToolbarModule } from '@angular/material/toolbar';
import {
  MatDialogModule,
  MatDialogRef,
  MAT_DIALOG_DATA,
  MatDialog
} from '@angular/material/dialog';
import { SKResourceGroup } from './groups.service';
import { SKResourceService, SKResourceType } from '../../resources.service';
import { FBChart, FBRegion, FBRoute } from 'src/app/types';
import { MultiSelectListDialog } from 'src/app/lib/components';
import { AppIconDef } from 'src/app/modules/icons';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

interface RListEntry {
  id: string;
  name?: string;
}

/** The group being edited: its members resolved to `{ id, name }` entries */
interface GroupItem {
  name: string;
  description: string;
  routes: RListEntry[];
  waypoints: RListEntry[];
  regions: RListEntry[];
  charts: RListEntry[];
}

@Component({
  selector: 'ap-resourcegroupdialog',
  imports: [
    FormsModule,
    MatInputModule,
    MatIconModule,
    MatButtonModule,
    MatDialogModule,
    MatTabsModule,
    MatListModule,
    MatTooltipModule,
    MatCheckboxModule,
    MatToolbarModule
  ],
  template: `
    <div class="_ap-group">
      <mat-toolbar style="background-color: transparent">
        <div>
          <mat-icon class="icon-region">category</mat-icon>
        </div>
        <span style="flex: 1 1 auto; text-align: center;">
          {{ this.data.addMode ? 'New Group' : 'Group Information' }}
        </span>
        <div style="width: 50px;text-align:right;">
          <button mat-icon-button (click)="handleClose(false)">
            <mat-icon>close</mat-icon>
          </button>
        </div>
      </mat-toolbar>

      <mat-dialog-content>
        <mat-tab-group
          dynamicHeight="false"
          (selectedTabChange)="tabSelected($event.index)"
        >
          <mat-tab label="Details">
            <div style="padding-top: 10px;">
              <div>
                <mat-form-field floatLabel="always" style="width:100%">
                  <mat-label>Name</mat-label>
                  <input
                    matInput
                    #inpname="ngModel"
                    type="text"
                    required
                    [(ngModel)]="gItem.name"
                  />
                  @if (inpname.invalid && (inpname.dirty || inpname.touched)) {
                    <mat-error> Please enter a name.</mat-error>
                  }
                </mat-form-field>
              </div>
              <div>
                <mat-form-field floatLabel="always" style="width:100%">
                  <mat-label>Description</mat-label>
                  <textarea
                    matInput
                    rows="3"
                    #inpcmt="ngModel"
                    [(ngModel)]="gItem.description"
                  >
                  </textarea>
                </mat-form-field>
              </div>
            </div>
          </mat-tab>
          @if (!this.data.addMode) {
            <mat-tab label="Routes">
              @if (!gItem.routes.length) {
                <mat-checkbox
                  [checked]="mask.routes"
                  (change)="mask.routes = $event.checked"
                  >Hide routes.</mat-checkbox
                >
              }
              <mat-list>
                @for (i of gItem.routes; track i.id) {
                  <mat-list-item>
                    <div style="display:flex;">
                      <div
                        style="flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis;whitespace: pre;"
                      >
                        {{ i.name }}
                      </div>
                      <div>
                        <button
                          mat-icon-button
                          matTooltip="Remove"
                          (click)="removeItem('route', i.id)"
                        >
                          <mat-icon class="icon-warn">delete</mat-icon>
                        </button>
                      </div>
                    </div>
                  </mat-list-item>
                }
              </mat-list>
            </mat-tab>

            <mat-tab label="Waypoints">
              @if (!gItem.waypoints.length) {
                <mat-checkbox
                  [checked]="mask.waypoints"
                  (change)="mask.waypoints = $event.checked"
                  >Hide waypoints.</mat-checkbox
                >
              }
              <mat-list>
                @for (i of gItem.waypoints; track i.id) {
                  <mat-list-item>
                    <div style="display:flex;">
                      <div
                        style="flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis;whitespace: pre;"
                      >
                        {{ i.name }}
                      </div>
                      <div>
                        <button
                          mat-icon-button
                          matTooltip="Remove"
                          (click)="removeItem('waypoint', i.id)"
                        >
                          <mat-icon class="icon-warn">delete</mat-icon>
                        </button>
                      </div>
                    </div>
                  </mat-list-item>
                }
              </mat-list>
            </mat-tab>

            <mat-tab label="Regions">
              @if (!gItem.regions.length) {
                <mat-checkbox
                  [checked]="mask.regions"
                  (change)="mask.regions = $event.checked"
                  >Hide regions.</mat-checkbox
                >
              }
              <mat-list>
                @for (i of gItem.regions; track i.id) {
                  <mat-list-item>
                    <div style="display:flex;">
                      <div
                        style="flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis;whitespace: pre;"
                      >
                        {{ i.name }}
                      </div>
                      <div>
                        <button
                          mat-icon-button
                          matTooltip="Remove"
                          (click)="removeItem('region', i.id)"
                        >
                          <mat-icon class="icon-warn">delete</mat-icon>
                        </button>
                      </div>
                    </div>
                  </mat-list-item>
                }
              </mat-list>
            </mat-tab>

            <mat-tab label="Charts">
              <mat-list>
                @for (i of gItem.charts; track i.id) {
                  <mat-list-item>
                    <div style="display:flex;">
                      <div
                        style="flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis;whitespace: pre;"
                      >
                        {{ i.name }}
                      </div>
                      <div>
                        <button
                          mat-icon-button
                          matTooltip="Remove"
                          (click)="removeItem('chart', i.id)"
                        >
                          <mat-icon class="icon-warn">delete</mat-icon>
                        </button>
                      </div>
                    </div>
                  </mat-list-item>
                }
              </mat-list>
            </mat-tab>
          }
        </mat-tab-group>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <div style="text-align:left;flex: 1;">
          <button
            mat-flat-button
            [disabled]="selTab === 0"
            (click)="addResources()"
            matTooltip="Add Resource"
          >
            ADD
          </button>
        </div>
        <div style="text-align:right;flex: 1;">
          <button
            mat-flat-button
            [disabled]="inpname.invalid"
            (click)="handleClose(true)"
          >
            SAVE
          </button>
        </div>
      </mat-dialog-actions>
    </div>
  `,
  styles: [
    `
      ._ap-group {
        min-width: 300px;
      }
    `
  ]
})
export class ResourceGroupDialog implements OnInit {
  // set in ngOnInit, before the template first reads it
  protected gItem!: GroupItem;
  protected selTab = 0;
  protected wpts: RListEntry[] = [];
  protected rtes: RListEntry[] = [];
  protected regions: RListEntry[] = [];
  protected charts: RListEntry[] = [];
  protected mask = {
    routes: false,
    waypoints: false,
    regions: false,
    charts: false
  };

  private dialogRef = inject(MatDialogRef<ResourceGroupDialog>);
  private skres = inject(SKResourceService);
  private destroyRef = inject(DestroyRef);
  protected dialog = inject(MatDialog);
  protected data = inject<{
    addMode: boolean;
    group: SKResourceGroup;
  }>(MAT_DIALOG_DATA);

  constructor() {}

  ngOnInit() {
    this.gItem = {
      name: this.data.group.name ?? '',
      description: this.data.group.description ?? '',
      routes: [],
      waypoints: [],
      regions: [],
      charts: []
    };
  }

  ngAfterViewInit() {
    this.mask.routes = this.data.group.routes ? true : false;
    this.skres.listFromServer<FBRoute>('routes').then((r) => {
      const ids = this.data.group.routes;
      if (ids) {
        r.forEach((rte) => {
          if (ids.includes(rte[0])) {
            this.gItem.routes.push({ id: rte[0], name: rte[1].name });
          }
        });
        this.sortIt(this.gItem.routes);
      }
    });
    this.mask.waypoints = this.data.group.waypoints ? true : false;
    // A group's waypoints may lie outside the area loaded so far. One that
    // can't be loaded keeps its place, named by id, so a save keeps it.
    const wptIds = this.data.group.waypoints;
    if (wptIds) {
      this.skres.loadWaypointsById(wptIds).then(() => {
        const names = new Map(
          this.skres.waypoints().map((w) => [w[0], w[1].name])
        );
        wptIds.forEach((id) =>
          this.gItem.waypoints.push({ id, name: names.get(id) ?? id })
        );
        this.sortIt(this.gItem.waypoints);
      });
    }
    this.mask.regions = this.data.group.regions ? true : false;
    this.skres.listFromServer<FBRegion>('regions').then((c) => {
      const ids = this.data.group.regions;
      if (ids) {
        c.forEach((region) => {
          if (ids.includes(region[0])) {
            this.gItem.regions.push({ id: region[0], name: region[1].name });
          }
        });
        this.sortIt(this.gItem.regions);
      }
    });
    this.skres.listFromServer<FBChart>('charts').then((c) => {
      const ids = this.data.group.charts;
      if (ids) {
        c.forEach((cht) => {
          if (ids.includes(cht[0])) {
            this.gItem.charts.push({ id: cht[0], name: cht[1].name });
          }
        });
        this.sortIt(this.gItem.charts);
      }
    });

    this.bgLoadResources();
  }

  removeItem(itemType: string, id: string) {
    const items =
      itemType === 'route'
        ? this.gItem.routes
        : itemType === 'waypoint'
          ? this.gItem.waypoints
          : itemType === 'region'
            ? this.gItem.regions
            : itemType === 'chart'
              ? this.gItem.charts
              : [];

    const idx = items.findIndex((i) => i.id === id);
    if (idx !== -1) {
      items.splice(idx, 1);
    }
  }

  handleClose(save: boolean) {
    if (save) {
      this.data.group.name = this.gItem.name;
      this.data.group.description = this.gItem.description;

      if (this.gItem.routes.length !== 0) {
        this.data.group.routes = this.gItem.routes.map((r) => r.id);
      } else {
        if (this.mask.routes) {
          this.data.group.routes = [];
        } else {
          delete this.data.group.routes;
        }
      }
      if (this.gItem.waypoints.length !== 0) {
        this.data.group.waypoints = this.gItem.waypoints.map((w) => w.id);
      } else {
        if (this.mask.waypoints) {
          this.data.group.waypoints = [];
        } else {
          delete this.data.group.waypoints;
        }
      }
      if (this.gItem.regions.length !== 0) {
        this.data.group.regions = this.gItem.regions.map((r) => r.id);
      } else {
        if (this.mask.regions) {
          this.data.group.regions = [];
        } else {
          delete this.data.group.regions;
        }
      }
      if (this.gItem.charts.length !== 0) {
        this.data.group.charts = this.gItem.charts.map((c) => c.id);
      } else {
        delete this.data.group.charts;
      }
    }
    this.dialogRef.close({ save: save, group: this.data.group });
  }

  /**
   * Handle tab selection change
   * @param index Selected tab index
   */
  tabSelected(index: number) {
    this.selTab = index;
  }

  /**
   * Sort the resource list
   * @param l Resource list
   * @returns Reference to sorted list
   */
  sortIt(l: RListEntry[]) {
    return l.sort((a, b) => {
      const x = a.name?.toLowerCase() ?? '';
      const y = b.name?.toLowerCase() ?? '';
      return x > y ? 1 : -1;
    });
  }

  /**
   * Display list of resources for selection to add
   */
  addResources() {
    let lTitle: string | undefined;
    let icon: AppIconDef | undefined;
    let rList: RListEntry[] | undefined;

    if (this.selTab === 1) {
      lTitle = 'Routes';
      icon = { svgIcon: 'route', class: 'ob' };
      const rteIds = this.gItem.routes.map((i) => i.id);
      rList = this.rtes.filter((i) => !rteIds.includes(i.id));
    }
    if (this.selTab === 2) {
      lTitle = 'Waypoints';
      icon = { name: 'location_on' };
      const wptIds = this.gItem.waypoints.map((i) => i.id);
      rList = this.wpts.filter((i) => !wptIds.includes(i.id));
    }
    if (this.selTab === 3) {
      lTitle = 'Regions';
      icon = { name: 'tab_unselected' };
      const regIds = this.gItem.regions.map((i) => i.id);
      rList = this.regions.filter((i) => !regIds.includes(i.id));
    }
    if (this.selTab === 4) {
      lTitle = 'Charts';
      icon = { name: 'map' };
      const chtIds = this.gItem.charts.map((i) => i.id);
      rList = this.charts.filter((i) => !chtIds.includes(i.id));
    }

    if (!lTitle || !icon || !rList) {
      return;
    }
    this.dialog
      .open(MultiSelectListDialog, {
        data: {
          title: `Select ${lTitle}`,
          icon: icon,
          items: this.sortIt(rList)
        }
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((items: RListEntry[]) => {
        if (items) {
          // routes
          if (this.selTab === 1) {
            this.gItem.routes = [...this.gItem.routes, ...items];
            this.sortIt(this.gItem.routes);
          }
          // waypoints
          if (this.selTab === 2) {
            this.gItem.waypoints = [...this.gItem.waypoints, ...items];
            this.sortIt(this.gItem.waypoints);
          }
          // regions
          if (this.selTab === 3) {
            this.gItem.regions = [...this.gItem.regions, ...items];
            this.sortIt(this.gItem.regions);
          }
          // charts
          if (this.selTab === 4) {
            this.gItem.charts = [...this.gItem.charts, ...items];
            this.sortIt(this.gItem.charts);
          }
        }
      });
  }

  /**
   * Background load resource lists
   */
  bgLoadResources() {
    // The waypoints loaded so far: a large source is never listed in full.
    this.wpts = this.skres
      .waypoints()
      .map((w) => ({ id: w[0], name: w[1].name }));
    ['routes', 'regions', 'charts'].forEach((g) => {
      this.skres.listFromServer(g as SKResourceType).then((entries) => {
        const l = entries.map((i) => {
          return { id: i[0], name: i[1].name };
        });
        if (g === 'routes') this.rtes = l;
        else if (g === 'regions') this.regions = l;
        else if (g === 'charts') this.charts = l;
      });
    });
  }
}
