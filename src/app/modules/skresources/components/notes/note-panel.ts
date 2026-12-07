import {
  Component,
  effect,
  inject,
  input,
  linkedSignal,
  output
} from '@angular/core';
import { CoordsPipe } from 'src/app/lib/pipes';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';

import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';

import { RemarkModule } from 'ngx-remark';
import { ImageZoomDirective } from 'src/app/lib/components/image-zoom';
import { markdownProcessor } from '../../../../lib/markdown';
import { AddTargetPipe } from './safe.pipe';

import { AppFacade } from 'src/app/app.facade';
import { AppIconDef, getResourceIcon } from 'src/app/modules/icons';
import { SKNote } from '../../resource-classes';
import { MatDivider } from '@angular/material/divider';
import { CourseService } from 'src/app/modules/course';
import { SKResourceService } from '../../resources.service';
import { Position } from 'src/app/types';

@Component({
  selector: 'note-panel',
  imports: [
    MatCardModule,
    MatButtonModule,
    MatIconModule,
    MatTooltipModule,
    MatDivider,
    CoordsPipe,
    AddTargetPipe,
    RemarkModule,
    ImageZoomDirective
  ],
  templateUrl: `note-panel.html`,
  styleUrls: ['notes.css']
})
export class NotePanel {
  protected readonly mdProcessor = markdownProcessor;
  note = input<SKNote>(new SKNote());
  id = input<string>('');
  interacting = input<boolean>(false);

  protected _note = linkedSignal(() => this.note());

  edit = output<string>();
  move = output<string>();
  panTo = output<{
    center: Position;
    zoomLevel: number;
  }>();

  protected icon: AppIconDef = {};
  protected app = inject(AppFacade);
  private course = inject(CourseService);
  private skres = inject(SKResourceService);

  constructor() {
    effect(() => {
      this.note();
      this.init(this.note());
    });
  }

  init(n: SKNote) {
    if (!n) {
      return;
    }
    n.properties = n.properties ?? {};
    n.description = n.description ?? '';
    this._note.set(n);
    this.icon = getResourceIcon('notes', this._note());
  }

  onEdit() {
    this.edit.emit(this.id());
  }

  /** Move needs the feature the map tap loaded: none when the panel was
   * opened from a list. A method: the draw collection it checks isn't a
   * signal. */
  protected canMove(): boolean {
    return this.skres.canMoveNote(this.id());
  }

  onMove() {
    this.move.emit(this.id());
  }

  onDelete() {
    this.skres.deleteNote(this.id());
  }

  onGoto() {
    const position = this._note().position;
    if (position) {
      this.course.setDestination(position);
    }
  }

  onPanTo() {
    const position = this._note().position;
    if (position) {
      // The least zoom that shows the place: a pane further in keeps its zoom.
      const zoomTo = this.app.config.resources.notes.minZoom;
      this.panTo.emit({
        center: [position.longitude, position.latitude],
        zoomLevel: zoomTo
      });
    }
  }

  openNoteUrl() {
    window.open(this.note().url, '_notes');
  }
}
