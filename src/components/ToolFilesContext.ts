import { createContext, useContext, useEffect, useRef } from 'react'
import { isValidPDFFile } from '../lib/fileUtils'
import { loadPDFDocument } from '../lib/pdf'
import { useAppStore, type PDFFile } from '../state/store'

export const ToolFilesContext = createContext<{ files: PDFFile[]; onManualInput: () => void }>({
  files: [],
  onManualInput: () => undefined
})

let latestUpload = 0

async function rememberUploads(inputs: ArrayLike<File>) {
  const upload = ++latestUpload
  const { activeFileId: previousActiveId, sessionSelectionVersion: previousSelection } = useAppStore.getState()
  let firstId: string | undefined
  for (const file of Array.from(inputs).filter(isValidPDFFile)) {
    try {
      const data = new Uint8Array(await file.arrayBuffer())
      const findExisting = () => useAppStore.getState().files.find(entry =>
        entry.name === file.name && entry.size === data.length &&
        entry.data.every((byte, index) => byte === data[index]))
      const existing = findExisting()
      if (existing) {
        firstId ??= existing.id
        continue
      }
      const doc = await loadPDFDocument(data)
      const pageCount = doc.numPages
      await doc.destroy()
      if (!pageCount) continue
      const concurrentMatch = findExisting()
      if (concurrentMatch) {
        firstId ??= concurrentMatch.id
        continue
      }
      const id = crypto.randomUUID()
      useAppStore.getState().addFile({ id, data, name: file.name, size: file.size, pageCount, lastModified: file.lastModified, isUpload: true })
      firstId ??= id
    } catch {
      // The tool loader reports why an unreadable input cannot be used.
    }
  }
  const { activeFileId, files, sessionSelectionVersion, setActiveFile } = useAppStore.getState()
  if (upload === latestUpload && activeFileId === previousActiveId && sessionSelectionVersion === previousSelection &&
      firstId && files.some(file => file.id === firstId)) {
    setActiveFile(firstId)
  }
}

export function useToolFiles(loadFiles: (files: ArrayLike<File>) => void | Promise<void>) {
  const { files: inputs, onManualInput } = useContext(ToolFilesContext)
  const loaded = useRef(false)
  useEffect(() => {
    if (loaded.current || !inputs.length) return
    loaded.current = true
    void loadFiles(inputs.map(file => new File([new Uint8Array(file.data)], file.name, {
      type: 'application/pdf',
      lastModified: file.lastModified
    })))
  }, [inputs, loadFiles])

  return (uploads: ArrayLike<File>) => {
    loaded.current = true
    const files = Array.from(uploads, file => file.type !== 'application/pdf' && isValidPDFFile(file)
      ? new File([file], file.name, { type: 'application/pdf', lastModified: file.lastModified })
      : file)
    onManualInput()
    void rememberUploads(files)
    return loadFiles(files)
  }
}

export function useToolFile(loadFile: (file: File) => void | Promise<void>) {
  const load = useToolFiles(files => {
    if (files[0]) return loadFile(files[0])
  })
  return (file: File) => { void load([file]) }
}
