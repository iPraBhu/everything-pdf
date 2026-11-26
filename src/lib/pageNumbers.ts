export type PageNumberStyle = 'numeric' | 'roman-upper' | 'roman-lower' | 'alpha-upper' | 'alpha-lower' | 'custom'

export interface PageNumberConfig {
  format: {
    style: PageNumberStyle
    pattern: string
    startNumber: number
    prefix: string
    suffix: string
  }
  position: {
    location: 'header' | 'footer'
    alignment: 'left' | 'center' | 'right'
    marginX: number
    marginY: number
  }
  styling: {
    fontSize: number
    fontFamily: string
    color: string
    bold: boolean
    italic: boolean
    underline: boolean
  }
  pageRange: {
    type: 'all' | 'range' | 'odd' | 'even' | 'custom'
    startPage?: number
    endPage?: number
    excludePages?: number[]
    skipFirst?: boolean
    skipLast?: boolean
  }
  advanced: {
    duplicateHandling: 'skip' | 'replace' | 'append'
    numberingStyle: 'continuous' | 'restart-each'
    showOnBlankPages: boolean
  }
}

export function buildPageNumberWorkerOptions(config: PageNumberConfig, totalPages: number) {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    throw new Error('The PDF must contain at least one page.')
  }

  let pageIndices: number[]

  switch (config.pageRange.type) {
    case 'range': {
      const startPage = Math.max(1, Math.min(totalPages, Math.floor(config.pageRange.startPage || 1)))
      const endPage = Math.max(1, Math.min(totalPages, Math.floor(config.pageRange.endPage || totalPages)))
      if (startPage > endPage) {
        throw new Error('The page range start must be less than or equal to the end.')
      }
      pageIndices = Array.from({ length: endPage - startPage + 1 }, (_, index) => startPage - 1 + index)
      break
    }
    case 'odd':
      pageIndices = Array.from({ length: Math.ceil(totalPages / 2) }, (_, index) => index * 2)
      break
    case 'even':
      pageIndices = Array.from({ length: Math.floor(totalPages / 2) }, (_, index) => index * 2 + 1)
      break
    case 'custom': {
      const excluded = new Set(config.pageRange.excludePages || [])
      pageIndices = Array.from({ length: totalPages }, (_, index) => index)
        .filter((index) => !excluded.has(index + 1))
      break
    }
    case 'all':
    default:
      pageIndices = Array.from({ length: totalPages }, (_, index) => index)
  }

  if (config.pageRange.skipFirst) {
    pageIndices = pageIndices.filter((index) => index !== 0)
  }
  if (config.pageRange.skipLast) {
    pageIndices = pageIndices.filter((index) => index !== totalPages - 1)
  }
  if (pageIndices.length === 0) {
    throw new Error('The selected page range contains no pages to number.')
  }

  return {
    pageIndices,
    startNumber: config.format.startNumber,
    fontSize: config.styling.fontSize,
    fontFamily: config.styling.fontFamily,
    bold: config.styling.bold,
    italic: config.styling.italic,
    underline: config.styling.underline,
    color: {
      r: parseInt(config.styling.color.slice(1, 3), 16) / 255,
      g: parseInt(config.styling.color.slice(3, 5), 16) / 255,
      b: parseInt(config.styling.color.slice(5, 7), 16) / 255
    },
    position: `${config.position.location === 'header' ? 'top' : 'bottom'}-${config.position.alignment}`,
    marginX: config.position.marginX * 0.75,
    marginY: config.position.marginY * 0.75,
    numberingStyle: config.format.style,
    pattern: config.format.style === 'custom' ? config.format.pattern : '{n}',
    prefix: config.format.prefix,
    suffix: config.format.suffix
  }
}
