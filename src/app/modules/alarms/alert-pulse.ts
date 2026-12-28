interface PulsedAlert {
  id: string;
  createdAt: number;
  acknowledged: boolean;
}

type AlertEntries = ReadonlyArray<readonly [string, PulsedAlert]>;

const arrivalKey = (alert: PulsedAlert): string =>
  `${alert.id}@${alert.createdAt}`;

/**
 * What the Alarms button pulses for. `key()` is `undefined` while every
 * alert is acknowledged, and otherwise changes each time an unacknowledged
 * alert comes in (a new alert, or one raised again), so the button pulses
 * again for each arrival and not when the crew acknowledge or clear one.
 */
export class AlarmsPulse {
  private seen = new Set<string>();
  private arrivals = 0;
  private last: AlertEntries | undefined;
  private lastKey: string | undefined;

  key(alerts: AlertEntries): string | undefined {
    if (alerts === this.last) return this.lastKey;
    const current = new Set<string>();
    let open = false;
    let arrived = false;
    for (const [, alert] of alerts) {
      const key = arrivalKey(alert);
      current.add(key);
      if (alert.acknowledged) continue;
      open = true;
      arrived ||= !this.seen.has(key);
    }
    if (arrived) this.arrivals++;
    this.seen = current;
    this.last = alerts;
    this.lastKey = open ? String(this.arrivals) : undefined;
    return this.lastKey;
  }
}
