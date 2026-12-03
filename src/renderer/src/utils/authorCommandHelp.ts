export const AUTHOR_COMMAND_ACTION_LABELS = {
  preview: 'Review my request',
  recover: 'Recover names',
  confirmation: 'Get private publication confirmation'
} as const

export type AuthorCommandAction = keyof typeof AUTHOR_COMMAND_ACTION_LABELS

export function authorCommandHelp(action: AuthorCommandAction): string {
  return `In the sharing channel, type /wledger-author. Paste the copied ID into the request field. For action, choose ${AUTHOR_COMMAND_ACTION_LABELS[action]}, then send. Only you can see the reply.`
}
