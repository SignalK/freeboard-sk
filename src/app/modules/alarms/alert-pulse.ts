import { ALARM_STATE } from 'src/app/types/stream';

interface PulsedAlert {
  id: string;
  createdAt: number;
  priority: ALARM_STATE;
  acknowledged: boolean;
}

type AlertEntries = ReadonlyArray<readonly [string, PulsedAlert]>;

const SEVERITY: Readonly<Record<ALARM_STATE, number>> = {
  [ALARM_STATE.nominal]: 0,
  [ALARM_STATE.normal]: 1,
  [ALARM_STATE.alert]: 2,
  [ALARM_STATE.warn]: 3,
  [ALARM_STATE.alarm]: 4,
  [ALARM_STATE.emergency]: 5
};

const arrivalKey = (alert: PulsedAlert): string =>
  `${alert.id}@${alert.createdAt}`;

/**
 * Counts arrivals rather than keying on the newest alert: an alert can come
 * in with an older timestamp, keeps its identity when it escalates, and
 * clearing the newest must not pulse for an older one still open.
 */
export class AlarmsPulse {
  private severities = new Map<string, number>();
  private arrivals = 0;
  private last: AlertEntries | undefined;
  private lastKey: string | undefined;

  key(alerts: AlertEntries): string | undefined {
    if (alerts === this.last) return this.lastKey;
    const current = new Map<string, number>();
    let open = false;
    let arrived = false;
    for (const [, alert] of alerts) {
      const key = arrivalKey(alert);
      const severity = SEVERITY[alert.priority];
      current.set(key, severity);
      if (alert.acknowledged) continue;
      open = true;
      const before = this.severities.get(key);
      arrived ||= before === undefined || severity > before;
    }
    if (arrived) this.arrivals++;
    this.severities = current;
    this.last = alerts;
    this.lastKey = open ? String(this.arrivals) : undefined;
    return this.lastKey;
  }
}
