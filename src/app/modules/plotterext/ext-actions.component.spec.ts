import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';
import { MatIconRegistry } from '@angular/material/icon';
import { describe, expect, it } from 'vitest';

import { ExtActionsComponent } from './ext-actions.component';
import { PlotterExtensionService } from './plotterext.service';
import { FBMapInteractService } from 'src/app/modules/map/fbmap-interact.service';
import { SymbolService } from 'src/app/modules/icons/symbols.service';
import type { SelectedTarget, UsableAction } from './actions';

const action = (id: string, extra: Record<string, unknown>): UsableAction =>
  ({
    extension: 'sights',
    extensionName: 'Sights',
    action: {
      id,
      title: id,
      targets: ['position'],
      action: { type: 'publish', topic: id },
      ...extra
    },
    rules: []
  }) as UsableAction;

/** An action's `symbol` draws its own art; an unknown one falls back to `icon`. */
describe('ExtActionsComponent art', () => {
  const render = (actions: UsableAction[]) => {
    TestBed.configureTestingModule({
      imports: [ExtActionsComponent],
      providers: [
        {
          provide: PlotterExtensionService,
          useValue: { actionsFor: () => actions }
        },
        { provide: FBMapInteractService, useValue: { pick: signal(null) } },
        {
          provide: SymbolService,
          useValue: {
            extensionIcon: (ref: unknown) =>
              ref === 'my-sights:sextant' ? ref : undefined
          }
        }
      ]
    });
    TestBed.inject(MatIconRegistry).addSvgIconLiteralInNamespace(
      'my-sights',
      'sextant',
      TestBed.inject(DomSanitizer).bypassSecurityTrustHtml(
        '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg>'
      )
    );
    const fixture = TestBed.createComponent(ExtActionsComponent);
    fixture.componentRef.setInput('target', {
      target: { kind: 'position' }
    } as unknown as SelectedTarget);
    fixture.detectChanges();
    return [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll('button')
    ];
  };

  it('draws a known symbol, and the icon for an unknown one', () => {
    const [own, unknown, plain] = render([
      action('fix', { icon: 'explore', symbol: 'my-sights:sextant' }),
      action('reduce', { icon: 'calculate', symbol: 'my-sights:astrolabe' }),
      action('log', {})
    ]);

    const ownIcon = own.querySelector('mat-icon')!;
    expect(ownIcon.getAttribute('data-mat-icon-name')).toBe('sextant');
    expect(ownIcon.querySelector('circle')).toBeTruthy();
    expect(own.textContent).not.toContain('explore');
    // in the button's leading icon slot, not its label
    expect(own.querySelector('.mdc-button__label mat-icon')).toBeNull();
    expect(plain.querySelector('.mdc-button__label mat-icon')).toBeNull();

    expect(unknown.querySelector('mat-icon')!.textContent).toBe('calculate');
    expect(plain.querySelector('mat-icon')!.textContent).toBe('extension');
  });
});
