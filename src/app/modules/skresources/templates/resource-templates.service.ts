import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom, Observable } from 'rxjs';
import { SignalKClient } from 'signalk-client-angular';
import { AppFacade } from 'src/app/app.facade';
import {
  BUILTIN_WAYPOINT_TEMPLATES,
  ResourceTemplate,
  TemplateField,
  findTemplate,
  ignoredRequiredFields,
  mergeTemplates,
  parseTemplateListing
} from './resource-templates';
import { FALLBACK_BASE_UNITS } from './template-units';
import { Formatters } from 'signalk-template-views';
import {
  formatTemplateNumber,
  summaryText,
  viewFormatters
} from './template-display';

const isNotFound = (err: unknown) =>
  (err as { status?: number })?.status === 404;

/**
 * The waypoint templates Freeboard offers: its built-ins merged with any a
 * template provider publishes at `/resources/templates`. With no provider,
 * only the built-ins, and Freeboard behaves as it did before templates.
 */
@Injectable({ providedIn: 'root' })
export class ResourceTemplatesService {
  private app = inject(AppFacade);
  private signalk = inject(SignalKClient);

  /** The built-ins by name, then the provider's templates by name. */
  readonly waypointTemplates = signal<ResourceTemplate[]>(
    mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [])
  );

  /** Unit Preferences category → base unit, the server's custom ones too. */
  readonly baseUnits =
    signal<Readonly<Record<string, string>>>(FALLBACK_BASE_UNITS);

  private inFlight: Promise<void> | null = null;

  /** Overrides already warned about, so a refresh doesn't warn again. */
  private warnedRequired = new Set<string>();

  /** The template a waypoint's `type` names, or undefined for a plain one. */
  waypointTemplate(type: string | undefined): ResourceTemplate | undefined {
    return findTemplate(this.waypointTemplates(), type);
  }

  /** A template number field's value in the user's units, with symbol. */
  readonly formatNumber = (value: number, field: TemplateField): string =>
    formatTemplateNumber(value, field, this.baseUnits(), (v, unit, options) =>
      this.app.formatValueForDisplay(v, unit, options)
    );

  /** Number, date-time and position formatting for template views. */
  readonly viewFormatters: Formatters = viewFormatters({
    baseUnits: () => this.baseUnits(),
    funnel: (v, unit, options) =>
      this.app.formatValueForDisplay(v, unit, options),
    positionFormat: () => this.app.config.units.positionFormat
  });

  /**
   * A templated waypoint's one-line summary for a list row or a popover,
   * e.g. `Marina · Diesel · 2.1m`: the template's name, then its summary
   * view as plain text, or else its summary fields. Empty for a plain
   * waypoint or a built-in template.
   */
  waypointSummary(waypoint: { type?: string }): string {
    const t = this.waypointTemplate(waypoint.type);
    if (!t || t.builtin) {
      return '';
    }
    const summary = summaryText(t, waypoint, this.viewFormatters);
    return summary ? `${t.name} · ${summary}` : t.name;
  }

  /**
   * Fetch the templates and unit categories again. Cheap enough to run each
   * time the waypoint dialog opens, which is how a template made in a
   * template manager shows up without reloading Freeboard.
   */
  refresh(): Promise<void> {
    this.inFlight ??= Promise.allSettled([
      this.fetchTemplates(),
      this.fetchBaseUnits()
    ]).then(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async fetchTemplates() {
    try {
      const listing = await firstValueFrom(
        this.signalk.api.get(
          this.app.skApiVersion,
          '/resources/templates?resourceType=waypoints'
        ) as Observable<unknown>
      );
      const provided = parseTemplateListing(listing, 'waypoints');
      this.warnIgnoredRequired(provided);
      this.waypointTemplates.set(
        mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, provided)
      );
    } catch (err) {
      if (isNotFound(err)) {
        // No template provider installed.
        this.waypointTemplates.set(
          mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [])
        );
      } else {
        // A transient failure keeps the last good set.
        this.app.debug('[ResourceTemplates] Could not load templates:', err);
      }
    }
  }

  /**
   * An override of a built-in may not require a field (it would block
   * saving the waypoints shown under it), so Freeboard treats its required
   * fields as optional. Recoverable: said once per template.
   */
  private warnIgnoredRequired(provided: readonly ResourceTemplate[]) {
    for (const t of provided) {
      const fields = ignoredRequiredFields(t);
      if (fields.length && !this.warnedRequired.has(t.id)) {
        this.warnedRequired.add(t.id);
        console.warn(
          `[ResourceTemplates] Template "${t.resourceType}:${t.id}" ` +
            `overrides a built-in waypoint type, so its required fields ` +
            `(${fields.join(', ')}) are treated as optional.`
        );
      }
    }
  }

  private async fetchBaseUnits() {
    try {
      const res = (await firstValueFrom(
        this.signalk.get(
          '/signalk/v1/unitpreferences/categories'
        ) as Observable<{ categoryToBaseUnit?: unknown }>
      )) ?? { categoryToBaseUnit: undefined };
      const map = res.categoryToBaseUnit;
      if (map && typeof map === 'object' && !Array.isArray(map)) {
        const units: Record<string, string> = { ...FALLBACK_BASE_UNITS };
        for (const [k, v] of Object.entries(map)) {
          if (typeof v === 'string') units[k] = v;
        }
        this.baseUnits.set(units);
      }
    } catch {
      // A server without Unit Preferences: the fallback list stands.
    }
  }
}
