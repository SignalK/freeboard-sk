import { describe, expect, it } from 'vitest';
import {
  arrangeToolbar,
  mergeToolbarOrder,
  RIGHT_TOOLBAR_BUTTONS
} from './toolbar-arrangement';

const items = (...ids: string[]) => ids.map((id) => ({ id }));
const ids = (list: Array<{ id: string }>) => list.map((i) => i.id);

describe('arrangeToolbar', () => {
  it('keeps the built-in order when nothing was arranged', () => {
    expect(ids(arrangeToolbar(items('a', 'b', 'c'), []))).toEqual([
      'a',
      'b',
      'c'
    ]);
  });

  it('puts the listed items in the listed order', () => {
    expect(ids(arrangeToolbar(items('a', 'b', 'c'), ['c', 'a', 'b']))).toEqual([
      'c',
      'a',
      'b'
    ]);
  });

  it('leaves an item that was not listed in its place', () => {
    // the Web Audio warning comes and goes, and is never listed
    expect(
      ids(arrangeToolbar(items('a', 'audio', 'b', 'c'), ['c', 'b', 'a']))
    ).toEqual(['c', 'audio', 'b', 'a']);
  });

  it('shows a new extension button where it would be by default', () => {
    expect(
      ids(arrangeToolbar(items('a', 'b', 'ext:new/x'), ['b', 'a']))
    ).toEqual(['b', 'a', 'ext:new/x']);
  });

  it('ignores listed ids that are not on the toolbar now', () => {
    expect(
      ids(arrangeToolbar(items('a', 'b'), ['gone', 'b', 'radar', 'a']))
    ).toEqual(['b', 'a']);
  });
});

describe('mergeToolbarOrder', () => {
  it('saves the listed order when every saved id is listed', () => {
    expect(mergeToolbarOrder(['a', 'b', 'c'], ['c', 'a', 'b'])).toEqual([
      'c',
      'a',
      'b'
    ]);
  });

  it('keeps a hidden button after the button it followed', () => {
    // ext:x is hidden now; the user moves c to the top
    expect(
      mergeToolbarOrder(['a', 'ext:x', 'b', 'c'], ['c', 'a', 'b'])
    ).toEqual(['c', 'a', 'ext:x', 'b']);
  });

  it('keeps a hidden button first when it was first', () => {
    expect(mergeToolbarOrder(['ext:x', 'a', 'b'], ['b', 'a'])).toEqual([
      'ext:x',
      'b',
      'a'
    ]);
  });

  it('returns the hidden button to its saved place once it shows again', () => {
    const saved = mergeToolbarOrder(['a', 'ext:x', 'b', 'c'], ['c', 'a', 'b']);
    expect(
      arrangeToolbar(
        [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'ext:x' }],
        saved
      ).map((i) => i.id)
    ).toEqual(['c', 'a', 'ext:x', 'b']);
  });
});

describe('RIGHT_TOOLBAR_BUTTONS', () => {
  it('names each button once, without the Web Audio warning', () => {
    const list = ids([...RIGHT_TOOLBAR_BUTTONS]);
    expect(new Set(list).size).toBe(list.length);
    expect(list).not.toContain('audio');
  });
});
