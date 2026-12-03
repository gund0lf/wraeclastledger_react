import { useEffect, useState } from 'react'
import type { EditorCapabilities } from '../../../shared/authorHandoff'

const unavailable: EditorCapabilities = { removal: false, corrections: false, details: false }

export function useEditorCapabilities(enabled: boolean) {
  const [capabilities, setCapabilities] = useState<EditorCapabilities | null>(null)
  useEffect(() => {
    let current = true
    if (enabled) void window.api.authorHandoff({ action: 'editor-capabilities' }).then(reply => {
      if (current) setCapabilities(reply.ok ? reply.value : unavailable)
    }).catch(() => { if (current) setCapabilities(unavailable) })
    return () => { current = false; setCapabilities(null) }
  }, [enabled])
  const resolved = enabled ? capabilities : null
  return { ...(resolved ?? unavailable), loaded: resolved !== null }
}
