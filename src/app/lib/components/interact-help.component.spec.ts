import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  InteractionHelpComponent,
  ROUTE_EDIT_MODE_KEY
} from './interact-help.component';
import { FBMapInteractService } from '../../modules/map/fbmap-interact.service';
import { AppFacade } from '../../app.facade';
import type { TargetRule } from '../../modules/plotterext/actions';

/**
 * Route drawing and modifying share one docked popover card (issue #545). These
 * exercise the constructor decision logic that selects that card, its title, and
 * when Finish is allowed — without rendering the template, which the logic under
 * test does not need.
 */
describe('InteractionHelpComponent — unified route helper', () => {
  let svc: FBMapInteractService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AppFacade,
          useValue: {
            debug: (): void => undefined,
            formatValueForDisplay: () => ''
          }
        }
      ]
    });
    svc = TestBed.inject(FBMapInteractService);
  });

  const create = () =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    TestBed.runInInjectionContext(() => new InteractionHelpComponent()) as any;

  it('renders the "Draw New Route" card while drawing a route', () => {
    svc.draw.resourceType = 'route';
    svc.isDrawing.set(true);
    const c = create();
    expect(c.isRouteEditing()).toBe(true);
    expect(c.mode.iconText).toBe('Draw New Route');
  });

  it('gates Finish on ≥2 drawn points while drawing', () => {
    svc.draw.resourceType = 'route';
    svc.isDrawing.set(true);
    svc.measurementCoords = [[0, 0]];
    const c = create();
    expect(c.canFinish()).toBe(false);

    svc.measurementCoords = [
      [0, 0],
      [1, 1]
    ];
    expect(c.canFinish()).toBe(true);
  });

  it('renders the "Modify Route" card with Finish always enabled', () => {
    svc.draw.resourceType = 'route';
    svc.isModifying.set(true);
    const c = create();
    expect(c.isRouteEditing()).toBe(true);
    expect(c.mode.iconText).toBe('Modify Route');
    expect(c.canFinish()).toBe(true);
  });

  it('titles the modify card with the route name when known', () => {
    svc.draw.resourceType = 'route';
    svc.draw.name = 'Passage to Marathon';
    svc.isModifying.set(true);
    const c = create();
    expect(c.mode.iconText).toBe('Modify Passage to Marathon');
  });

  it('leaves non-route interactions on the legacy panel', () => {
    svc.draw.resourceType = 'waypoint';
    svc.draw.forSave = { id: null, coords: null };
    svc.isModifying.set(true);
    const c = create();
    expect(c.isRouteEditing()).toBe(false);
  });

  it('emits finish and cancel from the card actions', () => {
    svc.draw.resourceType = 'route';
    svc.isDrawing.set(true);
    const c = create();
    let finished = false;
    let cancelled = false;
    c.finish.subscribe(() => (finished = true));
    c.cancel.subscribe(() => (cancelled = true));
    c.finishEditing();
    c.close();
    expect(finished).toBe(true);
    expect(cancelled).toBe(true);
  });

  it('emits undo from the card Undo action (#542)', () => {
    svc.draw.resourceType = 'route';
    svc.isModifying.set(true);
    const c = create();
    let undone = false;
    c.undo.subscribe(() => (undone = true));
    c.undoLast();
    expect(undone).toBe(true);
  });
});

/**
 * The route-editing undo stack lives on the interaction service (issue #542) so
 * the docked card's Undo button and Ctrl/Cmd-Z share one source of truth. These
 * cover the `canUndo` signal across draw and modify, and that starting an
 * interaction clears any prior history.
 */
describe('FBMapInteractService — route editing undo', () => {
  let svc: FBMapInteractService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AppFacade,
          useValue: {
            debug: (): void => undefined,
            uiCtrl: { update: (): void => undefined }
          }
        }
      ]
    });
    svc = TestBed.inject(FBMapInteractService);
  });

  it('offers undo while drawing once a point is placed', () => {
    svc.isDrawing.set(true);
    expect(svc.canUndo()).toBe(false);
    svc.measurementCoords = [[0, 0]];
    expect(svc.canUndo()).toBe(true);
    svc.measurementCoords = [];
    expect(svc.canUndo()).toBe(false);
  });

  it('offers undo while modifying once an operation is stacked', () => {
    svc.isModifying.set(true);
    expect(svc.canUndo()).toBe(false);
    svc.pushModifyUndo({ coordinates: [[0, 0]] });
    expect(svc.canUndo()).toBe(true);
    const snap = svc.popModifyUndo();
    expect(snap?.coordinates).toEqual([[0, 0]]);
    expect(svc.canUndo()).toBe(false);
  });

  it('clears the modify undo history when a new interaction starts', () => {
    svc.isModifying.set(true);
    svc.pushModifyUndo({ coordinates: [[0, 0]] });
    expect(svc.canUndo()).toBe(true);

    svc.startDrawing('route');
    expect(svc.popModifyUndo()).toBeUndefined();
    expect(svc.canUndo()).toBe(false);
  });
});

