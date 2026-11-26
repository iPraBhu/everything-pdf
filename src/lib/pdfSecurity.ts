export type PdfPermissions = {
  printing: 'none' | 'low' | 'full'
  modify: 'none' | 'assembly' | 'form' | 'annotate' | 'all'
  extract: boolean
}

export type PdfSecurityOptions =
  | { mode: 'encrypt'; userPassword: string; ownerPassword: string; permissions: PdfPermissions }
  | { mode: 'decrypt'; password: string }
  | { mode: 'permissions'; password: string; userPassword: string; ownerPassword: string; permissions: PdfPermissions }

export function processPdfSecurity(data: Uint8Array, options: PdfSecurityOptions): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/pdfSecurityWorker.ts', import.meta.url), { type: 'module' })
    const fail = () => {
      worker.terminate()
      reject(new Error('Could not start or communicate with the PDF security worker.'))
    }
    worker.onerror = event => {
      event.preventDefault()
      fail()
    }
    worker.onmessageerror = fail
    worker.onmessage = ({ data: result }: MessageEvent<{ output?: Uint8Array; error?: string }>) => {
      worker.terminate()
      if (result.output) resolve(result.output)
      else reject(new Error(result.error ?? 'The PDF could not be processed.'))
    }
    const bytes = new Uint8Array(data)
    try {
      worker.postMessage({ bytes, options }, [bytes.buffer])
    } catch {
      fail()
    }
  })
}
