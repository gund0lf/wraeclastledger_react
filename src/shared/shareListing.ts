import { AUTHOR_UUID, closedAuthorObject } from './authorHandoff'

export type ListingStatus = keyof typeof listingText
export const listingText = {
  active: '',
  author_removed: 'You removed this strategy. You can share it as a new listing.',
  moderator_removed: 'This strategy was removed by moderation. Sharing again is unavailable.',
  cleanup_pending: 'The old Discord card is still being removed. You can share again once it’s gone.',
  original_session_required: 'Open the saved session that originally published this strategy to share it again.',
  missing_record: 'This saved session has no record of the original publication. Sharing again is unavailable.',
  league_ended: 'Sharing again is unavailable because this strategy’s league has ended.',
  unsupported_league: 'Sharing again is unavailable because sharing isn’t supported for this league.',
  public_name_inactive: 'Sharing again is unavailable because the public name used for this strategy is no longer active.',
  frozen: 'Sharing again is unavailable because this strategy is frozen in a retrospective.',
  unknown: 'Couldn’t confirm the strategy’s status.',
} as const

export function readListing(value: unknown): { status: ListingStatus; removalId?: string } {
  if (closedAuthorObject(value, ['status']) && (value.status === 'active' || value.status === 'moderator_removed' ||
    value.status === 'cleanup_pending' || value.status === 'original_session_required')) return { status: value.status }
  if (closedAuthorObject(value, ['status', 'reason']) && value.status === 'restricted' &&
    (value.reason === 'league_ended' || value.reason === 'unsupported_league' ||
    value.reason === 'public_name_inactive' || value.reason === 'frozen')) return { status: value.reason }
  if (closedAuthorObject(value, ['status', 'removal_id']) && value.status === 'author_removed' &&
    typeof value.removal_id === 'string' && AUTHOR_UUID.test(value.removal_id)) return { status: 'author_removed', removalId: value.removal_id }
  return { status: 'unknown' }
}
