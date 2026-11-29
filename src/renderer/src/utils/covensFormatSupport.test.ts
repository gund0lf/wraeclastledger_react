import { describe, expect, it } from 'vitest'
import { covensFormatSupport } from '../../../shared/authorHandoff'

const state = { schema_version: 1, epoch: '88c0872a-84dd-46a8-b401-8d870cde0468', author_actions_available: true }
describe('Covens sharing capability', () => {
  it('recognises each revision from its valid response', () => {
    expect(covensFormatSupport(state, 'covens-costs-v1')).toBe(false)
    expect(covensFormatSupport({ ...state, share_formats: ['covens-v1'] }, 'covens-v1')).toBe(true)
    expect(covensFormatSupport({ ...state, share_formats: ['covens-v1', 'covens-costs-v1'] }, 'covens-costs-v1')).toBe(true)
    expect(covensFormatSupport({ ...state, author_actions_available: false, share_formats: [] }, 'covens-v1')).toBe(false)
  })
  it('keeps unavailable and malformed replies distinct from a confirmed older format', () => {
    for (const reply of [null, {}, { ...state, epoch: null }, { ...state, share_formats: null },
      { ...state, share_formats: [false] }, { ...state, share_formats: ['covens-costs-v1'] }]) {
      expect(covensFormatSupport(reply, 'covens-costs-v1')).toBeNull()
    }
  })
})
