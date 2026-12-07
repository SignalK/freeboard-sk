import { describe, expect, it, vi } from 'vitest';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { ImageZoomDialog, ImageZoomDirective } from './image-zoom';

@Component({
  imports: [ImageZoomDirective],
  template: `
    <div fbImageZoom>
      <p id="text">Some text</p>
      <img id="plain" src="https://example.com/a.png" alt="Anchorage" />
      <a href="#"><img id="linked" src="https://example.com/b.png" alt="" /></a>
    </div>
    <a href="#">
      <div fbImageZoom>
        <img id="outer" src="https://example.com/c.png" alt="" />
      </div>
    </a>
  `
})
class HostComponent {}

function render() {
  const open = vi.fn();
  TestBed.configureTestingModule({
    imports: [HostComponent],
    providers: [{ provide: MatDialog, useValue: { open } }]
  });
  const fixture = TestBed.createComponent(HostComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const tap = (id: string) =>
    el
      .querySelector<HTMLElement>(`#${id}`)!
      .dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true })
      );
  return { open, tap };
}

describe('ImageZoomDirective', () => {
  it('opens a tapped image enlarged', () => {
    const { open, tap } = render();
    tap('plain');
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0]).toBe(ImageZoomDialog);
    expect(open.mock.calls[0][1].data).toEqual({
      src: 'https://example.com/a.png',
      alt: 'Anchorage'
    });
    expect(open.mock.calls[0][1].ariaLabel).toBe('Anchorage');
  });

  it('names the dialog even when the image has no alt text', () => {
    const { open, tap } = render();
    tap('outer');
    expect(open.mock.calls[0][1].ariaLabel).toBe('Enlarged image');
  });

  it('ignores a tap on anything but an image', () => {
    const { open, tap } = render();
    tap('text');
    expect(open).not.toHaveBeenCalled();
  });

  it('leaves an image inside a link to the link', () => {
    const { open, tap } = render();
    tap('linked');
    expect(open).not.toHaveBeenCalled();
  });
});

describe('ImageZoomDirective inside a link', () => {
  it('still enlarges an image when the link wraps the whole host, without following it', () => {
    const { open, tap } = render();
    const notCancelled = tap('outer');
    expect(open).toHaveBeenCalledTimes(1);
    expect(notCancelled).toBe(false);
  });

  it('lets a link inside the content navigate', () => {
    const { tap } = render();
    expect(tap('linked')).toBe(true);
  });
});
