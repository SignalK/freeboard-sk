import {
  Component,
  ChangeDetectionStrategy,
  output,
  input,
  inject
} from '@angular/core';

import { MatTooltipModule } from '@angular/material/tooltip';
import { MatIconModule } from '@angular/material/icon';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatButtonModule } from '@angular/material/button';
import { FormsModule } from '@angular/forms';
import { MatInputModule } from '@angular/material/input';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatProgressBar } from '@angular/material/progress-bar';

import { AppFacade } from 'src/app/app.facade';
import { SKResourceService } from 'src/app/modules';
import { FBVessel, FBVessels, Position } from 'src/app/types';
import { ResourceListBase } from '../resource-list-baseclass';
import { getAisIcon, AIS_FISHING_TYPE_ID } from 'src/app/modules/icons';
import { TrackHistoryService } from 'src/app/modules/skstream/track-history.service';
import { SKStreamFacade } from 'src/app/modules/skstream/skstream.facade';
import { aisTargetShown, AIS_FILTER_PLEASURE } from 'src/app/lib/ais-filter';

//** AIS Dialog **
@Component({
  selector: 'ais-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './aislist.html',
  styleUrls: ['../resourcelist.css'],
  imports: [
    MatTooltipModule,
    MatIconModule,
    MatCardModule,
    MatCheckboxModule,
    MatButtonModule,
    FormsModule,
    MatInputModule,
    ScrollingModule,
    MatSlideToggleModule,
    MatProgressBar
  ]
})
export class AISListComponent extends ResourceListBase<FBVessel> {
  focusId = input<string | null>(null);
  closed = output<void>();
  properties = output<string>();
  // undefined clears the focus
  focusVessel = output<string | undefined>();
  pan = output<{ center: Position; zoomLevel: number | null }>();

  onlyIMO = false;
  onlyBuddies = false;
  override filterText = '';
  override someSel = false;
  override allSel = false;

  shipTypes = [
    {
      id: 10,
      types: '10-19',
      description: 'Unspecified',
      selected: false,
      icon: getAisIcon(10).svgIcon
    },
    {
      id: 20,
      types: '20-29',
      description: 'Wing in Ground',
      selected: false,
      icon: getAisIcon(20).svgIcon
    },
    {
      id: AIS_FISHING_TYPE_ID,
      types: '30',
      description: 'Fishing',
      selected: false,
      icon: getAisIcon(AIS_FISHING_TYPE_ID).svgIcon
    },
    {
      id: AIS_FILTER_PLEASURE,
      types: '36-39',
      description: 'Pleasure',
      selected: false,
      icon: getAisIcon(AIS_FILTER_PLEASURE).svgIcon
    },
    {
      id: 40,
      types: '40-49',
      description: 'High Speed',
      selected: false,
      icon: getAisIcon(40).svgIcon
    },
    {
      id: 50,
      types: '31-35, 50-59',
      description: 'Special',
      selected: false,
      icon: getAisIcon(50).svgIcon
    },
    {
      id: 60,
      types: '60-69',
      description: 'Passenger',
      selected: false,
      icon: getAisIcon(60).svgIcon
    },
    {
      id: 70,
      types: '70-79',
      description: 'Cargo',
      selected: false,
      icon: getAisIcon(70).svgIcon
    },
    {
      id: 80,
      types: '80-89',
      description: 'Tanker',
      selected: false,
      icon: getAisIcon(80).svgIcon
    },
    {
      id: 90,
      types: '90-99',
      description: 'Other',
      selected: false,
      icon: getAisIcon(90).svgIcon
    }
  ];

  protected override fullList: FBVessels = [];

  /**
   * @description Return icon for AIS vessel type id
   * @param id AIS shipType identifier
   * @returns mat-icon svgIcon value
   */
  protected getShipIcon(id: number | null | undefined): string {
    return getAisIcon(id).svgIcon ?? '';
  }

  protected app = inject(AppFacade);
  protected trackHistory = inject(TrackHistoryService);
  private skstream = inject(SKStreamFacade);

  constructor(protected override skres: SKResourceService) {
    super('aisTargets', skres);
  }

  ngOnInit() {
    this.initItems();
    this.trackHistory.refreshRecorded();
  }

