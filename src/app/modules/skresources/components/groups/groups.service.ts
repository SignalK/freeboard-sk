import { Injectable, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';

import { Observable, Subject } from 'rxjs';
import { SignalKClient } from 'signalk-client-angular';
import type {
  ResourceGroupAppliedEvent,
  ResourceGroupType
} from 'signalk-plotterext-bus/host';
import { AppFacade } from 'src/app/app.facade';

import { ResourceGroupDialog } from './group-dialog';

import { ActionResult, ResourceActionResult } from 'src/app/types';
import { SKResourceService, SKResourceType } from '../../resources.service';
import {
  applyGroupToSelections,
  GroupSelections,
  isValidGroup
} from './group-apply';

export interface SKResourceGroup {
  name: string;
  description: string;
  routes?: Array<string>;
  waypoints?: Array<string>;
  charts?: Array<string>;
  regions?: Array<string>;
}
interface GroupResponse {
  [index: string]: SKResourceGroup;
}
export type FBResourceGroup = [string, SKResourceGroup, boolean?];
export type FBResourceGroups = Array<FBResourceGroup>;

// ** Signal K resource group operations
@Injectable({ providedIn: 'root' })
export class SKResourceGroupService {
  private skres = inject(SKResourceService);
  private readonly applied = new Subject<ResourceGroupAppliedEvent>();

  /**
   * Every group apply, whatever started it — the user checking a group in the
   * Resource Groups list, or an extension's `resourceGroup.apply`. The plotter
   * extension host relays it as the `resourceGroup.applied` event.
   */
  readonly applied$: Observable<ResourceGroupAppliedEvent> =
    this.applied.asObservable();

  constructor(
    private dialog: MatDialog,
    private signalk: SignalKClient,
    private app: AppFacade
  ) {}

  /**
   * @description Apply a group to the display: each list the group carries
   * replaces that type's selection (`[]` hides the type), an absent list leaves
   * the type untouched. Refreshes the affected layers and waits for them, then
   * persists the selections and announces the apply on {@link applied$} — so a
   * follower that re-reads the display on the event sees the applied state. A malformed group (a list
   * that is not an array of ids) is rejected whole: nothing is applied, saved
   * or announced.
   * @param id Group identifier
   * @param group The group document
   * @returns The types that were applied (empty for a malformed group)
   */
  public async applyGroup(
    id: string,
    group: SKResourceGroup
  ): Promise<ResourceGroupType[]> {
    if (!isValidGroup(group)) {
      return [];
    }
    const applied = applyGroupToSelections(
      group,
      this.app.config.selections as GroupSelections
    );
    const refresh = {
      routes: () => this.skres.refreshRoutes(),
      // A group replaces every earlier waypoint display choice, rules included.
      waypoints: () => {
        this.skres.resetWaypointDisplay(
          'none',
          this.app.config.selections.waypoints
        );
        // The group's waypoints may lie outside the area loaded so far.
        return this.skres
          .refreshWaypoints()
          .then(() =>
            this.skres.loadWaypointsById(this.app.config.selections.waypoints)
          );
      },
      regions: () => this.skres.refreshRegions(),
      charts: () => this.skres.refreshCharts()
    };
    // The refresh* methods catch their own errors, so this never rejects.
    await Promise.all(applied.map((type) => refresh[type]()));
    this.app.saveConfig();
    this.applied.next({ id, applied });
    return applied;
  }

  // ******** SK Resource Group operations ********************

  /**
   * @description Fetch resource groups from Signal K server.
   * @returns Promise<FBResourceGroups> (rejects with HTTPErrorResponse)
   */
  public listFromServer(): Promise<FBResourceGroups> {
    return new Promise((resolve, reject) => {
      const skf = this.signalk.api.get(
        this.app.skApiVersion,
        `/resources/groups`
      );
      skf?.subscribe(
        (res: GroupResponse) => {
          const list: FBResourceGroups = [];
          Object.entries(res).forEach((item) => {
            list.push([item[0], item[1], false]);
          });
          list.sort((a, b) => {
            const x = a[1].name?.toLowerCase();
            const y = b[1].name?.toLowerCase();
            return x > y ? 1 : -1;
          });
          resolve(list);
        },
        (err: HttpErrorResponse) => reject(err)
      );
    });
  }

  /**
   * @description Fetch resource group with specified identifier from Signal K server.
   * @param id  Resource group identifier
   * @returns Promise<SKResourceGroup> (rejects with HTTPErrorResponse)
   */
  public fromServer(id: string): Promise<SKResourceGroup> {
    return new Promise((resolve, reject) => {
      this.signalk.api
        .get(this.app.skApiVersion, `/resources/groups/${id}`)
        .subscribe(
          (res: SKResourceGroup) => resolve(res),
          (err: HttpErrorResponse) => reject(err)
        );
    });
  }

  /**
   * @description Delete resource group from server
   * @param id
   * @returns Promise<void> (rejects with HTTPErrorResponse)
   */
  private deleteFromServer(id: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.signalk.api
        .delete(this.app.skApiVersion, `/resources/groups/${id}`)
        .subscribe(
          () => resolve(),
          (err: HttpErrorResponse) => reject(err)
        );
    });
  }

  /**
   * @description Put resource group to server
   * @param id Resource identifier
   * @param data Resource data
   * @returns Promise<ActionResult> (rejects with HTTPErrorResponse)
   */
  public putToServer(id: string, data: SKResourceGroup): Promise<ActionResult> {
    return new Promise((resolve, reject) => {
      this.signalk.api
        .put(this.app.skApiVersion, `/resources/groups/${id}`, data)
        .subscribe(
          (res: ActionResult) => resolve(res),
          (err: HttpErrorResponse) => reject(err)
        );
    });
  }

  /**
   * @description Post resource to server
   * @param data Resource data
   * @returns Promise<ResourceActionResult> (rejects with HTTPErrorResponse)
   */
  public postToServer(data: SKResourceGroup): Promise<ResourceActionResult> {
    return new Promise((resolve, reject) => {
      this.signalk.api
        .post(this.app.skApiVersion, `/resources/groups`, data)
        .subscribe(
          (res: ResourceActionResult) => resolve(res),
          (err: HttpErrorResponse) => reject(err)
        );
    });
  }

  // ******** UI methods ****************************

  /**
   * @description Fetch Group with supplied id and display edit dialog
   * @param id route identifier. undefined = new group
   */
  public async editGroupInfo(id?: string) {
    let grp: SKResourceGroup;
    if (!id) {
      // new group
      grp = {
        name: '',
        description: '',
        routes: [],
        waypoints: [],
        charts: [],
        regions: []
      };
    } else {
      // edit group
      try {
        this.app.sIsFetching.set(true);
        grp = await this.fromServer(id);
        this.app.sIsFetching.set(false);
      } catch (err) {
        this.app.sIsFetching.set(false);
        this.app.parseHttpErrorResponse(err);
        return;
      }
    }
    this.dialog
      .open(ResourceGroupDialog, {
        disableClose: true,
        data: {
          addMode: !id,
          group: grp
        }
      })
      .afterClosed()
      .subscribe((r: { save: boolean; group: SKResourceGroup }) => {
        if (r.save) {
          if (id) {
            this.putToServer(id, r.group).catch((err) =>
              this.app.parseHttpErrorResponse(err)
            );
          } else {
            this.postToServer(r.group);
          }
        }
      });
  }

  /**
   * @description Confirm deletion of Resource Group with supplied id
   * @param id Group identifier
   */
  public deleteGroup(id: string) {
    if (!id) {
      return;
    }
    this.app
      .showConfirm(
        'Do you want to delete this Group from the server?\n',
        'Delete Group:',
        'YES',
        'NO'
      )
      .subscribe(async (result: { ok: boolean }) => {
        if (result && result.ok) {
          try {
            await this.deleteFromServer(id);
          } catch (err) {
            this.app.parseHttpErrorResponse(err);
          }
        }
      });
  }

  /**
   * @description Add resource to a group
   * @param grpId Group identifier
   * @param resType Resource type (route, waypoint, chart)
   * @param resId Resource identifier(s)
   */
  public async addToGroup(
    grpId: string,
    resType: string,
    resId: string | string[]
  ) {
    if (!resId) {
      return;
    }
    if (!Array.isArray(resId)) {
      resId = [resId];
    }

    const grp = await this.fromServer(grpId);

    if (resType === 'route') {
      const ids = Array.isArray(grp.routes) ? grp.routes : [];
      grp.routes = ids.concat(resId.filter((i) => !ids.includes(i)));
    }
    if (resType === 'waypoint') {
      const ids = Array.isArray(grp.waypoints) ? grp.waypoints : [];
      grp.waypoints = ids.concat(resId.filter((i) => !ids.includes(i)));
    }
    if (resType === 'region') {
      const ids = Array.isArray(grp.regions) ? grp.regions : [];
      grp.regions = ids.concat(resId.filter((i) => !ids.includes(i)));
    }
    if (resType === 'chart') {
      const ids = Array.isArray(grp.charts) ? grp.charts : [];
      grp.charts = ids.concat(resId.filter((i) => !ids.includes(i)));
    }
    await this.putToServer(grpId, grp);
  }

  /**
   * @description Fetch resource groups containing the supplied resource.
   * @returns Promise<FBResourceGroups> (rejects with HTTPErrorResponse)
   */
  public with(
    collection: SKResourceType,
    id: string
  ): Promise<FBResourceGroups> {
    return new Promise((resolve, reject) => {
      if (!collection || !id) {
        resolve([]);
      }
      const skf = this.signalk.api.get(
        this.app.skApiVersion,
        `/resources/groups`
      );
      skf?.subscribe(
        (res: GroupResponse) => {
          const list = Object.entries(res).filter((item) => {
            const members: Partial<Record<SKResourceType, string[]>> = item[1];
            if (Array.isArray(members[collection])) {
              return members[collection].includes(id);
            } else {
              return false;
            }
          });
          list.sort((a, b) => {
            const x = a[1].name?.toLowerCase();
            const y = b[1].name?.toLowerCase();
            return x > y ? 1 : -1;
          });
          resolve(list);
        },
        (err: HttpErrorResponse) => reject(err)
      );
    });
  }
}
