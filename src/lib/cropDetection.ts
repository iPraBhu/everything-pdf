import type { PDFPageProxy } from 'pdfjs-dist'

export interface CropArea {
  x: number
  y: number
  width: number
  height: number
}

const paperSizes = {
  letter: [612, 792],
  a4: [210 * 72 / 25.4, 297 * 72 / 25.4],
  legal: [612, 1008]
} as const

export type CropPreset = keyof typeof paperSizes | 'square' | 'golden'

export function getPresetCropArea(page: { width: number; height: number }, preset: CropPreset): CropArea | null {
  let width: number
  let height: number
  if (preset === 'square' || preset === 'golden') {
    const ratio = preset === 'square' ? 1 : 2 / (1 + Math.sqrt(5))
    width = Math.min(page.width, page.height * ratio)
    height = width / ratio
  } else {
    const [shortSide, longSide] = paperSizes[preset]
    const landscape = page.width > page.height
    width = landscape ? longSide : shortSide
    height = landscape ? shortSide : longSide
    // PDF dimensions are often rounded when written to the file.
    const tolerance = 0.001
    if (width - page.width > tolerance || height - page.height > tolerance) return null
  }
  const widthPercent = Math.min(100, width / page.width * 100)
  const heightPercent = Math.min(100, height / page.height * 100)
  return { x: (100 - widthPercent) / 2, y: (100 - heightPercent) / 2, width: widthPercent, height: heightPercent }
}

export function cropAreaToPdfBox(
  viewport: ReturnType<PDFPageProxy['getViewport']>, area: CropArea, insetX = 0, insetY = 0
): CropArea {
  const left = (area.x / 100) * viewport.width + insetX
  const top = (area.y / 100) * viewport.height + insetY
  const right = ((area.x + area.width) / 100) * viewport.width - insetX
  const bottom = ((area.y + area.height) / 100) * viewport.height - insetY
  if (right <= left || bottom <= top) {
    throw new Error('The crop area is empty. Increase its size or reduce the inset.')
  }
  const [x1, y1] = viewport.convertToPdfPoint(left, top)
  const [x2, y2] = viewport.convertToPdfPoint(right, bottom)
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) }
}

export function findContentBounds(imageData: ImageData): CropArea {
  let minX = imageData.width
  let minY = imageData.height
  let maxX = -1
  let maxY = -1

  for (let y = 0; y < imageData.height; y += 1) {
    for (let x = 0; x < imageData.width; x += 1) {
      const offset = (y * imageData.width + x) * 4
      const visible = imageData.data[offset + 3] > 8
      const hasInk = imageData.data[offset] < 245
        || imageData.data[offset + 1] < 245
        || imageData.data[offset + 2] < 245
      if (visible && hasInk) {
        minX = Math.min(minX, x)
        minY = Math.min(minY, y)
        maxX = Math.max(maxX, x)
        maxY = Math.max(maxY, y)
      }
    }
  }

  if (maxX < minX || maxY < minY) return { x: 0, y: 0, width: 100, height: 100 }

  return {
    x: (minX / imageData.width) * 100,
    y: (minY / imageData.height) * 100,
    width: ((maxX - minX + 1) / imageData.width) * 100,
    height: ((maxY - minY + 1) / imageData.height) * 100
  }
}
