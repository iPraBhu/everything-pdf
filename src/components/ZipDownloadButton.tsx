import { useState } from 'react'
import { Download } from 'lucide-react'
import { downloadFile } from '../lib/fileUtils'
import type { ArchiveFile } from '../lib/zip'

export function ZipDownloadButton({ files, filename }: { files: ArchiveFile[]; filename: string }) {
  const [isPacking, setIsPacking] = useState(false)
  const [error, setError] = useState('')

  const downloadArchive = async () => {
    setIsPacking(true)
    setError('')
    try {
      const { createZip } = await import('../lib/zip')
      downloadFile(await createZip(files), filename)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not create the ZIP archive. Try again.')
    } finally {
      setIsPacking(false)
    }
  }

  if (files.length < 2) return null

  return (
    <div>
      <button type="button" className="btn btn-secondary px-2.5" onClick={downloadArchive} disabled={isPacking}>
        <Download className="size-4" aria-hidden="true" />
        {isPacking ? 'Creating ZIP...' : 'Download all as ZIP'}
      </button>
      {error && <p role="alert" className="mt-1 text-sm text-red-700 dark:text-red-300">{error}</p>}
    </div>
  )
}
