import { COVENS_AFFIXES } from '../../../shared/gameData/nightmareBuilderRewards'
import { rareMapChoices } from './rareMapSearch'

type Row = (typeof rareMapChoices)[number]
export type Side = 'Prefix' | 'Suffix'
export interface Chisel {
  stat: string
  bonus: number
}
interface Probe {
  mask: number
  sums: number[]
}
interface Clause {
  text: string
  reject: number[]
}

const bulkNames =
  "Stalwart Punishing Fecund Ultimate Diluted Hungering Valdo's Synthetic Searing Chaining Magnifying Savage Enthralled".split(
    ' '
  )
export const reviewedIds = rareMapChoices
  .filter((r) => r.affix.side === 'Prefix' && bulkNames.includes(r.affix.name))
  .map((r) => r.affix.id)
const searches = {
  Potential:
    '"!efix modifier ([^(]*$|[^a-z]*([abglo]|vol|pr|fl))|ops:..(...|[69][0369]|7[258]|8[147])%" "(stalwart|punishing|fecund|ultimate|diluted|hungering|valdo.s|synthetic|searing|chaining|magnifying|savage|enthralled).*tier: 1"',
  Keeper:
    '"!efix modifier ([^(]*$|[^a-z]*([abglo]|vol|pr|fl))" "cy:|ty:.....%|rown|r-to|ynt" "cy:.....%|rown|r-to|ynt|xar|hain|magn|sava|hral" "fecu|lute|nish|rity:..([7-9].|...)%|stalw|ult|ze:..[16-9]" "dil|fecu|hral|magn|nish|stal|wbl|ze:..[13-9]"'
}
export const groups = [
  ['currency', 'Currency'],
  ['maps', 'Maps'],
  ['threads', 'Threads'],
  ['pack', 'Pack size'],
  ['rarity', 'Rarity']
] as const
export const category = (r: Row) =>
  groups.find(([k]) => (k === 'pack' ? r.affix.rewards.pack >= 20 : !!r.affix.rewards[k]))?.[0]
