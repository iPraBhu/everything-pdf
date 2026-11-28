import React, { useState, useCallback, useEffect, useRef } from 'react'
import { useDropzone, type FileRejection } from 'react-dropzone'
import { ArrowLeft, Eye, FileText, FolderOpen, Info, Layers3, PanelRight, Upload } from 'lucide-react'
import { useAppStore, type PDFFile } from '../state/store'
import PDFViewer from '../components/PDFViewer'
import PageOrganizer from '../components/PageOrganizer'
import { loadPDFDocument } from '../lib/pdf'
import { workerManager } from '../lib/workerManager'
import { formatFileSize } from '../lib/fileUtils'
import { RemoveSessionFileButton } from '../components/RemoveSessionFileButton'
import { Link } from 'react-router-dom'

type PageVersion = Pick<PDFFile, 'data' | 'pageCount' | 'size' | 'thumbnail' | 'lastModified'>
type PageHistory = { current: Uint8Array; past: PageVersion[]; future: PageVersion[] }
const pageHistoryLimit = 5

function OrganizePages({ onBack }: { onBack?: () => void }) {
  const [showDetails, setShowDetails] = useState(false)
  const [activeLeftTab, setActiveLeftTab] = useState<'files' | 'pages'>('files')
  const [mobileSection, setMobileSection] = useState<'preview' | 'files' | 'pages' | 'details'>('preview')
  const [importStatus, setImportStatus] = useState('')
  const [importErrors, setImportErrors] = useState<string[]>([])
  const [isImporting, setIsImporting] = useState(false)
  const [pageHistories, setPageHistories] = useState(new Map<string, PageHistory>())
  const [savingFiles, setSavingFiles] = useState(new Set<string>())
  const importInProgress = useRef(false)
  const editsInProgress = useRef(new Set<string>())

  const {
    files,
    activeFileId,
    addFile,
    removeFile,
    updateFile,
    setActiveFile,
    setViewerPage,
    viewerZoom,
    viewerPage
  } = useAppStore()

  const onDrop = useCallback(async (acceptedFiles: File[], fileRejections: FileRejection[]) => {
    if (importInProgress.current) return
    importInProgress.current = true
    setIsImporting(true)
    setImportStatus('')
    const errors = fileRejections.map(({ file }) => `${file.name}: Choose a PDF file.`)
    setImportErrors(errors)
    let loadedCount = 0

    try {
      for (const file of acceptedFiles) {
        setImportStatus(`Opening ${file.name}...`)
        try {
          const data = new Uint8Array(await file.arrayBuffer())
          const document = await loadPDFDocument(data)
          const pageCount = document.numPages
          await document.destroy()
          if (pageCount < 1) {
            errors.push(`${file.name}: This PDF has no pages. Choose a PDF with at least one page.`)
            continue
          }

          const id = crypto.randomUUID()
          addFile({
            id,
            name: file.name,
            size: file.size,
            pageCount,
            data,
            lastModified: file.lastModified,
            isUpload: true
          })
          if (!loadedCount) setActiveFile(id)
          loadedCount++
        } catch (error) {
          const needsPassword = error instanceof Error && /password/i.test(error.message)
          errors.push(needsPassword
            ? `${file.name}: Open an unlocked copy of this password-protected PDF.`
            : `${file.name}: This PDF could not be opened. Try a readable copy.`)
        }
      }
    } finally {
      setImportErrors([...errors])
      setImportStatus(loadedCount ? `Opened ${loadedCount} ${loadedCount === 1 ? 'PDF' : 'PDFs'}.` : '')
      if (loadedCount) setMobileSection('preview')
      setIsImporting(false)
      importInProgress.current = false
    }
  }, [addFile, setActiveFile])

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop,
    accept: {
      'application/pdf': ['.pdf']
    },
    multiple: true,
    disabled: isImporting,
    noClick: true,
    noKeyboard: true
  })

  const selectedFile = files.find((file: PDFFile) => file.id === activeFileId)
  const history = selectedFile && pageHistories.get(selectedFile.id)
  const currentHistory = history?.current === selectedFile?.data ? history : undefined

  const commitPageVersion = useCallback((id: string, version: PageVersion, past: PageVersion[], future: PageVersion[]) => {
    setPageHistories(previous => new Map(previous).set(id, { current: version.data, past, future }))
    updateFile(id, {
      data: version.data,
      pageCount: version.pageCount,
      size: version.size,
      thumbnail: version.thumbnail,
      lastModified: version.lastModified
    })
    if (useAppStore.getState().activeFileId === id) setViewerPage(1)
  }, [setViewerPage, updateFile])

  const handlePagesChange = useCallback(async (pageIndices: number[]) => {
    if (!selectedFile || editsInProgress.current.has(selectedFile.id)) return
    const { id } = selectedFile
    if (useAppStore.getState().files.find(file => file.id === id)?.data !== selectedFile.data) return
    editsInProgress.current.add(id)
    setSavingFiles(new Set(editsInProgress.current))
    try {
      const data = await workerManager.extractPages(selectedFile.data, pageIndices)
      const pageCount = await workerManager.getPageCount(data)
      if (pageCount !== pageIndices.length) throw new Error('The edited PDF has an unexpected page count.')
      if (useAppStore.getState().files.find(file => file.id === id)?.data !== selectedFile.data) {
        throw new Error('The original PDF changed while editing.')
      }
      const past = [...(currentHistory?.past ?? []), selectedFile].slice(-pageHistoryLimit)
      commitPageVersion(id, { data, pageCount, size: data.byteLength, lastModified: Date.now() }, past, [])
    } finally {
      editsInProgress.current.delete(id)
      setSavingFiles(new Set(editsInProgress.current))
    }
  }, [commitPageVersion, currentHistory, selectedFile])

  const restorePageVersion = useCallback((direction: 'undo' | 'redo') => {
    if (!selectedFile || !currentHistory || editsInProgress.current.has(selectedFile.id)) return
    const { id } = selectedFile
    if (useAppStore.getState().files.find(file => file.id === id)?.data !== selectedFile.data) return
    const { past, future } = currentHistory
    if (direction === 'undo') {
      const version = past[past.length - 1]
      if (version) commitPageVersion(id, version, past.slice(0, -1), [selectedFile, ...future])
    } else {
      const [version, ...remaining] = future
      if (version) commitPageVersion(id, version, [...past, selectedFile], remaining)
    }
  }, [commitPageVersion, currentHistory, selectedFile])

  const canUndo = !!currentHistory?.past.length
  const canRedo = !!currentHistory?.future.length
  const isSaving = !!selectedFile && savingFiles.has(selectedFile.id)
  useEffect(() => {
    if (isSaving || (!canUndo && !canRedo)) return
    const handleHistoryShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || (!event.ctrlKey && !event.metaKey)) return
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')) return
      const key = event.key.toLowerCase()
      if (canUndo && key === 'z' && !event.shiftKey) {
        event.preventDefault()
        restorePageVersion('undo')
      } else if (canRedo && ((key === 'z' && event.shiftKey) || key === 'y')) {
        event.preventDefault()
        restorePageVersion('redo')
      }
    }
    window.addEventListener('keydown', handleHistoryShortcut)
    return () => window.removeEventListener('keydown', handleHistoryShortcut)
  }, [canRedo, canUndo, isSaving, restorePageVersion])

  const selectedFileAsFile = React.useMemo(() => {
    if (!selectedFile || selectedFile.requiresPassword) return undefined

    return new File([new Uint8Array(selectedFile.data)], selectedFile.name, {
      type: 'application/pdf',
      lastModified: selectedFile.lastModified
    })
  }, [selectedFile])


  const mobileTabs = [
    { id: 'preview', label: 'Preview', icon: Eye },
    { id: 'files', label: 'Files', icon: FolderOpen },
    { id: 'pages', label: 'Pages', icon: Layers3 },
    { id: 'details', label: 'Details', icon: Info }
  ] as const

  return (
    <div className="page-shell pt-4">
      <input {...getInputProps({ 'aria-label': 'Upload PDF files' })} />
      {onBack && (
        <button type="button" onClick={onBack} className="btn btn-secondary mb-4">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Browse PDF tools
        </button>
      )}
      <header className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-3xl text-[color:var(--ink)] sm:text-4xl">Organize Pages</h1>
          <p className="mt-1 text-sm text-[color:var(--ink-muted)]">Preview, reorder, duplicate, or delete PDF pages.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setShowDetails(value => !value)} className="btn btn-secondary hidden min-h-11 lg:inline-flex" aria-expanded={showDetails}>
            <PanelRight className="h-4 w-4" aria-hidden="true" />
            Details
          </button>
          <button type="button" onClick={open} disabled={isImporting} className="btn btn-primary min-h-11">
            <Upload className="h-4 w-4" aria-hidden="true" />
            Add PDFs
          </button>
        </div>
      </header>

      {importStatus && <p role="status" className="mb-2 text-sm text-[color:var(--ink-muted)] [overflow-wrap:anywhere]">{importStatus}</p>}
      {importErrors.length > 0 && (
        <ul role="alert" className="mb-2 space-y-1 rounded-lg border border-red-300 px-3 py-2 text-sm text-red-800 [overflow-wrap:anywhere] dark:text-red-200">
          {importErrors.map((message, index) => <li key={index}>{message}</li>)}
        </ul>
      )}

      <div role="group" aria-label="Organizer view" className="mb-3 grid grid-cols-4 gap-1 rounded-xl border bg-[color:var(--bg-elevated)] p-1 lg:hidden">
        {mobileTabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={mobileSection === id}
            onClick={() => {
              setMobileSection(id)
              if (id === 'files' || id === 'pages') setActiveLeftTab(id)
            }}
            className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-1 text-xs font-semibold sm:text-sm ${mobileSection === id
              ? 'bg-[color:var(--surface-muted)] text-[color:var(--accent)]'
              : 'text-[color:var(--ink-muted)]'}`}
          >
            <Icon className="hidden h-4 w-4 min-[375px]:block" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      <div className="editor-surface min-w-0 overflow-hidden lg:h-[calc(100dvh-13rem)] lg:min-h-[30rem] lg:flex">
        <aside
          aria-label="Files and pages"
          className={`${mobileSection === 'files' || mobileSection === 'pages' ? 'flex' : 'hidden'} min-w-0 flex-col bg-[color:var(--bg-elevated)] lg:flex lg:w-64 lg:shrink-0 lg:border-r xl:w-72`}
        >
          <div role="group" aria-label="Document navigation" className="hidden gap-1 border-b p-2 lg:flex">
            {mobileTabs.filter(tab => tab.id === 'files' || tab.id === 'pages').map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveLeftTab(id)
                  setMobileSection(id)
                }}
                aria-pressed={activeLeftTab === id}
                className={`btn min-h-11 flex-1 ${activeLeftTab === id ? 'bg-[color:var(--surface-muted)] text-[color:var(--accent)]' : 'btn-ghost'}`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          <div className="min-h-0 min-w-0 flex-1 overflow-auto">
            {activeLeftTab === 'files' ? (
              <div className="space-y-3 p-4">
                <h2 className="text-sm font-semibold text-[color:var(--ink)]">Session files <span className="text-[color:var(--ink-muted)]">({files.length})</span></h2>
                <div
                  {...getRootProps()}
                  className={`rounded-xl border border-dashed p-4 text-center text-sm text-[color:var(--ink-muted)] ${isDragActive ? 'border-[color:var(--accent)] bg-[color:var(--surface-muted)]' : 'bg-[color:var(--bg-strong)]'}`}
                >
                  <span className="hidden sm:inline">{isDragActive ? 'Release to add PDFs' : 'Drop PDF files here'}</span>
                  <span className="sm:hidden">Use Add PDFs to open a document.</span>
                </div>
                {files.map((file: PDFFile) => (
                  <div key={file.id} className={`flex min-w-0 items-center gap-1 rounded-xl border px-1 ${activeFileId === file.id
                    ? 'border-[color:var(--accent)] bg-[color:var(--surface-muted)]'
                    : 'bg-[color:var(--bg-elevated)] hover:border-[color:var(--accent)]'}`}>
                    <button
                      type="button"
                      aria-pressed={activeFileId === file.id}
                      onClick={() => {
                        if (activeFileId !== file.id) {
                          setViewerPage(1)
                          setActiveFile(file.id)
                        }
                        if (window.innerWidth < 1024) setMobileSection('preview')
                      }}
                      className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg p-2 text-left"
                    >
                      <FileText className="h-4 w-4 shrink-0 text-[color:var(--accent)]" aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-[color:var(--ink)]">{file.name}</span>
                        <span className="block text-xs text-[color:var(--ink-muted)]">{formatFileSize(file.size)}, {file.pageCount} pages</span>
                      </span>
                    </button>
                    <RemoveSessionFileButton name={file.name} onRemove={() => {
                      setPageHistories(previous => {
                        const next = new Map(previous)
                        next.delete(file.id)
                        return next
                      })
                      removeFile(file.id)
                      setImportStatus(`Removed ${file.name} from the session.`)
                    }} />
                  </div>
                ))}
              </div>
            ) : (
              <PageOrganizer
                key={selectedFile?.id}
                file={selectedFileAsFile}
                isSaving={isSaving}
                onPagesChange={handlePagesChange}
                onUndo={canUndo ? () => restorePageVersion('undo') : undefined}
                onRedo={canRedo ? () => restorePageVersion('redo') : undefined}
              />
            )}
          </div>
        </aside>

        <section aria-label="Document preview" className={`${mobileSection === 'preview' ? 'flex' : 'hidden'} min-w-0 flex-1 flex-col lg:flex`}>
          <div className="min-w-0 border-b bg-[color:var(--bg-elevated)] px-4 py-3">
            <p className="truncate text-sm font-semibold text-[color:var(--ink)]">{selectedFile?.name ?? 'Document preview'}</p>
            {selectedFile && <p className="mt-0.5 text-xs text-[color:var(--ink-muted)]">{selectedFile.pageCount} pages</p>}
          </div>
          {selectedFileAsFile ? (
            <div className="min-h-0 min-w-0 flex-1 lg:overflow-hidden">
              <PDFViewer file={selectedFileAsFile} className="lg:h-full" />
            </div>
          ) : (
            <div className="grid flex-1 place-items-center bg-[color:var(--bg-strong)] px-5 py-14 text-center sm:min-h-[24rem]">
              <div>
                <div className="mx-auto mb-5 grid size-14 place-items-center rounded-2xl border bg-[color:var(--bg-elevated)] text-[color:var(--accent)]">
                  <FileText className="size-7" aria-hidden="true" />
                </div>
                {selectedFile?.requiresPassword ? (
                  <>
                    <h2 className="text-xl text-[color:var(--ink)]">This PDF requires a password</h2>
                    <Link className="btn btn-primary mt-3" to={`/tools?tool=decrypt&source=${encodeURIComponent(selectedFile.id)}`}>Open Decrypt PDF</Link>
                  </>
                ) : (
                  <>
                    <h2 className="text-xl text-[color:var(--ink)]">Open a PDF to begin</h2>
                    <p className="mt-2 max-w-xs text-sm text-[color:var(--ink-muted)]">View pages, change their order, and download the updated document.</p>
                  </>
                )}
              </div>
            </div>
          )}
        </section>

        <aside
          aria-label="Document details"
          className={`${mobileSection === 'details' ? 'block' : 'hidden'} ${showDetails ? 'lg:block' : 'lg:hidden'} min-w-0 bg-[color:var(--bg-elevated)] p-4 lg:w-60 lg:shrink-0 lg:overflow-auto lg:border-l`}
        >
          <h2 className="mb-4 text-sm font-semibold text-[color:var(--ink)]">Document details</h2>
          {selectedFile ? (
            <dl className="space-y-3 text-sm">
              {[
                ['Name', selectedFile.name],
                ['Size', formatFileSize(selectedFile.size)],
                ['Pages', selectedFile.pageCount],
                ['Modified', new Date(selectedFile.lastModified).toLocaleDateString()],
                ['Current page', viewerPage],
                ['Zoom', `${Math.round(viewerZoom * 100)}%`]
              ].map(([label, value]) => (
                <div key={label} className="border-b pb-3">
                  <dt className="text-xs text-[color:var(--ink-muted)]">{label}</dt>
                  <dd className="mt-0.5 break-words text-[color:var(--ink)]">{value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-sm text-[color:var(--ink-muted)]">Open a PDF to view its details.</p>
          )}
        </aside>
      </div>
    </div>
  )
}

export default OrganizePages
