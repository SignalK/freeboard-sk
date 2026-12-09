import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { AppFacade } from 'src/app/app.facade';
import { S101PopoverComponent } from './s101-popover.component';
import type { S101Details } from '../ol/lib/charts/s101-details';

const details: S101Details = {
  code: 'Wreck',
  attrs: [
    { code: 'valueOfSounding', value: '3.4', children: [] },
    { code: 'valueOfNominalRange', value: '6', children: [] },
    { code: 'categoryOfWreck', value: '2', children: [] }
  ],
  information: [],
  names: {
    types: { Wreck: 'Wreck' },
    attributes: {
      valueOfSounding: 'Value of Sounding',
      categoryOfWreck: 'Category of Wreck'
    },
    values: { categoryOfWreck: { '2': 'Dangerous Wreck' } }
  }
};

describe('S101PopoverComponent', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('shows the type, depths in the user unit and listed values', () => {
    TestBed.configureTestingModule({
      imports: [S101PopoverComponent],
      providers: [
        {
          provide: AppFacade,
          useValue: {
            formatValueForDisplay: (v: number, unit: string) => `${v} ${unit}!`
          }
        }
      ]
    });
    const fixture = TestBed.createComponent(S101PopoverComponent);
    fixture.componentRef.setInput('details', details);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent?.replace(
      /\s+/g,
      ' '
    );
    expect(text).toContain('Wreck');
    expect(text).toContain('Value of Sounding: 3.4 m!');
    expect(text).toContain('valueOfNominalRange: 6 NM');
    expect(text).toContain('Category of Wreck: Dangerous Wreck');
  });
});
