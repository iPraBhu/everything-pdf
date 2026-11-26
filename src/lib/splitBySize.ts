import { workerManager } from './workerManager'

export interface SizeLimitedPdfPart {
  startPage: number
  endPage: number
  data: Uint8Array
}

export async function splitPdfByMaxSize(
  pdfData: Uint8Array,
  pageCount: number,
  maxBytes: number
): Promise<SizeLimitedPdfPart[]> {
  if (!Number.isInteger(pageCount) || pageCount < 1) {
    throw new Error('The PDF must contain at least one page.')
  }
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
    throw new Error('Enter a maximum file size greater than zero.')
  }

  const splitRange = async (startPage: number, endPage: number): Promise<SizeLimitedPdfPart[]> => {
    const pageIndices = Array.from(
      { length: endPage - startPage + 1 },
      (_, index) => startPage - 1 + index
    )
    const data = await workerManager.extractPages(pdfData, pageIndices)

    if (data.byteLength <= maxBytes) {
      return [{ startPage, endPage, data }]
    }
    if (startPage === endPage) {
      throw new Error(`Page ${startPage} alone exceeds the selected maximum file size.`)
    }

    const middlePage = Math.floor((startPage + endPage) / 2)
    const left = await splitRange(startPage, middlePage)
    const right = await splitRange(middlePage + 1, endPage)
    return [...left, ...right]
  }

  return splitRange(1, pageCount)
}
