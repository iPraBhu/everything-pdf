import { useCallback, useMemo, useState } from 'react'
import { useDropzone, type FileRejection } from 'react-dropzone'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  CloudUpload,
  Eye,
  FileText,
  Layers,
  ScanLine,
  SplitSquareHorizontal
} from 'lucide-react'
import { useAppStore } from '../state/store'
import { BrandMark } from '../components/BrandMark'
import { fileToUint8Array, formatFileSize } from '../lib/fileUtils'
import { loadPDFDocument, getPageThumbnail } from '../lib/pdf'
import type { PDFFile } from '../state/store'

export function Home() {
  const navigate = useNavigate()
  const { addFile, files, setActiveFile } = useAppStore()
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
              thumbnail
            }
            addFile(pdfFile)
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
  }, [addFile])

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
    <div className="page-shell">
      <section className="hero-panel mb-8 p-5 sm:p-8">
        <div className="grid items-center gap-8 lg:grid-cols-2">
          <div>
            <BrandMark className="mb-4 h-12 w-12" />
            <h1 className="text-balance text-4xl leading-none text-[color:var(--ink)] sm:text-6xl">
              Your PDF workbench
            </h1>
            <p className="mt-4 max-w-lg text-base leading-7 text-[color:var(--ink-muted)]">
              Organize, edit, and export PDFs in your browser. Your files stay on this device.
            </p>
            <button onClick={() => navigate('/tools')} className="btn btn-secondary mt-5">
              Browse PDF tools <ArrowRight className="h-4 w-4" />
            </button>
          </div>
          <div>
            <div {...getRootProps()} className={`rounded-[26px] border-2 border-dashed p-6 text-center sm:p-8 ${isDragActive ? 'border-[color:var(--accent)] bg-[color:var(--surface-muted)]' : 'border-[color:var(--line-strong)] bg-[color:var(--bg-elevated)]'}`} aria-busy={isLoading}>
              <input {...getInputProps({ 'aria-label': 'PDF files' })} />
              <CloudUpload className="mx-auto mb-3 h-9 w-9 text-[color:var(--accent)]" aria-hidden="true" />
              <h2 className="text-2xl text-[color:var(--ink)]">{isDragActive ? 'Drop PDFs to add them' : 'Add PDFs'}</h2>
              <p className="mb-4 mt-2 text-sm text-[color:var(--ink-muted)]">Drag in one or more PDFs, or choose files.</p>
              <button type="button" onClick={open} disabled={isLoading} className="btn btn-primary">
                {isLoading ? 'Opening PDFs...' : 'Choose PDFs'}
              </button>
            </div>
            <p role="status" className="mt-2 text-sm text-[color:var(--ink)]">{isLoading ? 'Opening PDFs...' : uploadStatus}</p>
            {uploadErrors.length > 0 && (
              <ul role="alert" className="mt-2 space-y-1 rounded-xl border border-red-300 p-3 text-sm text-red-800 dark:text-red-200">
                {uploadErrors.map((message, index) => <li key={index}>{message}</li>)}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section className="mb-6">
          <div className="mb-4 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-3xl text-[color:var(--ink)]">Open a common workflow</h2>
            </div>
          <button onClick={() => navigate('/tools')} className="btn btn-ghost hidden sm:inline-flex">
            All tools
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { name: 'Open & Review', detail: 'View pages, zoom, and inspect file structure.', route: '/tools?tool=view', icon: Eye },
            { name: 'Merge PDFs', detail: 'Assemble multiple PDFs into one delivery set.', route: '/tools?tool=merge', icon: Layers },
            { name: 'Split by Sections', detail: 'Break documents into ranges or smart sections.', route: '/tools?tool=smart-split', icon: SplitSquareHorizontal },
            { name: 'Recognize Text', detail: 'Extract text and make scans searchable.', route: '/tools?tool=ocr', icon: ScanLine }
          ].map((item) => {
            const Icon = item.icon
            return (
              <button key={item.name} onClick={() => navigate(item.route)} className="tool-tile">
                <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-[16px] border border-[color:var(--line)] bg-white/65 dark:bg-white/5">
                  <Icon className="h-5 w-5 text-[color:var(--accent)]" />
                </div>
                <h3 className="mb-2 text-xl text-[color:var(--ink)]">{item.name}</h3>
                <p className="text-sm leading-6 text-[color:var(--ink-muted)]">{item.detail}</p>
              </button>
            )
          })}
        </div>
      </section>

      {files.length > 0 && (
        <section className="card-strong p-5 sm:p-6">
          <div className="mb-5 flex items-center justify-between gap-4">
            <div>
              <div className="section-label mb-2">Current session</div>
              <h2 className="text-3xl text-[color:var(--ink)]">Loaded documents</h2>
            </div>
            <button onClick={() => navigate('/editor')} className="btn btn-secondary">
              Open editor
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <p className="mb-4 text-sm text-[color:var(--ink-muted)]">
            {stats.map(item => `${item.value} ${item.label.toLowerCase()}`).join(' / ')}
          </p>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {files.slice(0, 6).map((file) => (
              <button
                key={file.id}
                onClick={() => { setActiveFile(file.id); navigate('/editor') }}
                className="card flex items-center gap-4 p-4 text-left transition hover:-translate-y-1"
              >
                {file.thumbnail ? (
                  <img
                    src={file.thumbnail}
                    alt={file.name}
                    className="h-20 w-16 rounded-[16px] border border-[color:var(--line)] object-cover shadow-sm"
                  />
                ) : (
                  <div className="flex h-20 w-16 items-center justify-center rounded-[16px] border border-[color:var(--line)] bg-[color:var(--bg-elevated)]">
                    <FileText className="h-6 w-6 text-[color:var(--accent)]" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-base font-semibold text-[color:var(--ink)]">{file.name}</div>
                  <div className="mt-1 text-sm text-[color:var(--ink-muted)]">
                    {file.pageCount} pages
                  </div>
                  <div className="mt-3 inline-flex rounded-full border border-[color:var(--line)] px-3 py-1 text-xs uppercase tracking-[0.22em] text-[color:var(--ink-muted)]">
                    {formatFileSize(file.size)}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
