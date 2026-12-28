import { beforeEach, describe, expect, it } from 'vitest';
import { ALARM_STATE } from 'src/app/types/stream';
import { AlarmsPulse } from './alert-pulse';

const alert = (
  id: string,
  createdAt: number,
  acknowledged = false,
  priority = ALARM_STATE.alarm
): [
  string,
  {
    id: string;
    createdAt: number;
    priority: ALARM_STATE;
    acknowledged: boolean;
  }
] => [`notifications.${id}`, { id, createdAt, priority, acknowledged }];

describe('AlarmsPulse', () => {
  let pulse: AlarmsPulse;
  beforeEach(() => {
    pulse = new AlarmsPulse();
  });

  it('is undefined without alerts', () => {
    expect(pulse.key([])).toBeUndefined();
  });

  it('is undefined while every alert is acknowledged', () => {
    expect(
      pulse.key([alert('a', 1, true), alert('b', 2, true)])
    ).toBeUndefined();
  });

  it('changes when a new alert comes in, whatever its timestamp', () => {
    const before = pulse.key([alert('a', 5)]);
    expect(before).toBeDefined();
    expect(pulse.key([alert('a', 5), alert('b', 5)])).not.toBe(before);
    const later = pulse.key([alert('a', 5), alert('b', 5)]);
    expect(pulse.key([alert('a', 5), alert('b', 5), alert('c', 1)])).not.toBe(
      later
    );
  });

  it('stays the same when an alert is acknowledged and another is open', () => {
    const before = pulse.key([alert('a', 1), alert('b', 2)]);
    expect(pulse.key([alert('a', 1), alert('b', 2, true)])).toBe(before);
  });

  it('stays the same when the newest alert is cleared and an older is open', () => {
    const before = pulse.key([alert('a', 1), alert('b', 2)]);
    expect(pulse.key([alert('a', 1)])).toBe(before);
  });

  it('changes when the same alert is raised again', () => {
    const before = pulse.key([alert('a', 1)]);
    expect(pulse.key([alert('a', 5)])).not.toBe(before);
  });

  it('does not change for an alert that arrives acknowledged', () => {
    const before = pulse.key([alert('a', 1)]);
    expect(pulse.key([alert('a', 1), alert('b', 2, true)])).toBe(before);
  });

  it('changes when an unacknowledged alert rises in priority', () => {
    const before = pulse.key([alert('a', 1, false, ALARM_STATE.warn)]);
    expect(pulse.key([alert('a', 1, false, ALARM_STATE.alarm)])).not.toBe(
      before
    );
  });

  it('changes when an acknowledged alert escalates while another is open', () => {
    const before = pulse.key([
      alert('a', 1),
      alert('b', 2, true, ALARM_STATE.alert)
    ]);
    expect(
      pulse.key([alert('a', 1), alert('b', 2, false, ALARM_STATE.warn)])
    ).not.toBe(before);
  });

  it('stays the same when an alert drops in priority', () => {
    const before = pulse.key([alert('a', 1, false, ALARM_STATE.alarm)]);
    expect(pulse.key([alert('a', 1, false, ALARM_STATE.warn)])).toBe(before);
  });
});
