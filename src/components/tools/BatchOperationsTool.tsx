import { useState } from 'react'
import { formatFileSize, generateUniqueFilename, isValidPDFFile } from '../../lib/fileUtils'
import { workerManager } from '../../lib/workerManager'
import { useJobsStore } from '../../state/jobs'
import { useAppStore, type PDFFile } from '../../state/store'
import { useToolFiles } from '../ToolFilesContext'
import { usePublishToolResult } from '../ToolResultsContext'

const operationLabels = {
  clockwise: 'Rotate all pages clockwise',
  counterclockwise: 'Rotate all pages counterclockwise',
  optimize: 'Rewrite PDF structure'
}

type Operation = keyof typeof operationLabels
type QueueItem = {
  id: string
  file: File
  status: 'queued' | 'running' | 'completed' | 'failed'
  detail?: string
}

export default function BatchOperationsTool() {
  const publishResult = usePublishToolResult()
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [steps, setSteps] = useState<Operation[]>([])
  const [operation, setOperation] = useState<Operation>('clockwise')
  const [running, setRunning] = useState(false)
  const [summary, setSummary] = useState('')

  const loadFiles = (files: ArrayLike<File>) => {
    const items = Array.from(files, file => ({ id: crypto.randomUUID(), file, status: 'queued' as const }))
    setQueue(previous => [...previous, ...items])
  }
  const handleFileSelect = useToolFiles(loadFiles)

  const updateItem = (id: string, patch: Partial<QueueItem>) => {
    setQueue(previous => previous.map(item => item.id === id ? { ...item, ...patch } : item))
  }

  const runBatch = async () => {
    const pending = queue.filter(item => item.status === 'queued')
    if (running || !pending.length || !steps.length) return

    setRunning(true)
    setSummary('')
    const jobId = crypto.randomUUID()
    const { addJob, updateJob } = useJobsStore.getState()
    addJob({ id: jobId, type: 'batch', name: 'Batch operations', status: 'running', startTime: Date.now(),
      cancellable: false, fileIds: [], progress: { current: 0, total: pending.length, message: 'Starting batch...' } })

    let completed = 0
    try {
      for (const [index, item] of pending.entries()) {
        updateItem(item.id, { status: 'running', detail: 'Opening PDF...' })
        updateJob(jobId, { progress: { current: index, total: pending.length, message: item.file.name } })
        try {
          if (!isValidPDFFile(item.file)) throw new Error('Choose a PDF file.')
          let data = new Uint8Array(await item.file.arrayBuffer()) as Uint8Array
          const pageCount = await workerManager.getPageCount(data)
          if (!pageCount) throw new Error('This PDF has no pages.')
          for (const step of steps) {
            updateItem(item.id, { detail: operationLabels[step] })
            if (step === 'optimize') {
              data = await workerManager.compressPDF(data)
            } else {
              const degrees = step === 'clockwise' ? 90 : -90
              const rotations = Array.from({ length: pageCount }, (_, pageIndex) => ({ pageIndex, degrees }))
              data = await workerManager.rotatePages(data, rotations)
            }
          }

          const outputPages = await workerManager.getPageCount(data)
          if (outputPages !== pageCount) throw new Error('The result has an unexpected page count.')
          const { files } = useAppStore.getState()
          const baseName = item.file.name.replace(/\.pdf$/i, '') || 'document'
          const name = generateUniqueFilename(`${baseName}_batch.pdf`, files.map(file => file.name))
          const output: PDFFile = { id: crypto.randomUUID(), name, size: data.byteLength, pageCount: outputPages,
            data, lastModified: Date.now() }
          publishResult(output)
          updateItem(item.id, { status: 'completed', detail: `${name} (${formatFileSize(output.size)})` })
          completed += 1
        } catch (error) {
          updateItem(item.id, { status: 'failed', detail: error instanceof Error ? error.message : 'Could not process this file.' })
        }
      }
      const message = `${completed} of ${pending.length} files completed.`
      setSummary(message)
      updateJob(jobId, { status: completed ? 'completed' : 'failed', endTime: Date.now(),
        progress: { current: pending.length, total: pending.length, message } })
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="space-y-5 p-5 sm:p-7">
      <div>
        <h1 className="text-3xl font-semibold">Batch Operations</h1>
        <p className="mt-2 text-sm text-[color:var(--ink-muted)]">Apply the same ordered steps to each PDF. Each completed file is saved as a separate result.</p>
      </div>
      <section className="card space-y-3 p-4" aria-labelledby="batch-steps">
        <h2 id="batch-steps" className="text-xl font-semibold">Steps</h2>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block grow text-sm font-medium">
            Operation
            <select className="input mt-1" value={operation} disabled={running} onChange={event => setOperation(event.target.value as Operation)}>
              {Object.entries(operationLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <button className="btn btn-secondary" type="button" disabled={running} onClick={() => setSteps([...steps, operation])}>Add step</button>
        </div>
        {steps.length > 0 ? (
          <ol className="list-decimal space-y-2 pl-6 text-sm">
            {steps.map((step, index) => (
              <li key={index}>
                <span className="mr-3">{operationLabels[step]}</span>
                <button type="button" className="btn btn-ghost" disabled={running} aria-label={`Remove step ${index + 1}`} onClick={() => setSteps(steps.filter((_, position) => index !== position))}>Remove</button>
              </li>
            ))}
          </ol>
        ) : <p className="text-sm text-[color:var(--ink-muted)]">Add at least one step to run a batch.</p>}
        {steps.includes('optimize') && <p className="text-sm text-[color:var(--ink-muted)]">Rewriting the PDF structure preserves image quality. Output can be larger than the original.</p>}
      </section>
      <section className="card space-y-3 p-4" aria-labelledby="batch-files">
        <h2 id="batch-files" className="text-xl font-semibold">Files</h2>
        <label className="block text-sm font-medium">
          Add PDFs
          <input className="input mt-1" type="file" accept=".pdf,application/pdf" multiple disabled={running} onChange={event => {
            if (event.target.files?.length) handleFileSelect(event.target.files)
            event.target.value = ''
          }} />
        </label>
        {queue.length > 0 && (
          <ul className="divide-y divide-[color:var(--line)]">
            {queue.map(({ id, file, status, detail }) => (
              <li key={id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div className="min-w-0 break-words">
                  <p className="font-medium">{file.name}</p>
                  <p className="capitalize text-[color:var(--ink-muted)]">{status}</p>
                  {detail && <p className={status === 'failed' ? 'text-red-700 dark:text-red-300' : 'text-[color:var(--ink-muted)]'}>{detail}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button className="btn btn-ghost" type="button" disabled={running} aria-label={`Remove ${file.name} from queue`} onClick={() => setQueue(queue.filter(item => item.id !== id))}>Remove</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-primary" disabled={running || !steps.length || !queue.some(item => item.status === 'queued')} onClick={runBatch}>
          {running ? 'Running batch...' : 'Run batch'}
        </button>
        {summary && <p role="status">{summary}</p>}
      </div>
    </div>
  )
}
