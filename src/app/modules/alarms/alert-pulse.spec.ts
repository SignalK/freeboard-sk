import { describe, expect, it } from 'vitest';
import { alarmsPulseKey } from './alert-pulse';

const alert = (
  id: string,
  createdAt: number,
  acknowledged = false
): [string, { id: string; createdAt: number; acknowledged: boolean }] => [
  `notifications.${id}`,
  { id, createdAt, acknowledged }
];

describe('alarmsPulseKey', () => {
  it('is undefined without alerts', () => {
    expect(alarmsPulseKey([])).toBeUndefined();
  });

  it('is undefined while every alert is acknowledged', () => {
    expect(
      alarmsPulseKey([alert('a', 1, true), alert('b', 2, true)])
    ).toBeUndefined();
  });

  it('changes when a new alert comes in', () => {
    const before = alarmsPulseKey([alert('a', 1)]);
    const after = alarmsPulseKey([alert('a', 1), alert('b', 2)]);
    expect(before).toBeDefined();
    expect(after).not.toBe(before);
  });

  it('stays the same when an alert is acknowledged and another is open', () => {
    const before = alarmsPulseKey([alert('a', 1), alert('b', 2)]);
    const after = alarmsPulseKey([alert('a', 1), alert('b', 2, true)]);
    expect(after).toBe(before);
  });

  it('changes when the same alert is raised again', () => {
    expect(alarmsPulseKey([alert('a', 1)])).not.toBe(
      alarmsPulseKey([alert('a', 5)])
    );
  });
});
