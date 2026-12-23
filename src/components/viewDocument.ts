import { createContext, useContext } from 'react'

// Portals share the desk's React tree but controls must stay in their own window.
export const ViewDocument = createContext<Document | null>(null)
export const OrderGadgetScope = createContext(false)
export function useViewDocument() {
  return useContext(ViewDocument) ?? document
}
export function useDraftSource(source: string) {
  return useContext(OrderGadgetScope) ? 'gadget.' + source : source
}
