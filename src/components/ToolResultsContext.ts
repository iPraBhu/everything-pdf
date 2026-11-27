import { createContext, useContext } from 'react'
import { useAppStore, type PDFFile } from '../state/store'

export const ToolResultsContext = createContext<(id: string) => void>(() => undefined)

export function usePublishToolResult() {
  const reportResult = useContext(ToolResultsContext)
  const addFile = useAppStore(state => state.addFile)

  return (file: PDFFile) => {
    addFile(file)
    reportResult(file.id)
  }
}
