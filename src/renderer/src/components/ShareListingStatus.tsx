import { Button, Stack, Text } from '@mantine/core'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { listingText, type ListingStatus } from '../../../shared/shareListing'
import type { AuthorContext } from '../../../shared/authorHandoff'

export function ShareListingStatus({ context, sessionIdentity, shareId, targetGeneration, onReserved, children }: {
  context: AuthorContext; sessionIdentity: string; shareId: string; targetGeneration: string | null
  onReserved: () => void; children: ReactNode
}) {
  const [status, setStatus] = useState<ListingStatus | null>(null)
  const [attempt, setAttempt] = useState(0), [busy, setBusy] = useState(false)
  const alive = useRef(false)
  useEffect(() => {
    let current = true
    alive.current = true
    void window.api.authorHandoff({ action: 'listing', context, sessionIdentity, shareId, targetGeneration })
      .then(reply => { if (current) setStatus(reply.ok ? reply.value : 'unknown') })
      .catch(() => { if (current) setStatus('unknown') })
    return () => { current = false; alive.current = false }
  }, [context, sessionIdentity, shareId, targetGeneration, attempt])
  async function reserve() {
    setBusy(true)
    try {
      const result = await window.api.authorHandoff({ action: 'share-again', context, sessionIdentity, shareId, targetGeneration })
      if (!alive.current) return
      if (result.ok && result.value === 'author_removed') onReserved()
      else setStatus(result.ok ? result.value : 'unknown')
    } catch { if (alive.current) setStatus('unknown') }
    finally { if (alive.current) setBusy(false) }
  }
  if (status === 'active') return <>{children}</>
  return <Stack gap="xs" align="center" role="status" p="sm">
    <Text size="sm" ta="center">{status ? listingText[status] : 'Checking share status…'}</Text>
    {status === 'author_removed' && <Button size="xs" loading={busy} onClick={reserve}>Share again</Button>}
    {(status === 'unknown' || status === 'cleanup_pending') && <Button size="xs" variant="light" onClick={() => {
      setStatus(null); setAttempt(n => n + 1)
    }}>Check again</Button>}
  </Stack>
}
