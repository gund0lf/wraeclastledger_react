import { Text } from '@mantine/core';
import { surpassingOutcomes, type SurpassingChances } from '../../../shared/atlasSurpassingChance';

export function SurpassingChanceSection({ chances }: {
  chances?: SurpassingChances;
}) {
  if (!chances) return null;
  const rows = surpassingOutcomes.flatMap(({ key, label, unit, template }) => {
    const percent = chances[key];
    if (typeof percent !== 'number' || !Number.isSafeInteger(percent) || percent <= 0) return [];
    const guaranteed = Math.floor(percent / 100);
    const remainder = percent % 100;
    const details: string[] = [];
    if (unit) {
      const extra = unit !== 'map';
      if (guaranteed) details.push(`${guaranteed}${extra ? ' extra' : ''} guaranteed per ${unit}`);
      if (remainder) details.push(guaranteed ? `${remainder}% chance of one more` :
        `${remainder}% chance${extra ? ' of one extra' : ''} per ${unit}`);
    } else {
      details.push(template.replace('#% ', ''));
    }
    return [<details key={key} className="atlas-calc-disclosure">
      <summary>{label}<strong>{percent}%</strong></summary>
      <Text size="xs" c="dimmed">{details.join(' · ')}. Other sources can add more.</Text>
    </details>];
  });
  if (!rows.length) return null;
  return <section aria-label="Surpassing Chance">
    <Text size="xs" fw={600}>Surpassing Chance</Text>
    {rows}
  </section>;
}
