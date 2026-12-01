import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PlotterPanelDialog } from './panel-dialog.component';
import { PlotterExtensionService } from './plotterext.service';

describe('PlotterPanelDialog with no configuration panel', () => {
  let fixture: ComponentFixture<PlotterPanelDialog>;
  const setMinScreen = vi.fn();

  const message = () =>
    fixture.nativeElement.querySelector('.pe-panel-noconfig') as HTMLElement;

  beforeEach(() => {
    setMinScreen.mockClear();
    TestBed.configureTestingModule({
      imports: [PlotterPanelDialog],
      providers: [
        provideNoopAnimations(),
        { provide: MatDialogRef, useValue: { close: (): void => undefined } },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            extension: 'test-ext',
            panel: null,
            title: 'Wind Steer',
            targetInstance: 'inst-1',
            targetWidget: 'wind-steer'
          }
        },
        {
          provide: PlotterExtensionService,
          useValue: {
            resolveAssetUrl: (u: string) => u,
            attachPanel: () => (): void => undefined,
            removeWidget: (): void => undefined,
            placements: () => [{ instanceId: 'inst-1', minScreen: 'tablet' }],
            setMinScreen
          }
        }
      ]
    });

    fixture = TestBed.createComponent(PlotterPanelDialog);
    fixture.detectChanges();
  });

  it('tells the user the widget has no settings', () => {
    expect(message()?.textContent?.trim()).toBe('This widget has no settings.');
  });

  // Regression guard for #653. The message carries no colour of its own, so it
  // takes mat-dialog-content's themed supporting-text colour, which follows the
  // dark theme. The ancestor colour set below stands in for that themed
  // foreground: a colour pinned on the element would win over it and fail here.
  it('takes its colour from the dialog rather than a hard-coded one', () => {
    (fixture.nativeElement as HTMLElement).style.color = 'rgb(1, 2, 3)';
    expect(getComputedStyle(message()).color).toBe('rgb(1, 2, 3)');
  });

  it('shows the screen size the widget is set to', () => {
    const checked = fixture.nativeElement.querySelector(
      'mat-button-toggle.mat-button-toggle-checked'
    ) as HTMLElement;
    expect(checked.textContent?.trim()).toBe('Tablet and up');
  });

  it('saves another screen size when one is picked', () => {
    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('mat-button-toggle button')
    ) as HTMLButtonElement[];
    buttons.find((b) => b.textContent?.trim() === 'Monitor only')?.click();
    expect(setMinScreen).toHaveBeenCalledWith('inst-1', 'monitor');
  });
});

describe('PlotterPanelDialog for an overlay configuration panel', () => {
  let fixture: ComponentFixture<PlotterPanelDialog>;
  const attachPanel = vi.fn(() => (): void => undefined);

  beforeEach(() => {
    attachPanel.mockClear();
    TestBed.configureTestingModule({
      imports: [PlotterPanelDialog],
      providers: [
        provideNoopAnimations(),
        { provide: MatDialogRef, useValue: { close: (): void => undefined } },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            extension: 'test-ext',
            panel: {
              id: 'cfg',
              title: 'Depth settings',
              type: 'iframe',
              url: 'cfg.html'
            },
            title: 'Depth',
            targetOverlay: 'depth'
          }
        },
        {
          provide: PlotterExtensionService,
          useValue: {
            resolveAssetUrl: (u: string) => u,
            attachPanel,
            removeWidget: (): void => undefined
          }
        }
      ]
    });

    fixture = TestBed.createComponent(PlotterPanelDialog);
    fixture.detectChanges();
  });

  it('attaches the panel with its target overlay', () => {
    expect(attachPanel).toHaveBeenCalledWith(
      expect.any(HTMLIFrameElement),
      expect.objectContaining({ targetOverlay: 'depth' })
    );
  });

  it('offers no Remove button: an overlay is hidden, never removed', () => {
    expect(fixture.nativeElement.querySelector('.pe-remove')).toBeNull();
  });
});

describe('PlotterPanelDialog for a widget on the widget panel', () => {
  let fixture: ComponentFixture<PlotterPanelDialog>;
  const startMove = vi.fn();

  beforeEach(() => {
    startMove.mockClear();
    TestBed.configureTestingModule({
      imports: [PlotterPanelDialog],
      providers: [
        provideNoopAnimations(),
        { provide: MatDialogRef, useValue: { close: (): void => undefined } },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            extension: 'test-ext',
            panel: null,
            title: 'Tank',
            targetInstance: 'inst-1',
            targetWidget: 'tank',
            onMap: false
          }
        },
        {
          provide: PlotterExtensionService,
          useValue: {
            resolveAssetUrl: (u: string) => u,
            attachPanel: () => (): void => undefined,
            removeWidget: (): void => undefined,
            placements: () => [],
            startMove
          }
        }
      ]
    });
    fixture = TestBed.createComponent(PlotterPanelDialog);
    fixture.detectChanges();
  });

  it('offers Move but no screen sizes', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('fb-screen-class-picker')).toBeNull();
    const move = Array.from(
      el.querySelectorAll<HTMLButtonElement>('.pe-panel-actions button')
    ).find((b) => b.textContent?.includes('Move'));
    move?.click();
    expect(startMove).toHaveBeenCalledWith('inst-1');
  });
});
