import { useEffect, useId, useRef, useState } from 'react'
import { Check, Download, FileText, FolderOpen, Plus, X } from 'lucide-react'
import { downloadFile, fileToUint8Array, formatFileSize, isValidPDFFile } from '../lib/fileUtils'
import { loadPDFDocument } from '../lib/pdf'
import { useAppStore, type PDFFile } from '../state/store'
import { RemoveSessionFileButton } from './RemoveSessionFileButton'

const undoDuration = 8000

interface RemovedFile {
  file: PDFFile
  index: number
  wasActive: boolean
  selectionVersion: number
  expiresAt: number
}

export function SessionFilesPanel() {
  const files = useAppStore(state => state.files)
  const activeFileId = useAppStore(state => state.activeFileId)
  const dialogId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const undoRef = useRef<HTMLButtonElement>(null)
  const [isAdding, setIsAdding] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  const [removed, setRemoved] = useState<RemovedFile[]>([])
  const lastRemoved = removed[removed.length - 1]

  useEffect(() => {
    if (!removed.length) return
    const timeout = window.setTimeout(() => {
      const now = Date.now()
      if (lastRemoved && lastRemoved.expiresAt <= now && document.activeElement === undoRef.current) {
        addRef.current?.focus()
      }
      setRemoved(entries => entries.filter(entry => entry.expiresAt > now))
    }, Math.max(0, removed[0].expiresAt - Date.now()))
    return () => window.clearTimeout(timeout)
  }, [lastRemoved, removed])

  const addFiles = async (uploads: File[]) => {
    if (!uploads.length || isAdding) return
    setIsAdding(true)
    setFeedback('')
    setErrors([])
    const selectionVersion = useAppStore.getState().sessionSelectionVersion
    const rejected: string[] = []
    const added: string[] = []

    for (const file of uploads) {
      if (!isValidPDFFile(file)) {
        rejected.push(`${file.name} is not a PDF.`)
        continue
      }
      try {
        const data = await fileToUint8Array(file)
        const pdf = await loadPDFDocument(data)
        const pageCount = pdf.numPages
        await pdf.destroy()
        if (!pageCount) throw new Error('PDF has no pages')
        const id = crypto.randomUUID()
        useAppStore.getState().addFile({
          id, name: file.name, size: file.size, pageCount, data, lastModified: file.lastModified, isUpload: true
        })
        added.push(id)
      } catch {
        rejected.push(`${file.name} could not be opened. Choose a readable, unlocked PDF.`)
      }
    }

    if (added.length) {
      const state = useAppStore.getState()
      const first = added.find(id => state.files.some(file => file.id === id))
      if (first && state.sessionSelectionVersion === selectionVersion && state.activeFileId !== first) {
        state.setViewerPage(1)
        state.setActiveFile(first)
      }
      state.refreshSessionSelection()
      setFeedback(`Added ${added.length} ${added.length === 1 ? 'PDF' : 'PDFs'}.`)
    }
    setErrors(rejected)
    setIsAdding(false)
  }

  const selectFile = (file: PDFFile) => {
    const state = useAppStore.getState()
    if (state.activeFileId !== file.id) state.setViewerPage(1)
    state.setActiveFile(file.id)
    state.refreshSessionSelection()
    setFeedback(`Selected ${file.name}.`)
  }

  const removeFile = (file: PDFFile) => {
    const state = useAppStore.getState()
    const index = state.files.findIndex(entry => entry.id === file.id)
    if (index < 0) return
    if (state.activeFileId === file.id) state.setViewerPage(1)
    state.removeFile(file.id)
    state.refreshSessionSelection()
    setFeedback('')
    setRemoved(entries => [...entries, {
      file, index, wasActive: state.activeFileId === file.id,
      selectionVersion: useAppStore.getState().sessionSelectionVersion,
      expiresAt: Date.now() + undoDuration
    }])
    window.requestAnimationFrame(() => undoRef.current?.focus())
  }

  const undoRemove = () => {
    if (!lastRemoved || lastRemoved.expiresAt <= Date.now()) return
    const { file, index, wasActive, selectionVersion } = lastRemoved
    useAppStore.setState(state => {
      if (state.files.some(entry => entry.id === file.id)) return state
      const restored = [...state.files]
      restored.splice(index, 0, file)
      const activeFileId = !state.activeFileId || (wasActive && selectionVersion === state.sessionSelectionVersion)
        ? file.id : state.activeFileId
      return {
        files: restored,
        activeFileId,
        viewerPage: activeFileId === state.activeFileId ? state.viewerPage : 1
      }
    })
    useAppStore.getState().refreshSessionSelection()
    setRemoved(entries => entries.slice(0, -1))
    setFeedback(`Restored ${file.name}.`)
    window.requestAnimationFrame(() => document.getElementById(`${dialogId}-${file.id}`)?.focus())
  }

  return (
    <>
      <button ref={triggerRef} type="button" className="btn btn-secondary shrink-0 gap-1 px-2 sm:gap-2 sm:px-3"
        aria-label={`Files (${files.length})`} aria-haspopup="dialog" aria-controls={dialogId}
        onClick={() => dialogRef.current?.showModal()}>
        <FolderOpen className="hidden size-4 sm:block" aria-hidden="true" />
        Files
        <span className="rounded-md bg-[color:var(--surface-muted)] px-1 text-xs tabular-nums" aria-hidden="true">
          {files.length > 99 ? '99+' : files.length}
        </span>
      </button>
      <dialog ref={dialogRef} id={dialogId} aria-labelledby={`${dialogId}-title`}
        className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-md border-l border-[color:var(--line)] bg-[color:var(--bg-elevated)] p-0 text-[color:var(--ink)] shadow-xl backdrop:bg-black/45 open:flex open:flex-col"
        onClose={() => triggerRef.current?.focus()}
        onClick={event => {
          if (event.target === event.currentTarget) dialogRef.current?.close()
        }}>
        <header className="flex items-center justify-between gap-3 border-b border-[color:var(--line)] px-4 py-3 sm:px-6">
          <h2 id={`${dialogId}-title`} className="text-xl font-semibold">Session files</h2>
          <button type="button" className="btn btn-ghost size-11 p-0" aria-label="Close files"
            onClick={() => dialogRef.current?.close()}>
            <X className="size-5" aria-hidden="true" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-3 sm:px-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-[color:var(--ink-muted)]">{files.length} {files.length === 1 ? 'PDF' : 'PDFs'} in this tab</span>
            <button ref={addRef} type="button" className="btn btn-primary" disabled={isAdding}
              onClick={() => inputRef.current?.click()}>
              <Plus className="size-4" aria-hidden="true" />
              {isAdding ? 'Opening PDFs...' : 'Add PDFs'}
            </button>
            <input ref={inputRef} type="file" accept=".pdf,application/pdf" className="hidden" multiple
              aria-label="Add PDFs to session" onChange={event => {
                const uploads = Array.from(event.currentTarget.files ?? [])
                event.currentTarget.value = ''
                void addFiles(uploads)
              }} />
          </div>
          <p role="status" className={feedback ? 'mb-2 break-words text-sm text-[color:var(--ink-muted)]' : 'sr-only'}>{feedback}</p>
          {errors.length > 0 && (
            <ul role="alert" className="mb-3 space-y-1 break-words rounded-lg border border-red-300 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:text-red-200">
              {errors.map((error, index) => <li key={index}>{error}</li>)}
            </ul>
          )}
          {files.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[color:var(--line)] p-4 text-sm text-[color:var(--ink-muted)]">
              Add a PDF to use it across tools in this tab.
            </p>
          ) : (
            <ul className="space-y-2">
              {files.map(file => {
                const active = activeFileId === file.id
                return (
                  <li key={file.id} className={`flex min-w-0 items-center gap-1 rounded-xl border p-1 ${active
                    ? 'border-[color:var(--accent)] bg-[color:var(--surface-muted)]'
                    : 'border-[color:var(--line)]'}`}>
                    <button id={`${dialogId}-${file.id}`} type="button" aria-pressed={active}
                      aria-label={`Select ${file.name}`} onClick={() => selectFile(file)}
                      className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg p-2 text-left hover:bg-[color:var(--surface-muted)]">
                      {active ? <Check className="size-4 shrink-0 text-[color:var(--accent)]" aria-hidden="true" />
                        : <FileText className="size-4 shrink-0 text-[color:var(--ink-muted)]" aria-hidden="true" />}
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold" title={file.name}>{file.name}</span>
                        <span className="block text-xs text-[color:var(--ink-muted)]">
                          {active && 'Active / '}{file.requiresPassword
                            ? 'Password protected'
                            : `${file.pageCount} ${file.pageCount === 1 ? 'page' : 'pages'}`} / {formatFileSize(file.size)}
                        </span>
                      </span>
                    </button>
                    <button type="button" aria-label={`Download ${file.name}`} title="Download PDF"
                      className="btn btn-ghost size-11 shrink-0 p-0"
                      onClick={() => downloadFile(file.data, file.name, 'application/pdf')}>
                      <Download className="size-4" aria-hidden="true" />
                    </button>
                    <RemoveSessionFileButton name={file.name} onRemove={() => removeFile(file)} />
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        {lastRemoved && (
          <div className="flex items-center justify-between gap-2 border-t border-[color:var(--line)] bg-[color:var(--surface-muted)] px-4 py-2 sm:px-6">
            <p role="status" className="min-w-0 break-words text-sm">Removed {lastRemoved.file.name}.</p>
            <button ref={undoRef} type="button" className="btn btn-secondary shrink-0" onClick={undoRemove}>Undo</button>
          </div>
        )}
      </dialog>
    </>
  )
}
