import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  Input,
  SimpleChanges
} from '@angular/core';
import { Feature } from 'ol';
import { Style, RegularShape, Stroke, Fill, Text } from 'ol/style';
import { Point } from 'ol/geom';
import { fromLonLat } from 'ol/proj';
import { MapComponent } from '../map.component';
import { FBFeatureLayerComponent } from '../sk-feature.component';
import { FBNotes, NoteResource } from 'src/app/types';
import { MapImageRegistry } from '../map-image-registry.service';
import { SKNote } from 'src/app/modules/skresources';

// ** Freeboard resource collection format **
@Component({
  selector: 'ol-map > fb-notes',
  template: '<ng-content></ng-content>',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class FreeboardNoteLayerComponent extends FBFeatureLayerComponent {
  @Input() notes: FBNotes = [];

  constructor(
    protected override mapComponent: MapComponent,
    protected override changeDetectorRef: ChangeDetectorRef,
    protected mapImages: MapImageRegistry
  ) {
    super(mapComponent, changeDetectorRef);
  }

  override ngOnInit() {
    super.ngOnInit();
    this.labelPrefixes = ['note'];
    this.parseFBNotes(this.notes);
  }

  override ngOnChanges(changes: SimpleChanges) {
    super.ngOnChanges(changes);
    if (this.source && 'notes' in changes) {
      this.source.clear();
      this.parseFBNotes(changes['notes'].currentValue);
    }
  }

  /** A note's label offset is fixed in its style: rebuild them. */
  protected override onLabelImageLoaded() {
    this.source?.clear();
    this.parseFBNotes(this.notes);
  }

  parseFBNotes(notes: FBNotes = this.notes) {
    const fa: Feature[] = [];
    for (const n of notes) {
      if (!n[1].position) {
        continue;
      }
      const f = new Feature({
        geometry: new Point(
          fromLonLat([n[1].position.longitude, n[1].position.latitude])
        ),
        name: n[1].name
      });
      f.setId('note.' + n[0]);
      f.set(
        'icon',
        n[1].properties?.skIcon ? `${n[1].properties?.skIcon}` : 'local_offer'
      );
      f.setStyle(this.buildStyle(n[1]).clone());
      fa.push(f);
    }
    this.source?.addFeatures(fa);
  }

  // build note feature style
  buildStyle(note: SKNote | NoteResource): Style {
    const icon = this.mapImages.getSymbol(note.properties?.skIcon ?? 'default');
    if (icon) {
      return new Style({
        image: icon,
        text: new Text({
          text: '',
          offsetX: 0,
          offsetY: this.labelOffsetFor(
            icon,
            this.mapImages.isProviderSymbol(icon),
            'above',
            -12
          )
        })
      });
    } else {
      return new Style({
        image: new RegularShape({
          points: 4,
          radius: 10,
          fill: new Fill({ color: 'gold' }),
          stroke: new Stroke({
            color: 'black',
            width: 1
          }),
          rotation: (Math.PI / 180) * 45
        })
      });
    }
  }
}
