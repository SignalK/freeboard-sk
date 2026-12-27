import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ImageSource from 'ol/source/Image';
import { RadarComponent } from './layer-radar.component';
import { RadarRenderService } from './radar-render.service';
import { MapComponent } from '../map.component';

// The spoke stream tells the radar provider that someone is watching, and the
// provider may let an unwatched radar stand down. So the stream must follow the
// page's visibility, not just the overlay's on/off state: a backgrounded tab
// would otherwise keep the radar transmitting all night.
describe('RadarComponent spoke stream', () => {
  let hidden = false;
  const render = {
    connect: vi.fn(),
    startRadar: vi.fn(),
    disconnect: vi.fn()
  };
  const map = { addLayer: vi.fn(), removeLayer: vi.fn(), render: vi.fn() };

  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  const setHidden = (value: boolean) => {
    hidden = value;
    document.dispatchEvent(new Event('visibilitychange'));
  };

  beforeEach(async () => {
    hidden = false;
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => hidden
    });
    render.connect.mockReset().mockResolvedValue({ id: 'nav1034A' });
    render.startRadar
      .mockReset()
      .mockImplementation((_radar, _state, setSource) =>
        setSource(new ImageSource({}))
      );
    render.disconnect.mockReset();
    map.addLayer.mockReset();
    map.removeLayer.mockReset();
    map.render.mockReset();

    await TestBed.configureTestingModule({
      declarations: [RadarComponent],
      providers: [
        { provide: MapComponent, useValue: { getMap: () => map } },
        { provide: RadarRenderService, useValue: render }
      ]
    }).compileComponents();
  });

  afterEach(() => {
    Reflect.deleteProperty(document, 'hidden');
  });

  it('opens the stream when the overlay comes up on a visible page', async () => {
    const fixture = TestBed.createComponent(RadarComponent);
    fixture.detectChanges();
    await flush();

    expect(render.connect).toHaveBeenCalledTimes(1);
    expect(render.startRadar).toHaveBeenCalledTimes(1);
  });

  it('does not open the stream while the page is hidden', async () => {
    hidden = true;
    const fixture = TestBed.createComponent(RadarComponent);
    fixture.detectChanges();
    await flush();

    expect(render.connect).not.toHaveBeenCalled();
  });

  it('closes the stream when the page is hidden and reopens it when shown', async () => {
    const fixture = TestBed.createComponent(RadarComponent);
    fixture.detectChanges();
    await flush();

    setHidden(true);
    expect(render.disconnect).toHaveBeenCalledTimes(1);

    setHidden(false);
    await flush();
    expect(render.connect).toHaveBeenCalledTimes(2);
    expect(render.startRadar).toHaveBeenCalledTimes(2);
  });

  it('moves the stream to another radar when one is selected', async () => {
    const fixture = TestBed.createComponent(RadarComponent);
    fixture.componentRef.setInput('radarId', 'nav1034A');
    fixture.detectChanges();
    await flush();
    expect(render.connect).toHaveBeenCalledTimes(1);

    fixture.componentRef.setInput('radarId', 'nav1034B');
    fixture.detectChanges();
    await flush();

    expect(render.disconnect).toHaveBeenCalledTimes(1);
    expect(render.connect).toHaveBeenCalledTimes(2);
    expect(render.startRadar).toHaveBeenCalledTimes(2);
  });

  it('leaves the stream closed when a radar is selected on a hidden page', async () => {
    const fixture = TestBed.createComponent(RadarComponent);
    fixture.componentRef.setInput('radarId', 'nav1034A');
    fixture.detectChanges();
    await flush();
    setHidden(true);

    fixture.componentRef.setInput('radarId', 'nav1034B');
    fixture.detectChanges();
    await flush();

    expect(render.connect).toHaveBeenCalledTimes(1);
  });

  // A boat in its berth may hold the same heading for a long time, and the
  // picture would stay turned by that heading until it changed.
  it('hands over the heading and position the overlay comes up with', async () => {
    const fixture = TestBed.createComponent(RadarComponent);
    fixture.componentRef.setInput('heading', Math.PI / 2);
    fixture.componentRef.setInput('position', [177.1, -17.8]);
    fixture.detectChanges();
    await flush();

    const state = render.startRadar.mock.calls[0]![1];
    expect(state.value.heading).toBeCloseTo(90);
    expect(state.value.location).toEqual([177.1, -17.8]);
  });

  it('closes the stream when the overlay is turned off', async () => {
    const fixture = TestBed.createComponent(RadarComponent);
    fixture.detectChanges();
    await flush();

    fixture.destroy();
    expect(render.disconnect).toHaveBeenCalledTimes(1);
    expect(map.removeLayer).toHaveBeenCalledTimes(1);
  });
});
