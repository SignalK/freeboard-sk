import { computed, inject, Injectable, signal } from '@angular/core';
import { ResourceTemplatesService } from './resource-templates.service';
import { WaypointSearch, liveSearch } from './waypoint-search';

/**
 * The Waypoints list's search. Held here rather than in the list so it lasts
 * the session: closing the list to look at the chart and opening it again
 * keeps it. It is never saved, so a reload starts with the full list.
 */
@Injectable({ providedIn: 'root' })
export class WaypointSearchService {
  private templates = inject(ResourceTemplatesService);
  private readonly current = signal<WaypointSearch | null>(null);

  /** The search as it applies to the templates there are now. */
  readonly active = computed(() =>
    liveSearch(this.current(), this.templates.waypointTemplates())
  );

  set(search: WaypointSearch | null) {
    this.current.set(search);
  }

  clear() {
    this.current.set(null);
  }

  /** Drop the template and its field conditions, keeping the distance. */
  removeTemplate() {
    this.current.update((s) =>
      s ? { ...s, templateId: null, criteria: [] } : s
    );
  }

  /** Drop the distance limit, keeping the rest of the search. */
  removeDistance() {
    this.current.update((s) => {
      if (!s) {
        return s;
      }
      const rest = { ...s };
      delete rest.withinMetres;
      return rest;
    });
  }

  /** Drop the condition on one field, keeping the rest of the search. */
  removeCriterion(key: string) {
    this.current.update((s) =>
      s ? { ...s, criteria: s.criteria.filter((c) => c.key !== key) } : s
    );
  }
}
