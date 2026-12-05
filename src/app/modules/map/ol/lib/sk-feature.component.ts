/** Freeboard Feature Layer Base Component
 * Abstract class for Freeboard Feature layers
 **/

import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges
} from '@angular/core';
import { Layer } from 'ol/layer';
import { Feature } from 'ol';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { Style, Fill, Text } from 'ol/style';
import ImageStyle from 'ol/style/Image';
import { MapComponent } from './map.component';
import { Extent } from './models';
import { AsyncSubject } from 'rxjs';
import { LightTheme, DarkTheme } from './themes';
import {
  LabelPlacement,
  labelOffsetY,
  whenImageLoaded
} from './resources/label-offset';

@Component({
  selector: 'ol-map > fb-feature-layer',
  template: '<ng-content></ng-content>',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class FBFeatureLayerComponent implements OnInit, OnDestroy, OnChanges {
  protected layer?: Layer;
  // Created in ngOnInit; the first ngOnChanges runs before it.
  public source?: VectorSource;
  protected theme = LightTheme;
  protected labelPrefixes: string[] = [];
  /** Provider icons this layer is waiting on to place their labels. */
  private labelImages?: WeakSet<ImageStyle>;

  /**
   * This event is triggered after the layer is initialized
   * Use this to have access to the layer and some helper functions
   */
  @Output() layerReady: AsyncSubject<Layer> = new AsyncSubject(); // AsyncSubject will only store the last value, and only publish it when the sequence is completed

  @Input() darkMode = false;
  @Input() labelMinZoom = 10;
  @Input() mapZoom = 10;
  @Input() opacity?: number;
  @Input() visible?: boolean;
  @Input() extent?: Extent;
  @Input() zIndex?: number;
  @Input() minResolution?: number;
  @Input() maxResolution?: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  @Input() layerProperties?: Record<string, any>;

  constructor(
    protected mapComponent: MapComponent,
    protected changeDetectorRef: ChangeDetectorRef
  ) {
    this.changeDetectorRef.detach();
  }

  ngOnInit() {
    this.source = new VectorSource();
    this.layer = new VectorLayer(
      Object.assign(this, { ...this.layerProperties })
    );

    this.theme = this.darkMode ? DarkTheme : LightTheme;

    const map = this.mapComponent.getMap();
    if (this.layer && map) {
      map.addLayer(this.layer);
      map.render();
      this.layerReady.next(this.layer);
      this.layerReady.complete();
    }
  }

  ngOnChanges(changes: SimpleChanges) {
    if (this.layer) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const properties: { [index: string]: any } = {};
      for (const key in changes) {
        if (key === 'layerProperties') {
          Object.assign(properties, changes[key].currentValue);
        } else {
          [
            'opacity',
            'visible',
            'extent',
            'zIndex',
            'minResolution',
            'maxResolution'
          ].includes(key);
          properties[key] = changes[key].currentValue;
        }
      }
      this.layer.setProperties(properties, false);

      this.handleAttributeChanges(changes);
    }
  }

  ngOnDestroy() {
    const map = this.mapComponent.getMap();
    if (this.layer && map) {
      map.removeLayer(this.layer);
      map.render();
    }
    // also when the map went first (a closing split view): marks the layer
    // destroyed for callbacks still pending
    this.layer = undefined;
  }

  protected handleAttributeChanges(changes: SimpleChanges) {
    if ('darkMode' in changes) {
      this.theme = changes['darkMode'].currentValue ? DarkTheme : LightTheme;
      this.onDarkMode(changes['darkMode'].currentValue);
    } else if (
      'labelMinZoom' in changes &&
      typeof this.mapZoom !== 'undefined'
    ) {
      this.onLabelMinZoomSet(changes['labelMinZoom'].currentValue);
    } else if (
      'mapZoom' in changes &&
      typeof this.labelMinZoom !== 'undefined'
    ) {
      const change = changes['mapZoom'];
      if (
        (change.currentValue >= this.labelMinZoom &&
          change.previousValue < this.labelMinZoom) ||
        (change.currentValue < this.labelMinZoom &&
          change.previousValue >= this.labelMinZoom)
      ) {
        this.onLabelZoomThreshold(change.currentValue >= this.labelMinZoom);
      }
    }
  }

  /** Called when dark mode is set / cleared.
   * @override
   * @param isSet true when dark mode is set
   */
  onDarkMode(_isSet: boolean) {
    this.updateLabels();
  }

  /** Called when label zoom threshold is set.
   * @override
   * @param value new threshold value
   */
  onLabelMinZoomSet(_value: number) {
    this.updateLabels();
  }

  /** Called when label zoom threshold crossed.
   * @override
   * @param entered true when transition is from below to above threshold
   */
  onLabelZoomThreshold(_entered: boolean) {
    this.updateLabels();
  }

  /** update the labels of features with an id that contains
   * one of the values in this.match.
   */
  updateLabels() {
    if (!this.source) {
      return;
    }
    this.source.getFeatures().forEach((f: Feature) => {
      const id = f.getId() as string;
      if (this.labelPrefixes.some((i: string) => id.includes(i))) {
        const s: Style = f.getStyle() as Style;
        f.setStyle(this.setTextLabel(s, f.get('name')));
      }
    });
  }

  /**
   * The label `offsetY` for a marker drawn with `image`. A symbol provider's
   * icon can be any size, so its label is placed clear of the icon once its
   * size is known, and `onLabelImageLoaded()` then restyles the layer; until
   * then, and for Freeboard's own artwork, the label keeps `fixed`, the offset
   * laid out for the built-in icon.
   * @param rotates the icon turns with its feature: see labelOffsetY()
   */
  protected labelOffsetFor(
    image: ImageStyle | null | undefined,
    isProviderSymbol: boolean,
    placement: LabelPlacement,
    fixed: number,
    rotates = false
  ): number {
    if (!image || !isProviderSymbol) {
      return fixed;
    }
    const offset = labelOffsetY(image, placement, rotates);
    if (offset === null) {
      this.labelImages ??= new WeakSet();
      whenImageLoaded(image, this.labelImages, () => {
        // a layer destroyed while the image loaded has nothing to restyle
        if (this.layer) {
          this.onLabelImageLoaded();
        }
      });
      return fixed;
    }
    return offset;
  }

  /** Called when a provider icon's size becomes known, to re-place labels.
   * @override
   */
  protected onLabelImageLoaded() {
    // overridable
  }

  /**
   * Re-place the label of each feature drawn with a provider icon whose size is
   * now known. The styles are updated in place: rebuilding the features would
   * drop one being edited (OL Modify holds the feature itself).
   * @param styleOf the feature's style that holds its icon and label
   */
  protected refitLabels(
    placement: LabelPlacement,
    isProviderSymbol: (image: ImageStyle) => boolean,
    styleOf: (f: Feature) => Style | undefined = (f) =>
      f.getStyle() as Style | undefined
  ) {
    if (!this.source) {
      return;
    }
    for (const f of this.source.getFeatures()) {
      const style = styleOf(f);
      const image = style?.getImage?.();
      const text = style?.getText?.();
      if (image && text && isProviderSymbol(image)) {
        const offset = labelOffsetY(image, placement);
        if (offset !== null) {
          text.setOffsetY(offset);
        }
      }
    }
    this.source.changed();
  }

  /** return a Style with supplied label text
   * @param style openlayers Style containing text
   * @param text string containing
   */
  setTextLabel(style: Style, text: string): Style {
    let ts: Text | null | undefined;
    if (!style || typeof style === 'function') {
      return style;
    } else if (Array.isArray(style)) {
      if (style.length !== 0) {
        ts = style[0].getText();
      }
    } else {
      ts = style.getText();
    }
    if (ts) {
      ts.setText(Math.abs(this.mapZoom) >= this.labelMinZoom ? text : '');
      ts.setFill(new Fill({ color: this.theme.labelText.color }));
      if (Array.isArray(style)) {
        style[0].setText(ts);
      } else {
        style.setText(ts);
      }
    }
    return style;
  }

  /** return a Style containing an image rotated to the supplied value
   * @param style openlayers Style containing an image
   * @param value angle in radians to rotate the image
   */
  setRotation(style: Style, value: number): Style {
    if (!style || typeof style === 'function') {
      return style;
    }
    const im = style.getImage();
    if (im) {
      im.setRotation(value ?? 0);
      // Ensure orientation markers (incl. external symbol overrides, which are
      // built with rotateWithView=false) rotate with the map view like built-ins.
      im.setRotateWithView(true);
      style.setImage(im);
    }
    return style;
  }
}
