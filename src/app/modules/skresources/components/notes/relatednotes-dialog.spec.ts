import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { beforeEach, describe, expect, it } from 'vitest';

import { RelatedNotesDialog } from './relatednotes-dialog';
import { AppFacade } from 'src/app/app.facade';
import { SKNote } from '../../resource-classes';

describe('RelatedNotesDialog — note date', () => {
  const note = (name: string, extra: object = {}) =>
    new SKNote({
      name,
      group: 'ActiveCaptain',
      mimeType: 'text/plain',
      properties: {},
      ...extra
    });

  const cardText = () => {
    TestBed.configureTestingModule({
      imports: [RelatedNotesDialog],
      providers: [
        provideNoopAnimations(),
        { provide: MatDialogRef, useValue: { close: (): void => undefined } },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            notes: [
              ['n1', note('Dated', { timestamp: '2026-05-04T10:20:30Z' })],
              ['n2', note('Undated')]
            ],
            relatedBy: 'group'
          }
        },
        { provide: AppFacade, useValue: {} }
      ]
    });
    const fixture = TestBed.createComponent(RelatedNotesDialog);
    fixture.detectChanges();
    const cards = fixture.nativeElement.querySelectorAll(
      'mat-card'
    ) as NodeListOf<HTMLElement>;
    return Array.from(cards, (card) => card.textContent ?? '');
  };

  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  it('shows the date only for a note that has one', () => {
    const [dated, undated] = cardText();

    expect(dated).toContain('Date:');
    expect(dated).toContain('2026-05-04');
    expect(undated).not.toContain('Date:');
  });
});

describe('RelatedNotesDialog — note controls (#1521)', () => {
  const note = (name: string, readOnly: boolean) =>
    new SKNote({
      name,
      mimeType: 'text/plain',
      properties: readOnly ? { readOnly: true } : {}
    });

  // A provider's read-only waypoint lists a user's own note alongside a
  // provider-served read-only note.
  const mount = () => {
    TestBed.configureTestingModule({
      imports: [RelatedNotesDialog],
      providers: [
        provideNoopAnimations(),
        { provide: MatDialogRef, useValue: { close: (): void => undefined } },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            notes: [
              ['mine', note('My note', false)],
              ['served', note('Served note', true)]
            ],
            relatedBy: 'waypoint'
          }
        },
        { provide: AppFacade, useValue: {} }
      ]
    });
    const fixture = TestBed.createComponent(RelatedNotesDialog);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  const buttons = (root: Element, icon: string) =>
    Array.from(root.querySelectorAll('button')).filter(
      (b) => b.querySelector('mat-icon')?.textContent?.trim() === icon
    );

  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  it('always lets the user add a note', () => {
    const [add] = buttons(mount(), 'local_offer');

    expect(add).toBeDefined();
    expect(add.disabled).toBe(false);
  });

  it("follows each note's own readOnly for edit and delete", () => {
    const [mine, served] = Array.from(mount().querySelectorAll('mat-card'));

    expect(buttons(mine, 'edit').map((b) => b.disabled)).toEqual([false]);
    expect(buttons(mine, 'delete').map((b) => b.disabled)).toEqual([false]);
    expect(buttons(served, 'edit')).toHaveLength(0);
    expect(buttons(served, 'delete')).toHaveLength(0);
  });
});
