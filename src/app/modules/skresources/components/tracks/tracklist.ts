import {
  Component,
  ChangeDetectionStrategy,
  signal,
  effect,
  output,
  inject,
  untracked
} from '@angular/core';

import { MatTooltipModule } from '@angular/material/tooltip';
import { MatIconModule } from '@angular/material/icon';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatButtonModule } from '@angular/material/button';
import { FormsModule } from '@angular/forms';
import { MatInputModule } from '@angular/material/input';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { MatProgressBarModule } from '@angular/material/progress-bar';

import { AppFacade } from 'src/app/app.facade';
import { SKResourceService } from 'src/app/modules/skresources';
import { isStoredTrack } from '../../track-store';
import { FBTrack, FBTracks, Position } from 'src/app/types';
import { SKWorkerService } from 'src/app/modules';
import { TrackHistoryService } from 'src/app/modules/skstream/track-history.service';
import { ResourceListBase } from '../resource-list-baseclass';
import { RemarkModule } from 'ngx-remark';
import { markdownProcessor } from '../../../../lib/markdown';

@Component({
  selector: 'track-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tracklist.html',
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
    MatProgressBarModule,
    RemarkModule
  ]
})
export class TrackListComponent extends ResourceListBase {
  protected readonly mdProcessor = markdownProcessor;
  closed = output<void>();
  center = output<Position>();

  protected override fullList: FBTracks = [];
  protected override filteredList = signal<FBTracks>([]);

  protected app = inject(AppFacade);
  private worker = inject(SKWorkerService);
  protected trackHistory = inject(TrackHistoryService);

  constructor(protected override skres: SKResourceService) {
    super('tracks', skres);
    // resources delta handler
    effect(() => {
      if (this.worker.resourceUpdate().path.includes('resources.tracks')) {
        this.initItems(true);
      }
    });
    // the Track API store sends no resource deltas
    let storeVersion = this.skres.trackStoreVersion();
    effect(() => {
      const v = this.skres.trackStoreVersion();
      if (v !== storeVersion) {
        storeVersion = v;
        untracked(() => this.initItems(true));
      }
    });
  }

  protected readonly isStored = (r: FBTrack) => isStoredTrack(r[1].feature);

  ngOnInit() {
    this.initItems();
    this.trackHistory.refreshRecorded();
  }

  /**
   * The own vessel's Track history, otherwise reached only from the vessel's
   * popover, is offered here too. It can't be shown while the server has
   * recorded none, but can always be hidden.
   */
  protected myHistoryUnavailable(): boolean {
    return (
      this.trackHistory.hasHistory('self') === false &&
      !this.trackHistory.isShown('self')
    );
  }

  protected myHistoryTooltip(): string {
    if (this.trackHistory.isShown('self')) {
      return 'Hide my track history';
    }
    return this.myHistoryUnavailable()
      ? 'No recorded track history'
      : 'My track history';
  }

  /**
   * @description Close track list
   */
  protected close() {
    this.closed.emit();
  }

  /** @description Initialise the track list.
   * @param silent Do not show progress bar when true.
   */
  protected async initItems(silent?: boolean) {
    if (this.app.sIsFetching()) {
      this.app.debug('** isFetching() ... exit.');
      return;
    }
    this.app.sIsFetching.set(!(silent ?? false));
    try {
      this.fullList = await this.skres.listTracks();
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

  protected override showAll(checked: boolean) {
    if (checked) {
      this.skres.trackAddFromServer();
    } else {
      this.skres.trackRemove();
    }
  }

  protected override showListed(checked: boolean, entries: FBTracks) {
    if (checked) {
      this.skres.trackAdd(entries);
    } else {
      this.skres.trackRemove(entries.map((e) => e[0]));
    }
  }

  /**
   * @description Handle track entry check / uncheck
   * @param checked Value indicating entry is checked / unchecked
   * @param id Track identifier
   */
  protected itemSelect(checked: boolean, id: string) {
    const idx = this.toggleItem(checked, id);
    // update cache
    if (idx !== -1) {
      if (checked) {
        this.skres.trackAdd([this.filteredList()[idx]]);
      } else {
        this.skres.trackRemove([this.filteredList()[idx][0]]);
      }
    }
  }

  /**
   * @description Show track properties
   * @param id track identifier
   */
  protected itemProperties(id: string) {
    this.skres.editTrackInfo(id);
  }

  /**
   * @description Show delete track dialog
   * @param r track entry
   */
  protected itemDelete(r: FBTrack) {
    this.skres.deleteTrack(r[0], this.isStored(r));
  }

  /**
   * @description Center the map at the supplied position
   * @param position Position at which to center the map
   */
  protected emitCenter(position: Position) {
    this.center.emit(position);
  }
}
