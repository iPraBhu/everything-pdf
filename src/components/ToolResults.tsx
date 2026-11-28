import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Download, FileCheck2 } from 'lucide-react'
import { downloadFile, formatFileSize } from '../lib/fileUtils'
import type { PDFFile } from '../state/store'
import { ZipDownloadButton } from './ZipDownloadButton'

export function ToolResults({ files, onSelect }: { files: PDFFile[]; onSelect: (id: string) => void }) {
  const region = useRef<HTMLElement>(null)
  const firstId = files[0]?.id

  useEffect(() => {
    if (firstId) region.current?.scrollIntoView({ block: 'nearest' })
  }, [firstId])

  return (
    <>
      <p role="status" className="sr-only">
        {firstId ? `${files.length} ${files.length === 1 ? 'PDF result' : 'PDF results'} ready.` : ''}
      </p>
      {firstId && (
        <section ref={region} aria-labelledby="tool-results-heading"
          className="scroll-m-4 border-b border-[color:var(--line)] bg-[color:var(--bg-strong)] px-3 py-3 sm:px-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="tool-results-heading" className="text-sm font-semibold text-[color:var(--ink)]">Results</h2>
            <ZipDownloadButton files={files} filename="pdf-results.zip" />
          </div>
          <ul className="mt-2 space-y-2">
            {files.map(file => (
              <li key={file.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border bg-[color:var(--bg-elevated)] p-2">
                <div className="flex min-w-0 flex-1 basis-48 items-center gap-2 px-1 text-sm">
                  <FileCheck2 className="size-5 shrink-0 text-[color:var(--accent)]" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="font-semibold [overflow-wrap:anywhere]">{file.name}</p>
                    <p className="text-xs text-[color:var(--ink-muted)]">{formatFileSize(file.size)}</p>
                  </div>
                </div>
                <div className="flex max-w-full flex-wrap gap-1">
                  <button type="button" className="btn btn-secondary px-2.5"
                    onClick={() => downloadFile(file.data, file.name, 'application/pdf')}>
                    <Download className="size-4" aria-hidden="true" />
                    Download
                  </button>
                  <Link to={`/tools?source=${encodeURIComponent(file.id)}`} onClick={() => onSelect(file.id)}
                    className="btn btn-primary px-2.5">
                    Use in another tool
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
