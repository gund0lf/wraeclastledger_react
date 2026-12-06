import { describe, expect, it } from 'vitest';
import { EXPORT_EMOJI } from './discordEmoji';
import { formatShareNotes } from '../../../shared/shareNotes.mjs';
import {
  CARD_HEADER_ALLOWANCE,
  CURRENT_CARD_HEADER_ALLOWANCE,
  POOLED_CARD_HEADER_ALLOWANCE,
  DISCORD_MSG_LIMIT,
  STRAT_NAME_MAX,
  compactPostedCardPreview,
  cardOverflowMessage,
  computeCompactShareBudget,
  computeShareBudget,
  presentAuthoredTotals,
  projectDecoratedLength,
} from './exportBudget';

describe('exportBudget', () => {
  it('counts multiline quote prefixes at the exact Discord card limit', () => {
    const base = '[WraeclastLedger Session]';
    const budget = (notes: string) => computeCompactShareBudget('', base + '\n' + formatShareNotes(notes), base, notes.length, null);
    const short = 'First' + '\n'.repeat(601) + 'Last';
    expect(budget(short).plainCardLength).toBe(budget('First\n\nLast').plainCardLength);
    expect(budget(short).notesRemaining).toBe(budget('First\n\nLast').notesRemaining);
    const exact = short + 'a'.repeat(budget(short).notesRemaining);
    expect(budget(exact)).toMatchObject({ fitsPlain: true, pooledPlainCardLength: 2000, notesRemaining: 0 });
    expect(budget(exact + 'a')).toMatchObject({ fitsPlain: false, pooledPlainCardLength: 2001, notesRemaining: -1 });
  });

  it('explains the exact overflow only when a card exceeds the limit', () => {
    expect(cardOverflowMessage(2000)).toBeNull();
    expect(cardOverflowMessage(2001)).toContain('1 character over');
    expect(cardOverflowMessage(2020)).toContain('20 characters over');
  });
  it('drops the hourly rate only when the rated card would exceed 2,000 characters', () => {
    const raw = '**Net Profit:** +100c\n**Session Time:** 60 min\n**Div / Map:** 1d | **Divine Price:** 100c';
    const rated = presentAuthoredTotals(raw);
    expect(rated).toContain('**Div / Hour:** 1.0d');
    const atLimit = raw + 'x'.repeat(DISCORD_MSG_LIMIT - CURRENT_CARD_HEADER_ALLOWANCE - rated.length);
    expect(computeCompactShareBudget('', atLimit, atLimit, 0, null).postedCardLength).toBe(2000);
    expect(compactPostedCardPreview(atLimit, null)).toContain('**Div / Hour:**');
    const overflow = atLimit + 'x';
    expect(compactPostedCardPreview(overflow, null)).not.toContain('**Div / Hour:**');
    const budget = computeCompactShareBudget('', overflow, overflow, 0, null);
    expect(budget.fitsPlain).toBe(true);
    expect(budget.postedCardLength).toBe(CURRENT_CARD_HEADER_ALLOWANCE + compactPostedCardPreview(overflow, null).length);
  });

  it('reserves the bot session count in the Covens card heading', () => {
    const raw = '**Atlas Drops:** 72% (6 maps)';
    const budget = computeCompactShareBudget('', raw, raw, 0, null);
    expect(budget.plainCardLength).toBe('**Atlas Drops:** 72%'.length + CURRENT_CARD_HEADER_ALLOWANCE + ' · 100 sessions'.length);
  });
  it('omits the unsupported chisel glyph in the desktop preview without changing the export', () => {
    const raw = `${EXPORT_EMOJI.chisel.uni} **Chisel:** None\n${EXPORT_EMOJI.maps.uni} **Maps:** 12`
    expect(compactPostedCardPreview(raw, null)).toBe(`**Chisel:** None\n${EXPORT_EMOJI.maps.uni} **Maps:** 12`)
    expect(raw.startsWith(EXPORT_EMOJI.chisel.uni)).toBe(true)
  })
  it('presents only authored session totals in Divines at the one-Divine boundary', () => {
    const raw = [
      '**Per Map Cost:** 70.8c | **Total Invest:** 1415.0c',
      '**Total Return:** 4044.8c | **Net Profit:** +2629.8c',
      '**Div / Map:** 0.606d | **Divine Price:** 217c',
    ].join('\n');
    expect(presentAuthoredTotals(raw)).toBe([
      '**Per Map Cost:** 70.8c | **Total Invest:** 6.5d',
      '**Total Return:** 18.6d | **Net Profit:** +12.1d',
      '**Div / Map:** 0.606d | **Divine Price:** 217c',
    ].join('\n'));
  });

  it('retains Chaos for authored totals below one Divine or without a valid quote', () => {
    const below = 'Total Invest: 216c | Total Return: 217c | Net Profit: -216c\nDivine Price: 217c';
    expect(presentAuthoredTotals(below)).toBe(
      'Total Invest: 216c | Total Return: 1.0d | Net Profit: -216c\nDivine Price: 217c',
    );
    expect(presentAuthoredTotals('Total Invest: 1415c')).toBe('Total Invest: 1415c');
  });

  it('pins the worst-case pooled-card allowance so later evidence still fits', () => {
    const worstFixedInteger = '9'.repeat(21);
    const worstPooledHeader =
      '**Pooled results:** 10000000 maps · 100 runs · +'
      + worstFixedInteger + '.999d net/map\n'
      + '**Totals:** Invest ' + worstFixedInteger + '.9d'
      + ' · Return -' + worstFixedInteger + '.9d'
      + ' · Net +' + worstFixedInteger + '.9d\n'
      + '\n';
    expect(POOLED_CARD_HEADER_ALLOWANCE).toBe(worstPooledHeader.length);
    const publicHeader = '\uD83D\uDCE8 **Shared by:** ' + 'x'.repeat(288) + '\n'
      + '*v2147483647 \u00B7 updated 28 Sep*\n\n';
    expect(CURRENT_CARD_HEADER_ALLOWANCE).toBe(publicHeader.length);
    expect(CARD_HEADER_ALLOWANCE).toBe(Math.max(publicHeader.length, worstPooledHeader.length));
  });

  it('projects short-ref decoration cost per occurrence, including VS16 markers', () => {
    // Short ref <:wl:19-digit-id> = 25 units regardless of emote name.
    const scarab = EXPORT_EMOJI.scarabs.uni; // 2-unit glyph -> +23
    expect(projectDecoratedLength(scarab)).toBe(2 + 23);
    // wl_deli glyph carries a variation selector (3 units) -> +22.
    const deli = EXPORT_EMOJI.delirium.uni;
    expect(deli.length).toBe(3);
    expect(projectDecoratedLength(deli)).toBe(3 + 22);
    // Two occurrences count twice; marker-free text is unchanged.
    expect(projectDecoratedLength(scarab + ' and ' + scarab))
      .toBe((scarab + ' and ' + scarab).length + 2 * 23);
    expect(projectDecoratedLength('no markers here')).toBe('no markers here'.length);
  });

  it('computes the live notes budget from the notes-free export', () => {
    const noNotes = 'x'.repeat(500);
    const withNotes = 'x'.repeat(500) + '\n' + EXPORT_EMOJI.notes.uni + ' **Notes:** hello';
    const budget = computeShareBudget(withNotes, noNotes, 'hello'.length);
    const notesLineOverhead = 1 + EXPORT_EMOJI.notes.uni.length + ' **Notes:** '.length;
    const expectedMax = DISCORD_MSG_LIMIT - CARD_HEADER_ALLOWANCE - 500 - notesLineOverhead;
    expect(budget.notesMax).toBe(expectedMax);
    expect(budget.notesRemaining).toBe(expectedMax - 5);
    expect(budget.fitsPlain).toBe(true);
  });

  it('flags a plain overflow and never returns a negative cap', () => {
    const huge = 'x'.repeat(DISCORD_MSG_LIMIT + 100);
    const budget = computeShareBudget(huge, huge, 0);
    expect(budget.fitsPlain).toBe(false);
    expect(budget.fitsDecorated).toBe(false);
    expect(budget.notesMax).toBe(0);
    expect(budget.notesRemaining).toBeLessThan(0);
  });

  it('emotes can overflow while plain fits with the longer public-name header', () => {
    // Leave room for some emotes after the Unicode public-name allowance.
    const markers = Object.values(EXPORT_EMOJI).slice(0, 20).map((m) => m.uni).join('\n');
    const filler = 'x'.repeat(1550 - markers.length);
    const exportText = markers + filler;
    const budget = computeShareBudget(exportText, exportText, 0);
    expect(budget.fitsPlain).toBe(true);
    expect(budget.fitsDecorated).toBe(false);
    expect(budget.decoratedCardLength).toBeGreaterThan(DISCORD_MSG_LIMIT);
    expect(budget.decorationMode).toBe('mixed');
    expect(budget.postedCardLength).toBeLessThanOrEqual(DISCORD_MSG_LIMIT);
  });

  it('budgets the compact submission separately and removes the opaque loot line from the posted card', () => {
    const noNotes = '[WraeclastLedger Session]\nMaps: 10\nLoot Evidence: wl1.' + 'x'.repeat(1000);
    const withNotes = noNotes + '\n' + EXPORT_EMOJI.notes.uni + ' **Notes:** hello';
    const summary = {
      version: 1 as const,
      rowLimit: 30 as const,
      rows: [], categories: [], hasBaseline: true,
      csvPositive: 0, csvNegative: 0, csvNet: 0, csvAdjustment: 0,
      inventoryFlow: 0, marketRevaluation: 0,
      manualTotal: 0, gemCorrection: 0, investmentCorrection: 0,
      reportedReturn: 0, omittedCsvRows: 0, omittedCsvValue: 0,
      omittedManualRows: 0, omittedManualValue: 0,
    };
    const wire = 'wl2.' + 'a'.repeat(1500);
    const budget = computeCompactShareBudget(wire, withNotes, noNotes, 5, summary);
    expect(budget.wireLength).toBe(1504);
    expect(budget.fitsWire).toBe(true);
    expect(budget.plainCardLength).toBeLessThan(noNotes.length);
    expect(budget.fitsPlain).toBe(true);
    const preview = compactPostedCardPreview(withNotes, summary);
    expect(preview).toContain('**Loot breakdown:** 0 item rows');
    expect(preview).not.toContain('Loot Evidence:');
    expect(preview).toContain('**Notes:** hello');
  });

  it('exposes the strategy-name cap constant', () => {
    expect(STRAT_NAME_MAX).toBe(80);
  });
});
