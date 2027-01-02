/**
 * The text groups, by the setting that draws them. S-101 numbers them as S-52
 * does for S-57 charts.
 */
export const TEXT_GROUPS: Record<string, number[]> = {
  important: [11],
  names: [21],
  lights: [23],
  supplementary: [24],
  seabed: [25],
  geographic: [26],
  magvar: [27],
  heights: [28],
  berths: [29],
  currents: [30],
  otherNames: [32]
};

const SETTING_OF_GROUP = new Map(
  Object.entries(TEXT_GROUPS).flatMap(([setting, groups]) =>
    groups.map((group) => [group, setting] as const)
  )
);

// Classes whose S-52 rules put their text in a group that says something else:
// the names CM93 charts as text objects share the group of magnetic variation,
// and current speeds and land heights that of national language text.
const SETTING_OF_CLASS: Record<string, string> = {
  $TEXTS: 'geographic',
  _texto: 'geographic',
  CURENT: 'currents',
  TS_FEB: 'currents',
  LNDELV: 'heights'
};

/**
 * Whether an S-57 chart shows the text an S-52 TX or TE instruction writes for
 * a feature of class `name`. `parameters` end with the text group. A group no
 * setting covers always shows, as the depths written by soundings do.
 */
export function s57TextShown(
  name: string,
  parameters: string,
  shown: string[]
): boolean {
  const group = parseInt(parameters.slice(parameters.lastIndexOf(',') + 1), 10);
  const setting = SETTING_OF_CLASS[name] ?? SETTING_OF_GROUP.get(group);
  return setting === undefined || shown.includes(setting);
}
