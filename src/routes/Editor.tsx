import React, { useState, useCallback, useEffect, useRef } from 'react'
import { useDropzone, type FileRejection } from 'react-dropzone'
import { PanelLeft, PanelRight, FileText, Upload, Settings, LayoutPanelTop, Layers3, X } from 'lucide-react'
import { useAppStore, type PDFFile } from '../state/store'
import PDFViewer from '../components/PDFViewer'
import PageOrganizer from '../components/PageOrganizer'
import { loadPDFDocument } from '../lib/pdf'
import { workerManager } from '../lib/workerManager'

const Editor: React.FC = () => {
  const [leftPanelOpen, setLeftPanelOpen] = useState(true)
  const [rightPanelOpen, setRightPanelOpen] = useState(true)
  const [activeLeftTab, setActiveLeftTab] = useState('files')
  const [activeRightTab, setActiveRightTab] = useState('properties')
  const [importStatus, setImportStatus] = useState('')
  const [importErrors, setImportErrors] = useState<string[]>([])
  const [isImporting, setIsImporting] = useState(false)
  const importInProgress = useRef(false)

  const {
    files,
    activeFileId,
    addFile,
    updateFile,
    setActiveFile,
    setViewerPage,
    viewerZoom,
    viewerPage,
    viewerFitMode
  } = useAppStore()

  useEffect(() => {
    if (window.innerWidth < 1024) {
      setLeftPanelOpen(false)
      setRightPanelOpen(false)
    }
  }, [])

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

          addFile({
            id: Math.random().toString(36).substring(2, 9),
            name: file.name,
            size: file.size,
            pageCount,
            data,
            lastModified: file.lastModified
          })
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
      setIsImporting(false)
      importInProgress.current = false
    }
  }, [addFile])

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

  const handlePagesChange = useCallback(async (pageIndices: number[]) => {
    if (!selectedFile) return
    const data = await workerManager.extractPages(selectedFile.data, pageIndices)
    const pageCount = await workerManager.getPageCount(data)
    if (pageCount !== pageIndices.length) throw new Error('The edited PDF has an unexpected page count.')
    updateFile(selectedFile.id, { data, pageCount, size: data.byteLength, thumbnail: undefined, lastModified: Date.now() })
    if (useAppStore.getState().activeFileId === selectedFile.id) setViewerPage(1)
  }, [selectedFile, setViewerPage, updateFile])

  const selectedFileAsFile = React.useMemo(() => {
    if (!selectedFile) return undefined

    return new File([new Uint8Array(selectedFile.data)], selectedFile.name, {
      type: 'application/pdf',
      lastModified: selectedFile.lastModified
    })
  }, [selectedFile])

  return (
    <div className="page-shell pt-4">
      <input {...getInputProps({ 'aria-label': 'Upload PDF files' })} />
      <div className="editor-surface flex min-h-[calc(100vh-10rem)] overflow-hidden">
        {leftPanelOpen && (
          <aside className="fixed inset-x-4 bottom-4 top-24 z-20 flex flex-col rounded-[28px] border bg-[color:var(--bg-elevated)] shadow-2xl lg:static lg:inset-auto lg:z-0 lg:w-80 lg:rounded-none lg:border-0 lg:border-r lg:border-[color:var(--line)] lg:bg-transparent lg:shadow-none">
            <div className="flex border-b border-[color:var(--line)]">
              <button
                onClick={() => setActiveLeftTab('files')}
                aria-pressed={activeLeftTab === 'files'}
                className={`flex-1 px-4 py-3 text-sm font-medium border-b-2 ${
                  activeLeftTab === 'files'
                    ? 'border-[color:var(--accent)] text-[color:var(--ink)]'
                    : 'border-transparent text-[color:var(--ink-muted)] hover:text-[color:var(--ink)]'
                }`}
              >
                <LayoutPanelTop className="mr-2 inline-block h-4 w-4" />
                Files
              </button>
              <button
                onClick={() => setActiveLeftTab('pages')}
                aria-pressed={activeLeftTab === 'pages'}
                className={`flex-1 px-4 py-3 text-sm font-medium border-b-2 ${
                  activeLeftTab === 'pages'
                    ? 'border-[color:var(--accent)] text-[color:var(--ink)]'
                    : 'border-transparent text-[color:var(--ink-muted)] hover:text-[color:var(--ink)]'
                }`}
              >
                <Layers3 className="mr-2 inline-block h-4 w-4" />
                Pages
              </button>
              <button type="button" aria-label="Close files and pages panel" onClick={() => setLeftPanelOpen(false)} className="px-3 lg:hidden">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-auto">
              {activeLeftTab === 'files' ? (
                <div className="p-4">
                  <div
                    {...getRootProps()}
                    className={`rounded-[24px] border-2 border-dashed p-6 text-center transition-colors ${
                      isDragActive
                        ? 'border-[color:var(--accent)] bg-[color:var(--bg-strong)]'
                        : 'border-[color:var(--line-strong)] bg-[color:var(--bg-strong)] hover:border-[color:var(--accent)]'
                    }`}
                  >
                    <Upload className="mx-auto mb-2 h-8 w-8 text-[color:var(--ink-muted)]" />
                    <p className="text-sm text-[color:var(--ink-muted)]">
                      {isDragActive ? 'Drop PDF files here' : 'Drag PDF files here'}
                    </p>
                  </div>

                  {files.length > 0 && (
                    <div className="mt-4 space-y-2">
                      <h3 className="text-sm font-semibold text-[color:var(--ink)]">Files ({files.length})</h3>
                      {files.map((file: PDFFile) => (
                        <button
                          key={file.id}
                          aria-pressed={activeFileId === file.id}
                          onClick={() => {
                            if (activeFileId !== file.id) {
                              setViewerPage(1)
                              setActiveFile(file.id)
                            }
                            if (window.innerWidth < 1024) setLeftPanelOpen(false)
                          }}
                          className={`w-full rounded-[20px] border p-3 text-left transition-colors ${
                            activeFileId === file.id
                              ? 'border-[color:var(--accent)] bg-[color:var(--bg-strong)]'
                              : 'border-[color:var(--line)] bg-[color:var(--bg-elevated)] hover:border-[color:var(--accent)]'
                          }`}
                        >
                          <div className="flex items-center">
                            <FileText className="mr-2 h-4 w-4 text-[color:var(--accent)]" />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-[color:var(--ink)]">{file.name}</p>
                              <p className="text-xs text-[color:var(--ink-muted)]">
                                {(file.size / 1024 / 1024).toFixed(1)} MB • {file.pageCount} pages
                              </p>
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <PageOrganizer
                  key={selectedFile?.id}
                  file={selectedFileAsFile}
                  onPagesChange={handlePagesChange}
                />
              )}
            </div>
          </aside>
        )}

        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--line)] px-4 py-3">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setLeftPanelOpen((value) => !value)}
                className="btn btn-secondary h-10 w-10 rounded-full p-0"
                title="Toggle left panel"
                aria-label="Toggle files and pages panel"
                aria-expanded={leftPanelOpen}
              >
                <PanelLeft className="h-4 w-4" />
              </button>
              <div>
                <div className="section-label mb-1">Editor</div>
                <div className="text-sm text-[color:var(--ink-muted)]">
                  {selectedFile ? selectedFile.name : 'No file selected'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button type="button" onClick={open} disabled={isImporting} className="btn btn-secondary">
                <Upload className="h-4 w-4" />
                Add PDFs
              </button>
              <button
                onClick={() => setRightPanelOpen((value) => !value)}
                className="btn btn-secondary h-10 w-10 rounded-full p-0"
                title="Toggle right panel"
                aria-label="Toggle properties panel"
                aria-expanded={rightPanelOpen}
              >
                <PanelRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {importStatus && <p role="status" className="px-4 py-2 text-sm text-[color:var(--ink-muted)]">{importStatus}</p>}
          {importErrors.length > 0 && (
            <ul role="alert" className="space-y-1 px-4 py-2 text-sm text-red-700 dark:text-red-300">
              {importErrors.map((message, index) => <li key={index}>{message}</li>)}
            </ul>
          )}

          <div className="min-h-0 flex-1">
            <PDFViewer
              file={selectedFileAsFile}
              className="h-full"
              onPageChange={(page) => console.log('Page changed to:', page)}
              onZoomChange={(zoom) => console.log('Zoom changed to:', zoom)}
            />
          </div>
        </section>

        {rightPanelOpen && (
          <aside className="fixed inset-x-4 bottom-4 top-24 z-20 flex flex-col rounded-[28px] border bg-[color:var(--bg-elevated)] shadow-2xl lg:static lg:inset-auto lg:z-0 lg:w-80 lg:rounded-none lg:border-0 lg:border-l lg:border-[color:var(--line)] lg:bg-transparent lg:shadow-none">
            <div className="flex border-b border-[color:var(--line)]">
              <button
                onClick={() => setActiveRightTab('properties')}
                className={`flex-1 px-4 py-3 text-sm font-medium border-b-2 ${
                  activeRightTab === 'properties'
                    ? 'border-[color:var(--accent)] text-[color:var(--ink)]'
                    : 'border-transparent text-[color:var(--ink-muted)] hover:text-[color:var(--ink)]'
                }`}
              >
                <Settings className="mr-2 inline-block h-4 w-4" />
                Properties
              </button>
              <button type="button" aria-label="Close properties panel" onClick={() => setRightPanelOpen(false)} className="px-3 lg:hidden">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-4">
              {selectedFile ? (
                <div className="space-y-6">
                  <div>
                    <h4 className="mb-2 text-sm font-semibold text-[color:var(--ink)]">File Information</h4>
                    <div className="space-y-2 text-sm">
                      <div className="flex justify-between gap-3">
                        <span className="text-[color:var(--ink-muted)]">Name</span>
                        <span className="truncate text-right font-mono text-xs text-[color:var(--ink)]">{selectedFile.name}</span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-[color:var(--ink-muted)]">Size</span>
                        <span className="text-[color:var(--ink)]">{(selectedFile.size / 1024 / 1024).toFixed(1)} MB</span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-[color:var(--ink-muted)]">Pages</span>
                        <span className="text-[color:var(--ink)]">{selectedFile.pageCount}</span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-[color:var(--ink-muted)]">Modified</span>
                        <span className="text-[color:var(--ink)]">{new Date(selectedFile.lastModified).toLocaleDateString()}</span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <h4 className="mb-2 text-sm font-semibold text-[color:var(--ink)]">Viewer State</h4>
                    <div className="space-y-2 text-sm">
                      <div className="flex justify-between gap-3">
                        <span className="text-[color:var(--ink-muted)]">Current Page</span>
                        <span className="text-[color:var(--ink)]">{viewerPage}</span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-[color:var(--ink-muted)]">Zoom</span>
                        <span className="text-[color:var(--ink)]">{Math.round(viewerZoom * 100)}%</span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-[color:var(--ink-muted)]">Fit Mode</span>
                        <span className="text-[color:var(--ink)]">{viewerFitMode}</span>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-sm text-[color:var(--ink-muted)]">
                  Select a PDF file to view its properties.
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  )
}

export default Editor
