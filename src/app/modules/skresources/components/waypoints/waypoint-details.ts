import { Component, computed, inject, input } from '@angular/core';
import { RemarkModule } from 'ngx-remark';
import { ImageZoomDirective } from 'src/app/lib/components/image-zoom';

import { markdownProcessor } from 'src/app/lib/markdown';
import { SKWaypoint } from '../../resource-classes';
import { ResourceTemplatesService } from '../../templates/resource-templates.service';
import {
  DetailView,
  detailFields,
  detailView
} from '../../templates/template-display';

/**
 * A waypoint's details as the info panel and the Waypoint Details dialog
 * show them: the name, the description, and the template's detail view or
 * its fields, then the source (#3407 §1.7).
 */
@Component({
  selector: 'waypoint-details',
  imports: [RemarkModule, ImageZoomDirective],
  templateUrl: 'waypoint-details.html',
  styles: [
    `
      :host {
        display: block;
      }

      .wpt-name {
        font-weight: bold;
        font-size: larger;
        padding-top: 15px;
        padding-bottom: 5px;
      }

      .wpt-template-fields {
        display: grid;
        grid-template-columns: auto 1fr;
        gap: 2px 10px;
        font-size: 10pt;
        padding-bottom: 8px;
      }

      .wpt-field-title {
        font-weight: bold;
      }

      .wpt-field-value {
        overflow-wrap: anywhere;
      }

      .wpt-source {
        font-style: italic;
      }

      .wpt-description {
        display: block;
        padding-bottom: 8px;
      }

      .wpt-view {
        display: block;
        font-size: 10pt;
        padding-bottom: 8px;
      }

      .wpt-view ::ng-deep table {
        border-collapse: collapse;
      }

      .wpt-view ::ng-deep th,
      .wpt-view ::ng-deep td {
        padding: 1px 10px 1px 0;
        text-align: left;
        vertical-align: top;
        overflow-wrap: anywhere;
      }

      /* A wide image in a view or description scales to fit, as in Note
         Details (#462), rather than widening the panel or the dialog. */
      .wpt-view ::ng-deep img,
      .wpt-view ::ng-deep svg,
      .wpt-description ::ng-deep img,
      .wpt-description ::ng-deep svg {
        max-width: 100%;
        height: auto;
      }

      .wpt-view ::ng-deep th:empty {
        padding: 0;
      }
    `
  ]
})
export class WaypointDetails {
  protected readonly mdProcessor = markdownProcessor;
  waypoint = input<SKWaypoint>(new SKWaypoint());

  private templates = inject(ResourceTemplatesService);
  /** The waypoint's template, unless it is one of Freeboard's built-ins,
   * which display as they always have. */
  protected template = computed(() => {
    const t = this.templates.waypointTemplate(this.waypoint().type);
    return t && !t.builtin ? t : undefined;
  });
  /** A method, not a computed: the values follow the unit settings, which
   * are not a signal, so they are formatted again on each check. */
  protected fields() {
    const t = this.template();
    return t
      ? detailFields(t, this.waypoint(), this.templates.viewFormatters)
      : [];
  }
  /** The template's detail view, or null for the field list. A method for
   * the same reason as fields(). */
  protected detail(): DetailView | null {
    const t = this.template();
    return t
      ? detailView(t, this.waypoint(), this.templates.viewFormatters)
      : null;
  }
  /** The waypoint's description, shown first unless the detail view places
   * it. Nothing when it is blank. */
  protected description(view: DetailView | null): string {
    const text = this.waypoint().description ?? '';
    return view?.placesDescription || !text.trim() ? '' : text;
  }
}
