import { useCallback, useMemo, useState } from 'react'
import { useDropzone, type FileRejection } from 'react-dropzone'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  CloudUpload,
  LockKeyhole,
  FileText,
  Layers,
  Minimize,
  ScanLine,
  SplitSquareHorizontal
} from 'lucide-react'
import { useAppStore } from '../state/store'
import { fileToUint8Array, formatFileSize } from '../lib/fileUtils'
import { loadPDFDocument, getPageThumbnail } from '../lib/pdf'
import type { PDFFile } from '../state/store'
import { RemoveSessionFileButton } from '../components/RemoveSessionFileButton'

export function Home() {
  const navigate = useNavigate()
  const { addFile, files, removeFile, setActiveFile } = useAppStore()
  const [uploadErrors, setUploadErrors] = useState<string[]>([])
  const [uploadStatus, setUploadStatus] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  const onDrop = useCallback(async (acceptedFiles: File[], rejectedFiles: FileRejection[]) => {
    const errors = rejectedFiles.map(({ file }) => `Choose a PDF file instead of ${file.name}.`)
    setUploadErrors(errors)
    setUploadStatus('')
    setIsLoading(true)
    let loaded = 0

    try {
      for (const file of acceptedFiles) {
        try {
          const data = await fileToUint8Array(file)
          const doc = await loadPDFDocument(data)
          try {
            if (doc.numPages < 1) throw new Error('PDF has no pages.')
            const thumbnail = await doc.getPage(1).then(page => getPageThumbnail(page)).catch(() => undefined)
            const pdfFile: PDFFile = {
              id: crypto.randomUUID(),
              name: file.name,
              size: file.size,
              pageCount: doc.numPages,
              data,
              lastModified: file.lastModified,
              thumbnail,
              isUpload: true
            }
            addFile(pdfFile)
            if (!loaded) setActiveFile(pdfFile.id)
            loaded += 1
          } finally {
            await doc.destroy()
          }
        } catch (error) {
          console.error('Failed to load PDF:', error)
          setUploadErrors(previous => [...previous, `${file.name} could not be opened. Choose a readable, unlocked PDF.`])
        }
      }
      if (loaded) setUploadStatus(`${loaded} PDF ${loaded === 1 ? 'added' : 'files added'} to your session.`)
    } finally {
      setIsLoading(false)
    }
  }, [addFile, setActiveFile])

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop,
    accept: { 'application/pdf': ['.pdf'] },
    multiple: true,
    noClick: true,
    noKeyboard: true,
    disabled: isLoading
  })

  const stats = useMemo(() => {
    const totalPages = files.reduce((sum, file) => sum + file.pageCount, 0)
    const totalSize = files.reduce((sum, file) => sum + file.size, 0)

    return [
      { label: 'Loaded files', value: String(files.length) },
      { label: 'Pages in session', value: String(totalPages || 0) },
      { label: 'total', value: files.length > 0 ? formatFileSize(totalSize) : '0 B' }
    ]
  }, [files])

  return (
    <div className="page-shell home-page">
      <section className="home-hero" aria-labelledby="home-heading">
        <div className="home-intro">
          <h1 id="home-heading">Get your PDFs<br className="hidden sm:block" /> in order.</h1>
          <p>Merge, split, edit, and convert PDFs in your browser.</p>
          <button onClick={() => navigate('/tools')} className="btn home-browse">
            Browse PDF tools <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="home-upload-wrap">
          <div {...getRootProps()} className={`home-upload ${isDragActive ? 'home-upload-active' : ''}`} aria-busy={isLoading}>
            <input {...getInputProps({ 'aria-label': 'PDF files' })} />
            <div className="upload-paper" aria-hidden="true"><CloudUpload className="h-8 w-8" /></div>
            <h2>{isDragActive ? 'Drop PDFs here' : 'Open your PDFs'}</h2>
            <p>Drop files here, or choose one or more PDFs.</p>
            <button type="button" onClick={open} disabled={isLoading} className={`btn home-upload-button ${files.length ? 'btn-secondary' : 'btn-primary'}`}>
              {isLoading ? 'Opening PDFs...' : files.length ? 'Add more PDFs' : 'Choose PDFs'}
            </button>
            <div className="home-privacy"><LockKeyhole className="h-3.5 w-3.5" aria-hidden="true" /> Processed on this device</div>
          </div>
          <p role="status" className="home-upload-status [overflow-wrap:anywhere]">{isLoading ? 'Opening PDFs...' : uploadStatus}</p>
          {uploadErrors.length > 0 && (
            <ul role="alert" className="mt-2 space-y-1 rounded-lg border border-red-300 bg-white px-3 py-2 text-sm text-red-800 [overflow-wrap:anywhere] dark:border-red-800 dark:bg-red-950 dark:text-red-200">
              {uploadErrors.map((message, index) => <li key={index}>{message}</li>)}
            </ul>
          )}
          {files.length > 0 && (
            <button type="button" onClick={() => navigate('/tools')} disabled={isLoading} className="btn btn-primary mt-3 w-full sm:w-auto">
              Choose a tool <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </section>

      {files.length > 0 && (
        <section className="card mt-8 p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-3xl text-[color:var(--ink)]">Session files</h2>
            </div>
            <button type="button" onClick={() => navigate('/tools?tool=organize-pages')} className="btn btn-ghost">
              Organize pages
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <p className="mb-4 text-sm text-[color:var(--ink-muted)]">
            {stats.map(item => `${item.value} ${item.label.toLowerCase()}`).join(' / ')}
          </p>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {files.map((file) => (
              <div key={file.id} className="card flex min-w-0 items-center gap-1 p-2">
                <button type="button"
                  onClick={() => {
                    setActiveFile(file.id)
                    navigate(`/tools?source=${encodeURIComponent(file.id)}`)
                  }}
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg p-2 text-left hover:bg-[color:var(--surface-muted)]">
                  {file.thumbnail ? (
                    <img src={file.thumbnail} alt="" className="h-10 w-8 shrink-0 rounded border object-cover" />
                  ) : (
                    <FileText className="size-5 shrink-0 text-[color:var(--accent)]" aria-hidden="true" />
                  )}
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-[color:var(--ink)]">{file.name}</span>
                    <span className="mt-0.5 block text-xs text-[color:var(--ink-muted)]">{file.pageCount} {file.pageCount === 1 ? 'page' : 'pages'} / {formatFileSize(file.size)}</span>
                  </span>
                </button>
                <RemoveSessionFileButton name={file.name} onRemove={() => {
                  removeFile(file.id)
                  setUploadStatus(`Removed ${file.name} from the session.`)
                }} />
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="home-actions" aria-labelledby="common-tools">
        <div className="home-section-heading">
          <h2 id="common-tools">Common tasks</h2>
          <button onClick={() => navigate('/tools')} className="btn btn-ghost">
            All tools <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="home-task-grid">
          {[
            { name: 'Merge PDFs', detail: 'Combine files in the order you choose.', route: '/tools?tool=merge', icon: Layers, tone: '' },
            { name: 'Compress PDF', detail: 'Reduce the size of a PDF.', route: '/tools?tool=compress', icon: Minimize, tone: '' },
            { name: 'Split PDF', detail: 'Save ranges as separate files.', route: '/tools?tool=split', icon: SplitSquareHorizontal, tone: 'home-task-blue' },
            { name: 'Make searchable', detail: 'Add searchable text to scans.', route: '/tools?tool=searchable-pdf', icon: ScanLine, tone: 'home-task-green' },
            { name: 'Convert to PDF', detail: 'Turn images, text, and DOCX into PDFs.', route: '/tools?tool=convert-to-pdf', icon: FileText, tone: 'home-task-amber' }
          ].map(({ icon: Icon, ...item }) => (
            <button key={item.name} onClick={() => navigate(item.route)} className="home-task">
              <span className={`home-task-icon ${item.tone}`}><Icon className="h-5 w-5" aria-hidden="true" /></span>
              <ArrowRight className="home-task-arrow h-4 w-4" aria-hidden="true" />
              <h3>{item.name}</h3>
              <p>{item.detail}</p>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}
