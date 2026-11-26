import { generateUniqueFilename } from './fileUtils'
import type { PDFFile } from '../state/store'

const snapshotFormat = 'everything-pdf-project'

export function createProjectSnapshot(files: PDFFile[]) {
  return {
    format: snapshotFormat,
    version: 1,
    files: files.map(file => ({
      name: file.name,
      lastModified: file.lastModified,
      pdf: encodePdf(file.data)
    }))
  }
}

function encodePdf(bytes: Uint8Array) {
  const chunks: string[] = []
  for (let index = 0; index < bytes.length; index += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(index, index + 0x8000)))
  }
  return btoa(chunks.join(''))
}

type SnapshotFile = Omit<PDFFile, 'id'>

export async function readProjectSnapshot(
  json: string,
  getPageCount: (data: Uint8Array) => Promise<number>
): Promise<SnapshotFile[]> {
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch {
    throw new Error('This file is not a valid project snapshot.')
  }

  if (!isRecord(value) || value.format !== snapshotFormat || value.version !== 1 || !Array.isArray(value.files) || !value.files.length) {
    throw new Error('This file must be an Everything PDF project snapshot containing at least one PDF.')
  }

  const files: SnapshotFile[] = []
  for (const [index, entry] of value.files.entries()) {
    if (!isRecord(entry) || typeof entry.name !== 'string' || !entry.name.trim() || /[\\/\x00-\x1f]/.test(entry.name) ||
        typeof entry.pdf !== 'string' || !entry.pdf || typeof entry.lastModified !== 'number' ||
        !Number.isFinite(entry.lastModified) || entry.lastModified < 0) {
      throw new Error(`File ${index + 1} in this snapshot is invalid.`)
    }

    let data: Uint8Array
    let pageCount: number
    try {
      const binary = atob(entry.pdf)
      data = new Uint8Array(binary.length)
      for (let byte = 0; byte < binary.length; byte += 1) data[byte] = binary.charCodeAt(byte)
      pageCount = await getPageCount(data)
      if (!Number.isInteger(pageCount) || pageCount < 1) throw new Error('Empty PDF')
    } catch {
      throw new Error(`File ${index + 1} in this snapshot could not be opened as a PDF.`)
    }

    files.push({ name: entry.name, lastModified: entry.lastModified, data, pageCount, size: data.byteLength })
  }
  return files
}

export function prepareRestoredFiles(files: SnapshotFile[], existingFiles: PDFFile[]): PDFFile[] {
  const names = existingFiles.map(file => file.name)
  return files.map(file => {
    const name = generateUniqueFilename(file.name, names)
    names.push(name)
    return { ...file, name, id: crypto.randomUUID() }
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
