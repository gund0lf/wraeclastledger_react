// Shared by Discord card presentation and the desktop size preview.
function compactPrice(value) {
  return value.toFixed(1).replace(/\.0+$/, '');
}

export function covensExportLines(fields, maps, totalOrbCost, cardLabels) {
  const observed = metric => metric ? `${compactPrice(metric.sum / metric.count)}% (${metric.count} maps)` : 'unknown';
  const quote = value => value ? `${compactPrice(value.amount)}${value.unit === 'chaos' ? 'c' : 'd'}` : 'price unknown';
  const lines = [`**Atlas Drops:** ${observed(fields.atlas_drops)}${fields.more_threads?.sum > 0 ? ` | **More Threads:** ${observed(fields.more_threads)}` : ''}`];
  if (fields.completion_objectives !== undefined) {
    lines.push('**Atlas completion:** +' + Math.floor(fields.completion_objectives / 4) + '% item quantity');
  }
  if (fields.threads?.length) {
    lines.push('\uD83E\uDDF5 **Threads:**');
    for (const row of fields.threads) {
      const price = row.price_each;
      const label = price?.unit === 'chaos' && price.amount < 1
        ? price.amount.toLocaleString('en-US', { maximumFractionDigits: 2 }) + 'c'
        : quote(price);
      lines.push(`• ${cardLabels.items[row.id]} ×${row.paid}${row.granted ? ` + ${row.granted} granted` : ''}${row.paused ? ' · paused' : ''} · ${label}${price ? ' ea' : ''}`);
    }
  }
  if (fields.ember) lines.push(`\uD83D\uDD25 **Ember:** ${cardLabels.items[fields.ember.id]} (${quote(fields.ember.price_each)})`);
  if (fields.orbs !== null) {
    const total = totalOrbCost;
    const cost = total === null ? 'cost unknown' : `${compactPrice(total)}c total${maps ? ` · ${compactPrice(total / maps)}c/map` : ''}`;
    lines.push('**Orb spend:** ' + fields.orbs.map(row => `${row.used} × ${cardLabels.items[row.id]} @ ${quote(row.price_each)}`).concat(cost).join(' · '));
  }
  if (fields.delirium) {
    const { levels, rewards, resolution } = fields.delirium;
    const mapCount = count => count === 1 ? '1 map' : count + ' maps';
    lines.push('**Delirium level:** ' + levels.map(([value, count]) => {
      const level = resolution === 'bands' && value ? (value - 9) + '–' + value : value;
      return mapCount(count) + ' at ' + level + '%';
    }).join(' · '));
    if (rewards.length) lines.push('**Reward types:** ' + rewards.map(([reward, count]) =>
      reward[0].toUpperCase() + reward.slice(1) + ' on ' + mapCount(count)).join(' · '));
  }
  if (fields.encounters) {
    const { readable, unknown, confirmed } = fields.encounters;
    const entries = Object.entries(confirmed).filter(([,count]) => count > 0)
      .map(([family,count]) => family[0].toUpperCase() + family.slice(1) + ' ' + count + '/' + readable);
    if (unknown) entries.push(unknown + ' unknown');
    lines.push('**Confirmed encounters:** ' + (entries.join(' · ') || (readable ? 'None' : 'unknown')));
  }
  return lines;
}

// Keep the canonical text and structured measurements intact for later readers.
export function compactCovensCard(text) {
  if (!/^\*\*Atlas Drops:\*\*/m.test(text)) return text;
  const body = text.split('\n').filter(line => !line.startsWith('**Atlas choices:** ')).join('\n');
  return body.split('\n').map(line => {
    if (line.length <= 140) return line;
    if (line.startsWith('**Orb spend:** ')) {
      const parts = line.slice('**Orb spend:** '.length).split(' · ');
      const count = parts.findIndex(part => !/^\d+ × .+ @ .+$/.test(part));
      if (count > 0) return '**Orb spend:** ' + count + ' types · ' + parts.slice(count).join(' · ') + ' (details in Ledger)';
    }
    if (line.startsWith('**Reward types:** ')) {
      const rows = line.slice('**Reward types:** '.length).split(' · ');
      if (rows.every(row => /^.+ on \d+ maps?$/.test(row))) {
        return '**Reward types:** ' + rows.length + ' types (counts in Ledger)';
      }
    }
    if (line.startsWith('**Delirium level:** ')) {
      const levels = [...line.matchAll(/(\d+) maps? at (\d+(?:–\d+)?)%/g)];
      if (!levels.length) return line;
      const maps = levels.reduce((sum, match) => sum + Number(match[1]), 0);
      const bounds = levels.flatMap(match => match[2].split('–').map(Number));
      return '**Delirium level:** ' + maps + ' maps at ' + Math.min(...bounds) + '–' + Math.max(...bounds) + '% (distribution in Ledger)';
    }
    return line;
  }).join('\n');
}
