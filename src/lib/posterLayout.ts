type Size = { width: number; height: number }

export function getPosterLayout(source: Size, options: {
  tileSize: Size
  orientation: 'auto' | 'portrait' | 'landscape'
  margin: number
  overlap: number
  scaleMode: 'fit' | 'custom'
  customScale: number
}) {
  const { tileSize, orientation, margin, overlap, scaleMode, customScale } = options
  const landscape = orientation === 'landscape' || (orientation === 'auto' && source.width > source.height)
  const shortSide = Math.min(tileSize.width, tileSize.height)
  const longSide = Math.max(tileSize.width, tileSize.height)
  const width = landscape ? longSide : shortSide
  const height = landscape ? shortSide : longSide
  const printWidth = width - 2 * margin
  const printHeight = height - 2 * margin
  if (![width, height, margin, overlap].every(Number.isFinite) || margin < 0 || printWidth <= 0 || printHeight <= 0) {
    throw new Error('Choose a paper size and margins that leave a printable area.')
  }
  if (overlap < 0 || overlap >= Math.min(printWidth, printHeight)) {
    throw new Error('Overlap must be smaller than the printable width and height.')
  }
  const stepX = printWidth - overlap
  const stepY = printHeight - overlap
  const scale = scaleMode === 'custom' ? customScale
    : Math.min((printWidth + stepX) / source.width, (printHeight + stepY) / source.height)
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Choose a positive scale.')
  const scaledWidth = source.width * scale
  const scaledHeight = source.height * scale
  const cols = Math.max(1, Math.ceil((scaledWidth - overlap) / stepX - 1e-9))
  const rows = Math.max(1, Math.ceil((scaledHeight - overlap) / stepY - 1e-9))
  if (!Number.isFinite(cols * rows) || cols * rows > 1000) throw new Error('Reduce scale or overlap to produce at most 1,000 tiles per page.')
  return { width, height, printWidth, printHeight, scale, cols, rows, scaledHeight, stepX, stepY }
}
