import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SignalKClient } from 'signalk-client-angular';
import { AppFacade } from 'src/app/app.facade';
import { AutopilotService } from './autopilot.service';

function setup(reply: () => Observable<unknown> = () => of({})) {
  const post = vi.fn(reply);
  const app = {
    skApiVersion: 2,
    showAlert: vi.fn(),
    showMessage: vi.fn()
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: AppFacade, useValue: app },
      { provide: SignalKClient, useValue: { api: { post } } }
    ]
  });
  return { autopilot: TestBed.inject(AutopilotService), post, app };
}

const refused = (status: number, message?: string) => () =>
  throwError(
    () =>
      new HttpErrorResponse({
        status,
        error: message ? { message } : null
      })
  );

describe('AutopilotService.toggleEngaged', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('engages a disengaged pilot', async () => {
    const { autopilot, post } = setup();
    await autopilot.toggleEngaged(false);
    expect(post).toHaveBeenCalledWith(
      2,
      'vessels/self/autopilots/_default/engage',
      null
    );
  });

  it('disengages an engaged pilot', async () => {
    const { autopilot, post } = setup();
    await autopilot.toggleEngaged(true);
    expect(post).toHaveBeenCalledWith(
      2,
      'vessels/self/autopilots/_default/disengage',
      null
    );
  });

  it('asks the user to log in when the server refuses with 403', async () => {
    const { autopilot, app } = setup(refused(403));
    await expect(autopilot.toggleEngaged(false)).resolves.toBeUndefined();
    expect(app.showAlert).toHaveBeenCalledWith(
      'Error (403):',
      'Error setting Autopilot state!\nUnauthorised: Please login.'
    );
    expect(app.showMessage).not.toHaveBeenCalled();
  });

  it('asks the user to log in when signed out (401)', async () => {
    const { autopilot, app } = setup(refused(401));
    await autopilot.toggleEngaged(false);
    expect(app.showAlert).toHaveBeenCalledWith(
      'Error (401):',
      'Error setting Autopilot state!\nUnauthorised: Please login.'
    );
    expect(app.showMessage).not.toHaveBeenCalled();
  });

  it("shows the device's message when it refuses the command", async () => {
    const { autopilot, app } = setup(refused(400, 'Pilot is in standby'));
    await autopilot.toggleEngaged(true);
    expect(app.showMessage).toHaveBeenCalledWith('Pilot is in standby');
    expect(app.showAlert).not.toHaveBeenCalled();
  });

  it('falls back to a generic message when the device gives none', async () => {
    const { autopilot, app } = setup(refused(500));
    await autopilot.toggleEngaged(false);
    expect(app.showMessage).toHaveBeenCalledWith('Device returned an error!');
  });
});
