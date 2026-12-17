import { Provider } from '@angular/core';
import {
  MAT_TOOLTIP_DEFAULT_OPTIONS,
  MatTooltipDefaultOptions
} from '@angular/material/tooltip';

/**
 * Material only treats iOS and Android as touch platforms unless it is told to
 * ask the browser. A touch-only screen on Linux or Windows (a kiosk) then shows
 * tooltips on the compatibility `mouseenter` of a tap, and a tooltip not yet
 * positioned sits in the top-left corner and swallows that tap's click.
 * With hover detection such a screen gets the tablet behaviour: long press.
 * The delays repeat Material's own defaults, which a provided value replaces.
 */
export const TOOLTIP_DEFAULTS: MatTooltipDefaultOptions = {
  showDelay: 0,
  hideDelay: 0,
  touchendHideDelay: 1500,
  detectHoverCapability: true
};

export const provideTooltipDefaults = (): Provider => ({
  provide: MAT_TOOLTIP_DEFAULT_OPTIONS,
  useValue: TOOLTIP_DEFAULTS
});