  /**
   * @description How many of the received vessels the chart draws under the
   * current filters, so a filter that hides most of them cannot go unnoticed.
   * Reads the AIS status signal to follow vessels arriving and expiring.
   * @returns null when the chart draws every vessel.
   */
  protected chartShown(): { shown: number; total: number } | null {
    this.skstream.aisStatus();
    const sel = this.app.config.selections;
    const targets = this.app.data.vessels.aisTargets;
    let shown = 0;
    targets.forEach((v, id) => {
      if (
        aisTargetShown(id, v, {
          filterIds: sel.aisTargets,
          filterByShipType: sel.aisFilterByShipType,
          filterShipTypes: sel.aisTargetTypes
        })
      ) {
        shown++;
      }
    });
    return shown < targets.size ? { shown, total: targets.size } : null;
  }

  close() {
    this.closed.emit();
  }

  /**
   * @description Initialise the vessel list.
   * @param silent Do not show progress bar when true.
   */
  async initItems(silent?: boolean) {
    if (this.app.sIsFetching()) {
      this.app.debug('** isFetching() ... exit.');
      return;
    }
    this.app.sIsFetching.set(!(silent ?? false));
    try {
      const list = await this.skres.listVessels();
      // add vessels context to id
      list.forEach((v: FBVessel) => (v[0] = `vessels.${v[0]}`));
      // filter out 'self'
      this.fullList = list.filter(
        (v) => v[0] !== this.app.data.vessels.self.id
      );
      this.app.sIsFetching.set(false);
      this.doFilter();
    } catch (err) {
      this.app.sIsFetching.set(false);
      this.app.parseHttpErrorResponse(err);
      this.fullList = [];
    }
  }

  /**
   * @description Overrides base-class method to include shipType filters
   */
  protected override alignSelections() {
    super.alignSelections();
    this.shipTypes.forEach((i) => {
      i.selected = this.app.config.selections.aisTargetTypes.includes(i.id);
    });
    this.onlyIMO = this.app.config.selections.aisTargetTypes.includes(-999);
    this.onlyBuddies = this.app.config.selections.aisTargetTypes.includes(-998);
  }

  /**
   * @description Toggle filter by shipType on / off
   */
  protected toggleFilterType(enabled: boolean) {
    this.app.config.selections.aisFilterByShipType = enabled;
    this.app.saveConfig();
  }

  /**
   * @description Handle shiptype filter selection
   * @param checked Determines whether shipTypes of the supplied identifier are included or excluded.
   * @param id shipType identifier
   */
  protected shipTypeSelect(checked: boolean, id: number) {
    if (!Array.isArray(this.app.config.selections.aisTargetTypes)) {
      this.app.config.selections.aisTargetTypes = [];
    }
    const t = this.app.config.selections.aisTargetTypes.splice(0);
    if (checked) {
      if (!t.includes(id)) {
        t.push(id);
      }
    } else {
      if (t.includes(id)) {
        t.splice(t.indexOf(id), 1);
      }
    }
    this.onlyIMO = t.includes(-999);
    this.onlyBuddies = t.includes(-998);
    this.app.config.selections.aisTargetTypes = t.splice(0);
    this.app.saveConfig();
  }

  protected override showListed(checked: boolean, entries: FBVessels) {
    const ids = entries.map((e) => e[0]);
    if (checked) {
      this.skres.selectionAdd(this.collection, ids);
    } else {
      this.skres.selectionRemove(this.collection, ids);
    }
  }

  /**
   * @description Handle vessel entry check / uncheck
   * @param checked Value indicating entry is checked / unchecked
   * @param id Vessel identifier
   */
  protected itemSelect(checked: boolean, id: string) {
    this.toggleItem(checked, id);
    // update selections
    if (checked) {
      this.skres.selectionAdd(this.collection, id);
    } else {
      this.skres.selectionRemove(this.collection, id);
    }
  }

  /**
   * @description Show vessel properties
   * @param id vessel identifier
   */
  protected itemProperties(id: string) {
    this.properties.emit(id);
  }

  /**
   * @description Focus selected vessel
   * @param id vessel identifier
   */
  protected focus(id?: string) {
    this.focusVessel.emit(id);
  }

  /**
   * @description Center map at the supplied position
   * @param position vessel position
   */
  protected emitCenter(position: Position | null) {
    if (!position) {
      return;
    }
    // No zoom: the chart it centres keeps its own.
    this.pan.emit({ center: position, zoomLevel: null });
  }
}
