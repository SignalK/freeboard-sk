import { Component, Directive, ElementRef, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef
} from '@angular/material/dialog';

export interface ImageZoomData {
  src: string;
  alt: string;
}

/** An image shown as large as the screen allows, never beyond its own size. */
@Component({
  selector: 'fb-image-zoom-dialog',
  imports: [MatButtonModule, MatIconModule, MatDialogModule],
  template: `
    <button
      mat-icon-button
      class="close"
      aria-label="Close"
      (click)="dialogRef.close()"
    >
      <mat-icon>close</mat-icon>
    </button>
    <img [src]="data.src" [alt]="data.alt" (click)="dialogRef.close()" />
  `,
  styles: [
    `
      :host {
        display: block;
        position: relative;
        padding: 8px;
      }

      img {
        display: block;
        max-width: calc(95vw - 16px);
        max-height: calc(95vh - 16px);
        object-fit: contain;
      }

      .close {
        position: absolute;
        top: 12px;
        right: 12px;
        color: #fff;
        background-color: rgba(0, 0, 0, 0.45);
      }
    `
  ]
})
export class ImageZoomDialog {
  protected dialogRef = inject(MatDialogRef<ImageZoomDialog>);
  protected data = inject<ImageZoomData>(MAT_DIALOG_DATA);
}

/**
 * Tapping an image inside the host opens it enlarged. Resource details scale
 * an image down to fit a narrow panel, which can leave its detail unreadable,
 * and the app's viewport blocks pinch-zoom. An image inside a link keeps the
 * link's behaviour.
 */
@Directive({
  selector: '[fbImageZoom]',
  host: { '(click)': 'onClick($event)' }
})
export class ImageZoomDirective {
  private dialog = inject(MatDialog);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected onClick(event: MouseEvent) {
    const img = event.target;
    if (!(img instanceof HTMLImageElement)) {
      return;
    }
    // Only a link in the content itself: one around the whole host is layout.
    const link = img.closest('a');
    if (link && this.host.nativeElement.contains(link)) {
      return;
    }
    const src = img.currentSrc || img.src;
    if (!src) {
      return;
    }
    // A link wrapping the host must not navigate away under the dialog.
    event.preventDefault();
    event.stopPropagation();
    this.dialog.open(ImageZoomDialog, {
      data: { src, alt: img.alt } satisfies ImageZoomData,
      ariaLabel: img.alt || 'Enlarged image',
      maxWidth: '95vw',
      maxHeight: '95vh',
      autoFocus: false
    });
  }
}
