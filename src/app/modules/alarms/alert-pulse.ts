interface PulsedAlert {
  id: string;
  createdAt: number;
  acknowledged: boolean;
}

/**
 * What the Alarms button pulses for, or `undefined` while every alert is
 * acknowledged: the newest alert. A new alert changes it and an
 * acknowledgement does not, so the button pulses again for each new alert
 * and not when the crew deal with one.
 */
export function alarmsPulseKey(
  alerts: ReadonlyArray<readonly [string, PulsedAlert]>
): string | undefined {
  let newest: PulsedAlert | undefined;
  let open = false;
  for (const [, alert] of alerts) {
    open ||= !alert.acknowledged;
    if (!newest || alert.createdAt > newest.createdAt) newest = alert;
  }
  return open && newest ? `${newest.id}@${newest.createdAt}` : undefined;
}
