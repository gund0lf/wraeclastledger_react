import { createElement } from 'react'
import { MantineProvider } from '@mantine/core'
import { describe, expect, it, vi } from 'vitest'
import { parseSafeDetail } from '../../../shared/safeStrategy'
import fixture from '../utils/__fixtures__/safe-strategy-v2.json'
import { useEditorCapabilities } from '../utils/useEditorCapabilities'
import { renderText } from '../test/renderText'
import { SafeStrategyDetail } from './SafeStrategyDetail'

vi.mock('../utils/useEditorCapabilities')
const off = { loaded: true, details: false, corrections: false, removal: false }

function cardText(scope: 'current' | 'frozen', named: boolean, features: typeof off, runCount: number, eligible = !named) {
  vi.mocked(useEditorCapabilities).mockReturnValue(features)
  const record = scope === 'current' ? fixture.detail : fixture.frozen
  const detail = parseSafeDetail({ ...record, first_naming_available: eligible, attribution: named ? record.attribution : null, coverage: { ...record.coverage, run_count: runCount } })
  return renderText(createElement(MantineProvider, null, createElement(SafeStrategyDetail, {
    detail, onLoad: vi.fn(), onContinue: vi.fn(), onName: vi.fn(), onSaved: vi.fn(),
  })))
}

function actions(scope: 'current' | 'frozen', named: boolean, features: typeof off) {
  return cardText(scope, named, features, scope === 'frozen' ? 1 : 0).match(/Edit strategy|Manage attribution|Name this strategy/g) ?? []
}

describe('first strategy card render', () => {
  it.each([false, true])('waits for recorded live runs even when editing availability has loaded: %s', loaded => {
    expect(cardText('current', true, { ...off, details: loaded, loaded }, 1)).not.toContain('Load Build Settings')
  })

  it('immediately shows the summary for zero runs and frozen strategies', () => {
    expect(cardText('current', true, { ...off, loaded: false }, 0)).toContain('Load Build Settings')
    expect(cardText('frozen', true, { ...off, loaded: false }, 1)).toContain('Load Build Settings')
  })
})

describe('strategy author button', () => {
  it.each(['current', 'frozen'] as const)('omits first naming and its continuation hint for a hidden name (%s)', scope => {
    expect(cardText(scope, false, off, 0, false)).not.toContain('Name this strategy')
  })
  it.each([true, false])('waits for the live check before offering attribution (named: %s)', named => {
    expect(actions('current', named, { ...off, loaded: false })).toEqual([])
  })

  it.each(['details', 'corrections', 'removal'] as const)('shows Edit strategy when %s is available', feature => {
    expect(actions('current', true, { ...off, [feature]: true })).toEqual(['Edit strategy'])
  })

  it('offers the eligible naming action once the live check settles with no editing available', () => {
    expect(actions('current', true, off)).toEqual(['Manage attribution'])
    expect(actions('current', false, off)).toEqual(['Name this strategy'])
  })

  it('keeps frozen first-name claims available immediately and preserves existing credit', () => {
    expect(actions('frozen', false, { ...off, loaded: false })).toEqual(['Name this strategy'])
    expect(actions('frozen', true, { ...off, loaded: false })).toEqual([])
  })
})
