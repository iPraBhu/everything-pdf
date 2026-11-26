import createQpdf from '@soulehshaikh99/qpdf-wasm'
import wasmUrl from '@soulehshaikh99/qpdf-wasm/dist/qpdf.wasm?url'
import type { PdfSecurityOptions } from '../lib/pdfSecurity'

const input = '/input.pdf'
const output = '/output.pdf'

class SecurityOperationError extends Error {}

function validatePasswords(options: PdfSecurityOptions) {
  if (options.mode !== 'encrypt' && (!options.password || options.password.includes('\0'))) {
    throw new SecurityOperationError('Enter the current PDF password.')
  }
  if (options.mode === 'decrypt') return

  const passwords = [options.userPassword, options.ownerPassword]
  if (passwords.some(password => !password || password.includes('\0') || new TextEncoder().encode(password).length > 127)) {
    throw new SecurityOperationError('Enter an open password and an owner password of at most 127 UTF-8 bytes each.')
  }
  if (options.userPassword === options.ownerPassword) {
    throw new SecurityOperationError('Choose different open and owner passwords.')
  }
}

async function run(bytes: Uint8Array, options: PdfSecurityOptions): Promise<Uint8Array> {
  validatePasswords(options)
  const messages: string[] = []
  // This build binds its diagnostic streams to the worker console when initialized.
  const { log, error } = console
  console.log = (...values: unknown[]) => { messages.push(values.join(' ')) }
  console.error = () => undefined
  let qpdf: Awaited<ReturnType<typeof createQpdf>>
  try {
    qpdf = await createQpdf({ locateFile: () => new URL(wasmUrl, self.location.origin).href })
  } catch {
    throw new SecurityOperationError('Could not load the PDF security engine.')
  } finally {
    console.log = log
    console.error = error
  }
  qpdf.FS.writeFile(input, bytes)

  const encrypted = qpdf.callMain(['--is-encrypted', input]) === 0
  if (options.mode === 'encrypt' && encrypted) {
    throw new SecurityOperationError('This PDF is already encrypted. Use Security Permissions to update its protection.')
  }
  if (options.mode !== 'encrypt' && !encrypted) throw new SecurityOperationError('This PDF is not encrypted.')

  const credentials = options.mode === 'encrypt' ? [] : [`--password=${options.password}`]
  if (options.mode === 'permissions') {
    messages.length = 0
    const code = qpdf.callMain([...credentials, '--json=2', '--json-key=encrypt', input])
    if (code !== 0 && code !== 3) throw new SecurityOperationError('Could not verify the owner password for this PDF.')
    let isOwner = false
    try {
      isOwner = JSON.parse(messages.join('\n')).encrypt?.ownerpasswordmatched === true
    } finally {
      messages.length = 0
    }
    if (!isOwner) throw new SecurityOperationError('Changing permissions requires the current owner password.')
  }

  const changes = options.mode === 'decrypt' ? ['--decrypt'] : [
    '--encrypt', `--user-password=${options.userPassword}`, `--owner-password=${options.ownerPassword}`, '--bits=256',
    `--print=${options.permissions.printing}`, `--modify=${options.permissions.modify}`,
    `--extract=${options.permissions.extract ? 'y' : 'n'}`, '--'
  ]
  if (qpdf.callMain([...credentials, input, ...changes, output]) !== 0) {
    throw new SecurityOperationError(options.mode === 'encrypt' ? 'Could not encrypt this PDF. Choose a readable PDF.' :
      'Could not process this PDF. Check the password and try a readable copy.')
  }
  if ((qpdf.callMain(['--is-encrypted', output]) === 0) !== (options.mode !== 'decrypt')) {
    throw new SecurityOperationError('The output PDF did not have the requested protection.')
  }
  return new Uint8Array(qpdf.FS.readFile(output))
}

self.onmessage = async ({ data }: MessageEvent<{ bytes: Uint8Array; options: PdfSecurityOptions }>) => {
  try {
    const output = await run(data.bytes, data.options)
    self.postMessage({ output }, { transfer: [output.buffer] })
  } catch (error) {
    self.postMessage({ error: error instanceof SecurityOperationError
      ? error.message : 'The PDF security operation failed.' })
  }
}
