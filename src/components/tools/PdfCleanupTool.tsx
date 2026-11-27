import { useState } from 'react'
import { usePublishToolResult } from '../ToolResultsContext'
import { workerManager } from '../../lib/workerManager'
import { useToolFile } from '../ToolFilesContext'

function PdfCleanupTool({ kind }: { kind: 'annotations' | 'blank' }) {
  const publishResult = usePublishToolResult()
  const [source, setSource] = useState<File | null>(null)
  const [analysis, setAnalysis] = useState<{ data: Uint8Array; count: number; candidates: number[] } | null>(null)
  const [selectedPages, setSelectedPages] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<{ removed: number } | null>(null)
  const isBlank = kind === 'blank'

  const loadFile = (file: File) => {
    setSource(file)
    setAnalysis(null)
    setSelectedPages([])
    setResult(null)
    setError('')
  }
  const handleFileSelect = useToolFile(loadFile)

  const run = async () => {
    if (!source || busy) return
    setBusy(true)
    setError('')
    setResult(null)
    try {
      const data = analysis?.data ?? new Uint8Array(await source.arrayBuffer())
      const count = analysis?.count ?? await workerManager.getPageCount(data)
      const worker = await workerManager.getPDFWorker()
      if (isBlank && !analysis) {
        const candidates = await worker.findBlankPages(data)
        setAnalysis({ data, count, candidates })
        setSelectedPages(candidates.length < count ? candidates : [])
        return
      }
      const output: Uint8Array = isBlank ? await worker.removePages(data, selectedPages) : await worker.removeAnnotations(data)
      const outputCount = await workerManager.getPageCount(output)
      const suffix = isBlank ? 'without-blank-pages' : 'without-annotations'
      const name = `${source.name.replace(/\.pdf$/i, '')}-${suffix}.pdf`
      publishResult({ id: crypto.randomUUID(), name, size: output.byteLength, pageCount: outputCount, data: output, lastModified: Date.now() })
      setResult({ removed: count - outputCount })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The PDF could not be processed.')
    } finally {
      setBusy(false)
    }
  }

  const invalidSelection = isBlank && analysis && (!selectedPages.length || selectedPages.length >= analysis.count)

  return (
    <section className="space-y-5 p-5 sm:p-7" aria-busy={busy}>
      <h1 className="text-3xl text-[color:var(--ink)]">{isBlank ? 'Remove Blank Pages' : 'Remove Annotations'}</h1>
      <p className="max-w-xl text-sm text-[color:var(--ink-muted)]">
        {isBlank
          ? 'Review detected blank pages before removing them. Pages with text or annotations are kept during detection.'
          : 'Remove comments, highlights, links, and other page annotations. Form fields are kept. This tool does not redact content or sanitize the PDF.'}
      </p>
      <label className="block max-w-xl text-sm font-semibold">
        PDF file
        <input type="file" accept="application/pdf,.pdf" disabled={busy} className="input mt-2"
          aria-describedby={source ? 'cleanup-source' : undefined} onChange={event => {
          const file = event.target.files?.[0]
          if (file) handleFileSelect(file)
        }} />
      </label>
      {source && <p id="cleanup-source" className="break-words text-sm text-[color:var(--ink-muted)]">Selected PDF: {source.name}</p>}
      {analysis && (analysis.candidates.length ? (
        <fieldset className="max-w-xl space-y-2 rounded-xl border border-[color:var(--line)] p-4" disabled={busy}>
          <legend className="px-2 font-semibold">Pages to remove</legend>
          {analysis.candidates.length === analysis.count && <p className="text-sm">Every page appears blank. Leave at least one page unchecked.</p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {analysis.candidates.map(index => (
              <label key={index} className="flex items-center gap-2">
                <input type="checkbox" checked={selectedPages.includes(index)} onChange={event => {
                  const checked = event.target.checked
                  setResult(null)
                  setSelectedPages(previous => checked ? [...previous, index] : previous.filter(page => page !== index))
                }} />
                Page {index + 1}
              </label>
            ))}
          </div>
        </fieldset>
      ) : <p role="status">No blank pages were detected.</p>)}
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      <button type="button" className="btn btn-primary" disabled={!source || busy || !!invalidSelection} onClick={run}>
        {busy ? 'Processing PDF...' : isBlank ? analysis ? 'Remove selected pages' : 'Find blank pages' : 'Remove annotations'}
      </button>
      {result && <div className="flex flex-wrap items-center gap-3">
        <p role="status">{isBlank ? `Removed ${result.removed} ${result.removed === 1 ? 'page' : 'pages'}.` : 'Annotations removed.'}</p>
      </div>}
    </section>
  )
}

export function RemoveBlankPagesTool() {
  return <PdfCleanupTool kind="blank" />
}

export function RemoveAnnotationsTool() {
  return <PdfCleanupTool kind="annotations" />
}
