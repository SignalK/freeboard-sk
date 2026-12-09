import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output
} from '@angular/core';
import { PopoverComponent } from './popover.component';
import { AppFacade } from 'src/app/app.facade';
import {
  detailSections,
  typeName,
  type S101Details
} from '../ol/lib/charts/s101-details';

// S-101 attributes in metres, shown in the user's units.
const DEPTH_ATTRIBUTES = new Set([
  'valueOfSounding',
  'depthRangeMinimumValue',
  'depthRangeMaximumValue',
  'valueOfDepthContour',
  'surroundingDepth'
]);
const LENGTH_ATTRIBUTES = new Set([
  'height',
  'elevation',
  'verticalLength',
  'verticalClearanceValue',
  'horizontalClearanceValue',
  'horizontalLength',
  'horizontalWidth'
]);

@Component({
  selector: 's101-popover',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PopoverComponent],
  template: `
    <ap-popover
      [title]="title()"
      [canClose]="canClose()"
      (closed)="closed.emit()"
    >
      @let shown = view();
      @for (row of shown.rows; track $index) {
        <div style="display:flex; padding: 2px 0;">
          <div style="font-weight:bold; min-width: 100px;">
            {{ row.label }}:
          </div>
          <div style="flex: 1 1 auto; text-align: right;">{{ row.value }}</div>
        </div>
      }
      @for (section of shown.sections; track $index) {
        <div style="font-weight:bold; padding: 6px 0 2px 0;">
          {{ section.title }}
        </div>
        @for (row of section.rows; track $index) {
          <div style="display:flex; padding: 2px 0;">
            <div style="min-width: 100px;">{{ row.label }}:</div>
            <div style="flex: 1 1 auto; text-align: right;">
              {{ row.value }}
            </div>
          </div>
        }
      }
      @if (shown.rows.length === 0 && shown.sections.length === 0) {
        <div style="color: #888;">No details available</div>
      }
      <!-- extension actions for this feature (plotterext actions) -->
      <ng-content></ng-content>
    </ap-popover>
  `
})
export class S101PopoverComponent {
  details = input<S101Details>();
  canClose = input<boolean>();
  closed = output<void>();

  private app = inject(AppFacade);

  protected title = computed(() => {
    const details = this.details();
    return details ? typeName(details) : 'Chart Feature';
  });

  protected view = computed(() => {
    const details = this.details();
    return details
      ? detailSections(details, (code, value) => this.formatValue(code, value))
      : { rows: [], sections: [] };
  });

  private formatValue(code: string, value: string): string {
    const n = Number(value);
    if (value === '' || isNaN(n)) {
      return value;
    }
    if (DEPTH_ATTRIBUTES.has(code)) {
      return this.app.formatValueForDisplay(n, 'm', { category: 'depth' });
    }
    if (LENGTH_ATTRIBUTES.has(code)) {
      return this.app.formatValueForDisplay(n, 'm', { category: 'length' });
    }
    if (code === 'valueOfNominalRange') {
      return `${n} NM`;
    }
    if (code === 'signalPeriod') {
      return `${n} s`;
    }
    return value;
  }
}
