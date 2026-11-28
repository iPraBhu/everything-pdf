import { generateUniqueFilename } from './fileUtils'

export type ArchiveFile = File | { name: string; data: Uint8Array }

const maxZipSize = 0xfffffffe
const endRecordSize = 22
const textEncoder = new TextEncoder()
const crcTable = new Uint32Array(256)

for (let index = 0; index < crcTable.length; index++) {
  let value = index
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  }
  crcTable[index] = value
}

function crc32(bytes: Uint8Array) {
  let value = 0xffffffff
  for (let index = 0; index < bytes.length; index++) {
    value = (value >>> 8) ^ crcTable[(value ^ bytes[index]) & 0xff]
  }
  return (value ^ 0xffffffff) >>> 0
}

export async function createZip(files: ArchiveFile[]): Promise<Blob> {
  if (files.length > 0xfffe) throw new Error('Too many files for a ZIP archive.')

  const contents: BlobPart[] = []
  const directory: BlobPart[] = []
  const names = new Set<string>()
  let contentsSize = 0
  let directorySize = 0

  for (const file of files) {
    const safeName = file.name.replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_').trim().replace(/\.+$/, '') || 'file'
    const key = safeName.toLowerCase()
    const name = names.has(key) ? generateUniqueFilename(key, [...names]) : safeName
    names.add(name.toLowerCase())
    const nameBytes = textEncoder.encode(name)
    if (nameBytes.length > 0xffff) throw new Error('A ZIP filename is too long.')

    const size = 'data' in file ? file.data.byteLength : file.size
    const localSize = 30 + nameBytes.length
    const centralSize = 46 + nameBytes.length
    if (contentsSize + directorySize + localSize + size + centralSize + endRecordSize > maxZipSize) {
      throw new Error('The files are too large for one ZIP archive.')
    }

    const bytes = 'data' in file ? file.data : new Uint8Array(await file.arrayBuffer())
    const local = new Uint8Array(localSize)
    const localHeader = new DataView(local.buffer)
    localHeader.setUint32(0, 0x04034b50, true)
    localHeader.setUint16(4, 10, true)
    localHeader.setUint16(6, 0x0800, true) // UTF-8 entry name
    localHeader.setUint16(12, 0x21, true) // Earliest valid DOS date
    localHeader.setUint32(14, crc32(bytes), true)
    localHeader.setUint32(18, size, true)
    localHeader.setUint32(22, size, true)
    localHeader.setUint16(26, nameBytes.length, true)
    local.set(nameBytes, 30)

    const central = new Uint8Array(centralSize)
    const centralHeader = new DataView(central.buffer)
    centralHeader.setUint32(0, 0x02014b50, true)
    centralHeader.setUint16(4, 20, true)
    central.set(local.subarray(4, 30), 6)
    centralHeader.setUint32(42, contentsSize, true)
    central.set(nameBytes, 46)

    contents.push(local, 'data' in file ? file.data as BlobPart : file)
    directory.push(central)
    contentsSize += localSize + size
    directorySize += centralSize
  }

  const end = new DataView(new ArrayBuffer(endRecordSize))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, directorySize, true)
  end.setUint32(16, contentsSize, true)
  return new Blob([...contents, ...directory, end], { type: 'application/zip' })
}
