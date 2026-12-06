// Stored readable exports use one field line per value. Keep multiline Notes
// separate from setup and operation labels until the card has been formatted.
const encodedLine = /^📋 \*\*Notes \(lines\):\*\* ([A-Za-z0-9+/=]+)$/m;
const quotedBlock = /^(?:📋|<a?:wl(?:_notes)?:\d+>) \*\*Notes:\*\*\r?\n(> [^\r\n]*(?:\r?\n> [^\r\n]*)*)/m;

export function validShareNotes(value) {
  return typeof value === 'string' && value.length <= 8000 && !/[\r\u0000-\u0008\u000b-\u001f\u007f]/.test(value);
}

export function formatShareNotes(notes) {
  if (!notes.includes('\n')) return '📋 **Notes:** ' + notes;
  const bytes = new TextEncoder().encode(notes);
  return '📋 **Notes (lines):** ' + btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
}

export function packQuotedNotes(raw) {
  return raw.replace(quotedBlock, (original, lines) => {
    const notes = lines.split(/\r?\n/).map(line => line.slice(2)).join('\n');
    return validShareNotes(notes) && notes.includes('\n') ? formatShareNotes(notes) : original;
  });
}

export function multilineShareNotes(raw) {
  const match = raw.match(encodedLine);
  if (!match || match[1].length > 32000) return null;
  try {
    const bytes = Uint8Array.from(atob(match[1]), byte => byte.charCodeAt(0));
    const notes = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return validShareNotes(notes) && notes.includes('\n') ? notes : null;
  } catch {
    return null;
  }
}

// Read the author's value before stripping Markdown and emoji from field labels.
export function readShareNotes(raw) {
  const multiline = multilineShareNotes(raw);
  if (multiline !== null) return multiline;
  const inline = raw.match(/^[ \t]*(?:📋\uFE0F?|<a?:[\w]+:\d+>|\[notes\])?[ \t]*(?:\*\*Notes:\*\*|Notes:)[ \t]*([^\r\n]*)/im);
  return inline ? inline[1].trim() : null;
}

// Compact blank paragraphs only for the visible Discord excerpt.
export function discordNoteText(notes) {
  return notes.replace(/\n(?:[^\S\r\n]*\n)+/g, '\n\n');
}

export function quotedNoteText(notes) {
  return discordNoteText(notes).split('\n').map(line => '> ' + line).join('\n');
}

// Odd segments contain authored text. Card decoration applies to even segments.
export function cardDecorationParts(text) {
  return text.split(/(^> [^\n]*|(?<=^\uD83D\uDCCB \*\*Notes:\*\* )[^\n]+)/gm);
}

export function displayShareNotes(raw) {
  const notes = multilineShareNotes(raw);
  if (notes === null) return raw;
  return raw.replace(encodedLine, () => '📋 **Notes:**\n' + quotedNoteText(notes));
}