function namesFor(side: Side) {
  return [
    ...new Set(
      COVENS_AFFIXES.filter((m) => m.side === side).map((m) => m.name.toLowerCase().replace(/^of /, ''))
    )
  ].sort()
}
const customPools = { Prefix: namesFor('Prefix'), Suffix: namesFor('Suffix') }
// Match a group of catalogue names with the shortest distinguishing starts.
function startsOf(names: string[], pool: string[]) {
  const rest = pool.filter((n) => !names.includes(n))
  const bits = new Set(
    names.map((n) => {
      let k = 1
      while (k < n.length && rest.some((other) => other.startsWith(n.slice(0, k)))) k++
      return n.slice(0, k)
    })
  )
  const singles = [...bits]
    .filter((x) => x.length === 1)
    .sort()
    .join('')
  const parts = [...bits].filter((x) => x.length > 1).sort()
  if (singles) parts.unshift(singles.length === 1 ? singles : '[' + singles + ']')
  return parts.length === 1 ? parts[0] : '(' + parts.join('|') + ')'
}
// Every clause accepts every triple of selected affixes. A stat threshold uses
// a lower bound from those three alone, so opposite-side mods can only add to it.
function compileKeeper(side: Side, rows: Row[], chisel?: Chisel) {
  const names = rows.map((r) => r.affix.name.toLowerCase().replace(/^of /, ''))
  const stem = side === 'Prefix' ? 'ier .' : 'ier .of '
  const positivePool = side === 'Prefix' ? [...names, 'of '] : names
  const catalogue = COVENS_AFFIXES
  const tierPool = catalogue
    .filter((m) => m.pool === 'uber' && m.side === side)
    .map((m) => m.name.toLowerCase().replace(/^of /, ''))
    .sort()
  const unwanted = tierPool.filter((n) => !names.includes(n))
  const excluded = unwanted.length
    ? '|' + (side === 'Suffix' ? '.of ' : '.') + startsOf(unwanted, tierPool)
    : ''
  const veto =
    '"!' + (side === 'Prefix' ? 'efix' : 'uffix') + ' modifier ([^(]*$|.*tier: ([2-9]|1\\d)' + excluded + ')"'
  const exactTerm = (ns: string[]) =>
    '"' +
    (side === 'Prefix' ? 'efix modifier .' : 'uffix modifier .of ') +
    startsOf(ns, customPools[side]) +
    '.*tier: 1\\b"'
  if (names.length === 3)
    return {
      queries: [names.map((n) => exactTerm([n])).join(' ')],
      hint: 'Keep maps with three selected T1 modifiers.'
    }

  const rewards = rows.map((r) => r.affix.rewards)
  const keys = ['currency', 'maps', 'threads', 'pack', 'rarity', 'atlasDrops'] as const
  const labels = ['cy:', 'aps:', 'ads:', 'ze:', 'rity:', 'ops:']
  const groups = rows.map(category)
  const classes = [...new Set(groups)]
  const triples: Probe[] = []
  for (let i = 0; i < rows.length; i++)
    for (let j = 0; j < i; j++)
      for (let k = 0; k < j; k++)
        triples.push({
          mask: (1 << i) | (1 << j) | (1 << k),
          sums: keys.map((key) => (rewards[i][key] || 0) + (rewards[j][key] || 0) + (rewards[k][key] || 0))
        })

  // Model near misses with zero, one or two chosen affixes, plus modifiers on
  // the opposite side. These are catalogue examples, independent of the exports.
  const probes: Probe[] = [],
    opposite = catalogue.filter((m) => m.side !== side).map((m) => keys.map((key) => m.rewards[key] || 0))
  let seed = 137
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed % n
  }
  for (let i = 0; i < rows.length; i++)
    for (let j = -1; j < i; j++) {
      const mask = (i < 0 ? 0 : 1 << i) | (j < 0 ? 0 : 1 << j)
      for (let repeat = 0; repeat < 12; repeat++) {
        const sums = keys.map((key) => (rewards[i]?.[key] || 0) + (rewards[j]?.[key] || 0))
        for (let slot = 0; slot < (j < 0 ? 3 : 2 + (repeat % 2)); slot++) {
          const add = opposite[random(opposite.length)]
          keys.forEach((_, idx) => {
            sums[idx] += add[idx]
          })
        }
        probes.push({ mask, sums })
      }
    }
  const clauses = new Map<string, Clause>()
  function offer(mask: number, bounds: number[][]) {
    const positiveNames = names.filter((_, i) => mask & (1 << i))
    const terms: string[] = []
    if (mask) terms.push(stem + startsOf(positiveNames, positivePool))
    for (const [key, baseFloor] of bounds) {
      const floor = baseFloor + (keys[key] === chisel?.stat ? chisel.bonus : 0)
      let number = ''
      if (floor > 100) {
        const h = Math.floor(floor / 100),
          d = Math.floor(floor / 10) % 10
        const tail = d === 0 ? '' : d === 9 ? '9' : '[' + d + '-9]'
        number = '..(' + h + tail + (tail ? '.' : '..') + '|[' + (h + 1) + '-9]..|....+)%'
      } else if (floor === 100) number = '...\\d\\d'
      else if (floor >= 10) {
        const tens = Math.floor(floor / 10)
        const hi = tens === 9 ? '9' : '[' + tens + '-9]'
        const digit = floor % 10
        if (!digit) number = '..(' + hi + '.|...+)%'
        else {
          const head = tens + (digit === 9 ? '9' : '[' + digit + '-9]')
          const above = tens === 9 ? '' : (tens === 8 ? '9' : '[' + (tens + 1) + '-9]') + '.|'
          number = '..(' + head + '|' + above + '...+)%'
        }
      }
      terms.push(labels[key] + number)
    }
    if (!terms.length) return
    const text = '"' + terms.join('|') + '"'
    if (clauses.has(text) || text.length + veto.length + 1 > 249) return
    // A floor of one only needs the displayed reward line.
    const reject = probes
      .map((p, index) =>
        !(p.mask & mask) && bounds.every(([key, floor]) => p.sums[key] < (floor || 1)) ? index : -1
      )
      .filter((i) => i >= 0)
    if (reject.length) clauses.set(text, { text, reject })
  }
  // Require one of a set of names, or enough rewards to account for a
  // triple composed solely of the remaining names.
  const all = (1 << names.length) - 1,
    partitions = new Set([0])
  for (let subset = 0; subset < 1 << classes.length; subset++) {
    let m = 0
    groups.forEach((g, i) => {
      if (subset & (1 << classes.indexOf(g))) m |= 1 << i
    })
    partitions.add(m)
  }
  for (let i = 0; i < names.length; i++)
    for (let j = 0; j < i; j++) partitions.add(all ^ ((1 << i) | (1 << j)))
  for (const mask of partitions) {
    const need = triples.filter((t) => !(t.mask & mask))
    if (!need.length) {
      offer(mask, [])
      continue
    }
    // Use one or two numerical alternatives. Floor rounding broadens the
    // search only, and the same rounded floor scores each synthetic probe.
    const floors = keys.map((_, k) => [
      ...new Set(
        need
          .map((t) => t.sums[k])
          .filter((n) => n > 0)
          .flatMap((n) =>
            n < 10 ? [1] : n < 100 ? [n, Math.floor(n / 10) * 10] : [Math.floor(n / 10) * 10, 100]
          )
      )
    ])
    for (let a = 0; a < keys.length; a++)
      for (const f of floors[a]) {
        const rest = need.filter((t) => t.sums[a] < f)
        if (!rest.length) {
          offer(mask, [[a, f]])
          continue
        }
        for (let b = a + 1; b < keys.length; b++) {
          let low = Infinity
          for (const t of rest) low = Math.min(low, t.sums[b])
          if (low) {
            const floor = low < 10 ? 1 : low < 100 ? low : Math.floor(low / 10) * 10
            offer(mask, [
              [a, f],
              [b, floor]
            ])
            if (floor !== 1 && floor % 10 !== 0)
              offer(mask, [
                [a, f],
                [b, Math.floor(floor / 10) * 10]
              ])
          }
        }
      }
  }
  // A very cheap first clause can leave too little room for a stronger pair.
  // Compare several starting clauses within the same stash budget.
  const options = [...clauses.values()]
  const byEfficiency = (a: Clause, b: Clause) =>
    b.reject.length / (1 + b.text.length) - a.reject.length / (1 + a.text.length)
  const seeds = [
    ...new Set(
      [...options]
        .sort(byEfficiency)
        .slice(0, 4)
        .concat([...options].sort((a, b) => b.reject.length - a.reject.length).slice(0, 3))
    )
  ]
  let bestLeft = Infinity,
    query = veto
  for (const first of seeds) {
    const live = new Uint8Array(probes.length).fill(1)
    let built = veto + ' ' + first.text,
      left = probes.length - first.reject.length
    for (const i of first.reject) live[i] = 0
    while (left) {
      let best,
        score = 0
      for (const c of options) {
        if (built.length + 1 + c.text.length > 249) continue
        let gain = 0
        for (const i of c.reject) gain += live[i]
        const efficiency = gain / (1 + c.text.length)
        if (efficiency > score) {
          best = c
          score = efficiency
        }
      }
      if (!best) break
      built += ' ' + best.text
      for (const i of best.reject) {
        left -= live[i]
        live[i] = 0
      }
    }
    if (left < bestLeft || (left === bestLeft && built.length < query.length)) {
      bestLeft = left
      query = built
    }
  }
  return { queries: [query], hint: 'Keeper candidates. Confirm three selected T1 modifiers.' }
}
export function workflowSearch(side: Side, rows: Row[], kind: 'Potential' | 'Keeper', chisel?: Chisel) {
  const reviewed =
    side === 'Prefix' &&
    rows.length === reviewedIds.length &&
    rows.every((r) => reviewedIds.includes(r.affix.id))
  if (reviewed && (kind === 'Potential' || !chisel || ['divCards', 'threads'].includes(chisel.stat)))
    return {
      queries: [searches[kind]],
      hint: kind === 'Keeper' ? 'Keep maps with three wanted T1 prefixes.' : ''
    }
  if (!rows.length) return { queries: [], hint: 'Select a modifier to generate a search.' }
  if (kind === 'Keeper' && rows.length < 3)
    return { queries: [], hint: 'Select at least three modifiers for Keeper.' }
  if (kind === 'Keeper') {
    return compileKeeper(side, rows, chisel)
  }
  const pool = customPools[side],
    names = rows.map((r) => r.affix.name.toLowerCase().replace(/^of /, ''))
  const header = side === 'Prefix' ? 'efix modifier ' : 'uffix modifier '
  const stem = header + (side === 'Prefix' ? '.' : '.of ')
  const term = (ns: string[]) => '"' + stem + startsOf(ns, pool) + '.*tier: 1\\b"'
  const unwanted = pool.filter((n) => !names.includes(n))
  const excluded = unwanted.length ? (side === 'Prefix' ? '.' : '.of ') + startsOf(unwanted, pool) : ''
  const veto = [header + (excluded ? '([^(]*$|' + excluded + ')' : '[^(]*$')]
  veto.push('ops:..(...|[69][0369]|7[258]|8[147])%')
  const neg = '"!' + veto.join('|') + '"'
  let q = neg + ' "' + header + '.*tier: 1\\b"'
  const hint = ''
  if (q.length > 250) {
    q = '"!' + [header + '[^(]*$', ...veto.slice(1)].join('|') + '" ' + term(names)
  }
  return q.length <= 250
    ? { queries: [q], hint }
    : { queries: [], hint: 'This selection exceeds the 250-character stash limit.' }
}
