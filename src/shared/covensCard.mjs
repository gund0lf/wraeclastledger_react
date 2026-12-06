// Shared by Discord card presentation and the desktop size preview.
import { displayShareNotes } from './shareNotes.mjs';
export function authoredHourlyRate(text) {
  const body = text.split(/\n[^\n]*\*\*Notes:\*\*/i, 1)[0];
  const net = body.match(/\*\*Net Profit:\*\* ([+-]?[\d.]+)c(?:\s|$)/)?.[1];
  const price = Number(body.match(/\*\*Divine Price:\*\* ([\d.]+)c/)?.[1]);
  const minutes = Number(body.match(/\*\*Session Time:\*\* ([\d.]+) min/)?.[1]);
  if (net === undefined || !(price > 0 && minutes > 0)) return null;
  const rate = Number(net) / price * 60 / minutes;
  return Number.isFinite(rate) ? rate : null;
}

export function withHourlyRate(text, rate) {
  return Number.isFinite(rate) ? text.replace(/(\*\*Div \/ Map:\*\* [+-]?[\d.]+d)( \| \*\*Divine Price:\*\*)/,
    (_, perMap, quote) => perMap + ' | **Div / Hour:** ' + rate.toFixed(1) + 'd' + quote) : text;
}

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

function enchantCardLine(fields, maps, labels, pooled) {
  const rows = [...(fields.enchants ?? [])];
  if (fields.ember && !rows.some(row => row.id.startsWith('allflame-ember-of-'))) {
    const used = fields.ember_used ?? maps;
    if (used) rows.push({ ...fields.ember, used });
  }
  if (!rows.length) return '';
  const primary = fields.primary_enchant === undefined ? fields.ember?.id : fields.primary_enchant;
  const order = ['divine-vessel', 'royal-visage', ...Object.keys(labels.items)];
  rows.sort((a, b) => Number(b.id === primary) - Number(a.id === primary) || order.indexOf(a.id) - order.indexOf(b.id));
  const names = rows.map(({ id, used, price_each: quote }) => {
    const name = id === 'divine-vessel' ? 'Divine Vessel' : id === 'royal-visage' ? 'Royal Visage'
      : labels.items[id].replace(/^Allflame Ember of (?:the )?/, 'Allflame ');
    const price = quote ? quote.amount + (quote.unit === 'chaos' ? 'c' : 'd') + ' each' : 'price unknown';
    return name + ' (' + (used < maps ? used + '/' + maps + ' maps, ' : '') + price + ')';
  });
  return '**' + (rows.length === 1 ? 'Enchant' : 'Enchants') + (pooled ? ' (authored run)' : '') + ':** ' + names.join(' · ');
}

export function fitCardBody(body, rate, limit) {
  const rated = displayShareNotes(withHourlyRate(body, rate));
  if (rated.length <= limit) return rated;
  const namesOnly = body.replace(/^\*\*Enchants?(?: \(authored run\))?:\*\* [^\n]+/m,
    line => line.replace(/ \((?:\d+\/\d+ maps, )?(?:[\d.e+-]+[cd] each|price unknown)\)/g, ''));
  const compact = displayShareNotes(withHourlyRate(namesOnly, rate));
  return compact.length <= limit ? compact : displayShareNotes(namesOnly);
}

export function compactCovensCard(text, fields, labels, pooled = false) {
  text = text.replace(/^(🔍 \*\*Regex\*\*)\r?\n🟢 Run: ([^\r\n]+)$/gm, '🔍 **Regex:** $2');
  if (!/^\*\*Atlas Drops:\*\*/m.test(text)) return text;
  const maps = text.match(/\*\*Maps:\*\* (\d+) \| \*\*Type:\*\*/)?.[1];
  const generated = text.split('\n').filter(line => !line.startsWith('**Atlas choices:** '));
  const enchant = fields && labels && maps ? enchantCardLine(fields, Number(maps), labels, pooled) : null;
  let inThreads = false;
  return generated.map(line => {
    if (line.startsWith('• ') && inThreads) return line.replace(/ Thread(?= ×\d)/, '');
    inThreads = line === '🧵 **Threads:**';
    if (line.startsWith('**Atlas Drops:**')) {
      const observed = line.replace(/(\d+(?:\.\d+)?%) \(\d+ maps?\)/g, '$1');
      return enchant ? observed + '\n' + enchant : observed;
    }
    if (enchant !== null && line.startsWith('🔥 **Ember:** ')) return null;
    if (line === '**Atlas completion:** +25% item quantity') return '**✓ Atlas completion**';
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
  }).filter(line => line !== null).join('\n');
}
