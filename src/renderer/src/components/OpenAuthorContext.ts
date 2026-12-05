import { createContext } from 'react'

export const OpenAuthorContext = createContext<((id: string) => void) | null>(null)