// A pick (map.pick): rendered, since what is under test is what the user
// sees — the asking extension, the prompt — and the Cancel that ends it.
describe('InteractionHelpComponent — a pick', () => {
  let svc: FBMapInteractService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AppFacade,
          useValue: {
            debug: (): void => undefined,
            formatValueForDisplay: () => '',
            uiCtrl: signal({ suppressContextMenu: false })
          }
        }
      ]
    });
    svc = TestBed.inject(FBMapInteractService);
  });

  const render = (rules: TargetRule[], prompt?: string) => {
    svc.startPick({
      pickId: 'p1',
      extension: 'auto-route',
      extensionName: 'Auto Route',
      prompt,
      rules
    });
    const fixture = TestBed.createComponent(InteractionHelpComponent);
    fixture.detectChanges();
    return fixture;
  };

  it('shows the extension’s prompt under its name', () => {
    const text = render(
      [{ kind: 'waypoint' }],
      'Select the waypoint to route to'
    ).nativeElement.textContent;
    expect(text).toContain('Auto Route');
    expect(text).toContain('Select the waypoint to route to');
  });

  it('words its own prompt by what the pick accepts', () => {
    const prompt = (rules: TargetRule[]) =>
      render(rules).componentInstance['pickPrompt']();
    expect(prompt([{ kind: 'position' }])).toBe(
      'Click / tap the map to choose a point.'
    );
    expect(prompt([{ kind: 'waypoint' }, { kind: 'note' }])).toBe(
      'Click / tap an item on the map to choose it.'
    );
    expect(prompt([{ kind: 'waypoint' }, { kind: 'position' }])).toBe(
      'Click / tap the map to choose a point or an item.'
    );
  });

  it('emits cancel from its Cancel button', () => {
    const fixture = render([{ kind: 'position' }]);
    let cancelled = false;
    fixture.componentInstance.cancel.subscribe(() => (cancelled = true));
    const button = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll('button')
    ].find((b) => /CANCEL/.test(b.textContent ?? ''));
    button!.click();
    expect(cancelled).toBe(true);
  });
});

// On a phone the route card covers much of the chart: a compact form keeps
// only its title bar and icon buttons.
describe('InteractionHelpComponent — compact route card', () => {
  let svc: FBMapInteractService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AppFacade,
          useValue: {
            debug: (): void => undefined,
            formatValueForDisplay: () => '',
            uiCtrl: signal({ suppressContextMenu: false }),
            hostDef: { url: '' }
          }
        }
      ]
    });
    svc = TestBed.inject(FBMapInteractService);
    svc.draw.resourceType = 'route';
    svc.isDrawing.set(true);
  });
  afterEach(() => {
    localStorage.removeItem(ROUTE_EDIT_MODE_KEY);
  });

  const render = () => {
    const fixture = TestBed.createComponent(InteractionHelpComponent);
    fixture.detectChanges();
    return fixture;
  };
  const el = (fixture: ComponentFixture<InteractionHelpComponent>) =>
    fixture.nativeElement as HTMLElement;
  const isCompact = (fixture: ComponentFixture<InteractionHelpComponent>) =>
    el(fixture).querySelector('._ap_steps') === null &&
    !/FINISH/.test(el(fixture).querySelector('._ap_action_row')!.textContent!);
  const toggle = (fixture: ComponentFixture<InteractionHelpComponent>) => {
    (
      el(fixture).querySelector(
        '._ap_title_actions button:not([data-fb-move-handle])'
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();
  };

  it('opens in full, with its steps and labelled buttons, on any screen', () => {
    const fixture = render();
    expect(isCompact(fixture)).toBe(false);
  });

  it('keeps its buttons named when compact', () => {
    const fixture = render();
    toggle(fixture);
    expect(isCompact(fixture)).toBe(true);
    const names = Array.from(
      el(fixture).querySelectorAll('._ap_action_row button'),
      (b) => b.getAttribute('aria-label')
    );
    expect(names).toEqual(['Undo', 'Finish']);
  });

  it('switches with its title bar button and remembers it on this device', () => {
    const fixture = render();
    toggle(fixture);
    expect(isCompact(fixture)).toBe(true);
    expect(localStorage.getItem(ROUTE_EDIT_MODE_KEY)).toBe('simple');

    expect(isCompact(render())).toBe(true);
    toggle(fixture);
    expect(isCompact(fixture)).toBe(false);
  });

  it('has one close when compact: the title bar one, which cancels', () => {
    const closes = (fixture: ComponentFixture<InteractionHelpComponent>) =>
      Array.from(el(fixture).querySelectorAll('ap-popover mat-icon')).filter(
        (i) => i.textContent!.trim() === 'close'
      ).length;
    const fixture = render();
    expect(closes(fixture)).toBe(2);
    toggle(fixture);
    expect(closes(fixture)).toBe(1);
    expect(
      el(fixture).querySelector('._ap_action_row [aria-label="Cancel"]')
    ).toBeNull();
  });

  it('keeps the running distance when compact', () => {
    const fixture = render();
    toggle(fixture);
    expect(isCompact(fixture)).toBe(true);
    const card = el(fixture).querySelector('fb-measurements');
    expect(card).not.toBeNull();
    expect(card!.textContent).toContain('Distance:');
    expect(card!.textContent).not.toContain('Leg:');
  });

  it('can be moved, from a handle in its title bar', () => {
    const fixture = render();
    expect(el(fixture).querySelector('[fbMovablePanel]')).not.toBeNull();
    expect(
      el(fixture).querySelector('._ap_title_actions [data-fb-move-handle]')
    ).not.toBeNull();
  });
});
