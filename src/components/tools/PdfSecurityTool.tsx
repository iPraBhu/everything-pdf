import { useState, type FormEvent } from 'react'
import { getDocument } from 'pdfjs-dist'
import { isValidPDFFile } from '../../lib/fileUtils'
import { processPdfSecurity, type PdfPermissions } from '../../lib/pdfSecurity'
import { useToolFile } from '../ToolFilesContext'
import { usePublishToolResult } from '../ToolResultsContext'

const modes = {
  encrypt: {
    title: 'Encrypt PDF',
    description: 'Create an AES-256 encrypted copy of your PDF with a password to open it.',
    action: 'Encrypt PDF',
    suffix: 'encrypted'
  },
  decrypt: {
    title: 'Decrypt PDF',
    description: 'Use the PDF password to create a copy that opens without one.',
    action: 'Decrypt PDF',
    suffix: 'decrypted'
  },
  permissions: {
    title: 'Security Permissions',
    description: 'Use the current owner password to change printing, editing, and copying permissions. Set new passwords for the saved copy.',
    action: 'Update permissions',
    suffix: 'permissions'
  }
} as const

const defaultPermissions: PdfPermissions = { printing: 'full', modify: 'all', extract: true }

function PdfSecurityTool({ mode }: { mode: keyof typeof modes }) {
  const publishResult = usePublishToolResult()
  const [source, setSource] = useState<File | null>(null)
  const [password, setPassword] = useState('')
  const [userPassword, setUserPassword] = useState('')
  const [ownerPassword, setOwnerPassword] = useState('')
  const [permissions, setPermissions] = useState(defaultPermissions)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const settings = modes[mode]

  const loadFile = (file: File) => {
    setSource(file)
    setPassword('')
    setUserPassword('')
    setOwnerPassword('')
    setError('')
  }
  const handleFileSelect = useToolFile(loadFile)

  const process = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!source || busy) return
    setError('')
    if (!isValidPDFFile(source)) {
      setError('Choose a PDF file.')
      return
    }
    if (mode !== 'decrypt' && userPassword === ownerPassword) {
      setError('Choose a different owner password and open password.')
      return
    }
    setBusy(true)
    try {
      const input = new Uint8Array(await source.arrayBuffer())
      const data = await processPdfSecurity(input, mode === 'decrypt'
        ? { mode, password }
        : mode === 'encrypt'
          ? { mode, userPassword, ownerPassword, permissions }
          : { mode, password, userPassword, ownerPassword, permissions })
      const requiresPassword = mode !== 'decrypt'
      const task = getDocument({ data: data.slice(), password: requiresPassword ? userPassword : undefined })
      let pageCount: number
      try {
        pageCount = (await task.promise).numPages
      } finally {
        await task.destroy()
      }
      publishResult({
        id: crypto.randomUUID(),
        name: `${source.name.replace(/\.pdf$/i, '')}-${settings.suffix}.pdf`,
        data,
        size: data.byteLength,
        pageCount,
        lastModified: Date.now(),
        requiresPassword
      })
      setPassword('')
      setUserPassword('')
      setOwnerPassword('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The PDF could not be processed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-5 p-5 sm:p-7">
      <div>
        <h1 className="text-3xl text-[color:var(--ink)]">{settings.title}</h1>
        <p className="mt-2 max-w-xl text-sm text-[color:var(--ink-muted)]">{settings.description}</p>
      </div>
      <form className="max-w-xl space-y-4" onSubmit={process} aria-busy={busy}>
        <fieldset className="space-y-4" disabled={busy}>
          <label className="block text-sm font-semibold">
            PDF file
            <input type="file" accept="application/pdf,.pdf" required={!source} className="input mt-2"
              aria-describedby={source ? 'security-source' : undefined} onChange={event => {
              const file = event.target.files?.[0]
              if (file) handleFileSelect(file)
            }} />
          </label>
          {source && <p id="security-source" className="break-words text-sm text-[color:var(--ink-muted)]">Selected PDF: {source.name}</p>}
          {mode !== 'encrypt' && (
            <label className="block text-sm font-semibold">
              {mode === 'permissions' ? 'Current owner password' : 'PDF password'}
              <input type="password" autoComplete="off" required className="input mt-2" value={password}
                onChange={event => setPassword(event.target.value)} />
            </label>
          )}
          {mode !== 'decrypt' && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm font-semibold">
                  {mode === 'permissions' ? 'New open password' : 'Open password'}
                  <input type="password" autoComplete="new-password" required className="input mt-2" value={userPassword}
                    onChange={event => setUserPassword(event.target.value)} aria-describedby="pdf-open-password-help" />
                </label>
                <label className="block text-sm font-semibold">
                  {mode === 'permissions' ? 'New owner password' : 'Owner password'}
                  <input type="password" autoComplete="new-password" required className="input mt-2" value={ownerPassword}
                    onChange={event => setOwnerPassword(event.target.value)} aria-describedby="pdf-owner-password-help" />
                </label>
              </div>
              <div className="space-y-1 text-sm text-[color:var(--ink-muted)]">
                <p id="pdf-open-password-help">Recipients use the open password to read the PDF.</p>
                <p id="pdf-owner-password-help">Keep the owner password separate. It grants full access and lets you change permissions.</p>
              </div>
              <fieldset className="space-y-3 rounded-xl border border-[color:var(--line)] p-4">
                <legend className="px-2 font-semibold">Reader permissions</legend>
                <label className="block text-sm font-semibold">
                  Printing
                  <select className="input mt-2" value={permissions.printing} onChange={event => {
                    const printing = event.target.value as PdfPermissions['printing']
                    setPermissions(previous => ({ ...previous, printing }))
                  }}>
                    <option value="full">Full quality</option>
                    <option value="low">Low quality only</option>
                    <option value="none">Disallow printing</option>
                  </select>
                </label>
                <label className="block text-sm font-semibold">
                  Editing
                  <select className="input mt-2" value={permissions.modify} onChange={event => {
                    const modify = event.target.value as PdfPermissions['modify']
                    setPermissions(previous => ({ ...previous, modify }))
                  }}>
                    <option value="all">Allow all editing</option>
                    <option value="annotate">Annotations, forms, and page assembly</option>
                    <option value="form">Forms and page assembly</option>
                    <option value="assembly">Page assembly only</option>
                    <option value="none">Disallow editing</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" checked={permissions.extract} onChange={event => {
                    const extract = event.target.checked
                    setPermissions(previous => ({ ...previous, extract }))
                  }} />
                  Allow copying and extraction
                </label>
                <p className="text-sm text-[color:var(--ink-muted)]">PDF readers choose whether to honor these permissions.</p>
              </fieldset>
            </>
          )}
        </fieldset>
        <button type="submit" className="btn btn-primary" disabled={!source || busy}>
          {busy ? 'Processing PDF...' : settings.action}
        </button>
      </form>
      {busy && <p role="status">Processing PDF...</p>}
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
    </section>
  )
}

export function EncryptPdfTool() {
  return <PdfSecurityTool mode="encrypt" />
}

export function DecryptPdfTool() {
  return <PdfSecurityTool mode="decrypt" />
}

export function PdfPermissionsTool() {
  return <PdfSecurityTool mode="permissions" />
}
