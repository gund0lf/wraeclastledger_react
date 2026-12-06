export function validShareNotes(value: unknown): value is string
export function formatShareNotes(notes: string): string
export function packQuotedNotes(raw: string): string
export function multilineShareNotes(raw: string): string | null
export function readShareNotes(raw: string): string | null
export function discordNoteText(notes: string): string
export function quotedNoteText(notes: string): string
export function cardDecorationParts(text: string): string[]
export function displayShareNotes(raw: string): string
