import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { describe, it, expect, beforeEach } from 'vitest';

import { TrackListComponent } from './tracklist';
import { SKResourceService } from '../../resources.service';
import { AppFacade } from 'src/app/app.facade';
import { SKWorkerService } from 'src/app/modules';
import { TrackHistoryService } from 'src/app/modules/skstream/track-history.service';

// The Tracks list offers the own vessel's Track history, otherwise reached
// only from the vessel's popover (#1392).
describe('TrackListComponent: My track history', () => {
  let shown: boolean;
  let recorded: boolean | undefined;
  let list: {
    myHistoryTooltip(): string;
    myHistoryUnavailable(): boolean;
  };

  beforeEach(() => {
    shown = false;
    recorded = undefined;
    TestBed.configureTestingModule({
      providers: [
        TrackListComponent,
        {
          provide: SKResourceService,
          useValue: { trackStoreVersion: signal(0) }
        },
        { provide: AppFacade, useValue: {} },
        {
          provide: SKWorkerService,
          useValue: { resourceUpdate: signal({ path: '' }) }
        },
        {
          provide: TrackHistoryService,
          useValue: {
            isShown: (c: string) => c === 'self' && shown,
            hasHistory: (c: string) => (c === 'self' ? recorded : undefined)
          }
        }
      ]
    });
    list = TestBed.inject(TrackListComponent) as unknown as typeof list;
  });

  it('offers the history while it is not yet known whether any is recorded', () => {
    expect(list.myHistoryUnavailable()).toBe(false);
    expect(list.myHistoryTooltip()).toBe('My track history');
  });

  it('offers the history when the server has some recorded', () => {
    recorded = true;
    expect(list.myHistoryUnavailable()).toBe(false);
    expect(list.myHistoryTooltip()).toBe('My track history');
  });

  it('is unavailable when the server has none recorded', () => {
    recorded = false;
    expect(list.myHistoryUnavailable()).toBe(true);
    expect(list.myHistoryTooltip()).toBe('No recorded track history');
  });

  it('can always hide the history it shows', () => {
    recorded = false;
    shown = true;
    expect(list.myHistoryUnavailable()).toBe(false);
    expect(list.myHistoryTooltip()).toBe('Hide my track history');
  });
});
