import { expose } from 'comlink'
import {
  PDFDocument, PDFCheckBox, PDFDict, PDFDropdown, PDFName, PDFOptionList, PDFRadioGroup, PDFTextField,
  rgb, degrees, StandardFonts, pushGraphicsState, popGraphicsState, rectangle, clip, endPath,
  PDFStream, PDFRawStream, PDFRef
} from 'pdf-lib'
import * as pdfjsLib from 'pdfjs-dist'
import pdfjsWorkerSrc from 'pdfjs-dist/build/pdf.worker.mjs?url'
import createQpdf from '@soulehshaikh99/qpdf-wasm'
import wasmUrl from '@soulehshaikh99/qpdf-wasm/dist/qpdf.wasm?url'
import { getPosterLayout } from '../lib/posterLayout'
import { getNUpCell } from '../lib/nUpLayout'
import { renderHeaderFooterText } from '../lib/headerFooterText'

// Configure PDF.js worker
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerSrc
// PDF.js's automatic worker setup accesses window, which is absent here.
let pdfjsWorkerPromise: Promise<pdfjsLib.PDFWorker> | undefined
function getPdfJsWorker() {
  if (!pdfjsWorkerPromise) {
    pdfjsWorkerPromise = new Promise<pdfjsLib.PDFWorker>((resolve, reject) => {
      const port = new Worker(pdfjsWorkerSrc, { type: 'module' })
      const onError = (event: ErrorEvent) => {
        port.terminate()
        reject(new Error(event.message || 'Unable to start PDF rendering worker.'))
      }
      port.addEventListener('error', onError, { once: true })
      port.addEventListener('message', () => {
        port.removeEventListener('error', onError)
        resolve(pdfjsLib.PDFWorker.create({ port }))
      }, { once: true })
    }).catch((error) => {
      pdfjsWorkerPromise = undefined
      throw error
    })
  }
  return pdfjsWorkerPromise
}

export interface FillablePdfField {
  name: string
  id: string
  type: 'text' | 'textarea' | 'checkbox' | 'select' | 'radio'
  value: string
  options?: string[]
  maxLength?: number
  required: boolean
  readonly: boolean
}

export interface PDFWorkerAPI {
  getPageCount: (pdfData: Uint8Array) => Promise<number>
  renderPageAsImage: (pdfData: Uint8Array, pageIndex: number, options?: { scale?: number; format?: 'png' | 'jpeg' }) => Promise<ImageData>
  mergePDFs: (pdfDatas: Uint8Array[]) => Promise<Uint8Array>
  splitPDF: (pdfData: Uint8Array, splitPoints: number[]) => Promise<Uint8Array[]>
  extractPages: (pdfData: Uint8Array, pageIndices: number[]) => Promise<Uint8Array>
  rotatePages: (pdfData: Uint8Array, rotations: Array<{ pageIndex: number; degrees: number }>) => Promise<Uint8Array>
  addWatermark: (pdfData: Uint8Array, text: string, options: any) => Promise<Uint8Array>
  addPageNumbers: (pdfData: Uint8Array, options: any) => Promise<Uint8Array>
  addHeadersFooters: (pdfData: Uint8Array, options: any) => Promise<Uint8Array>
  cropPages: (pdfData: Uint8Array, cropBoxes: Array<{ pageIndex: number; x: number; y: number; width: number; height: number }>) => Promise<Uint8Array>
  nUpLayout: (pdfDatas: Uint8Array[], options: any) => Promise<Uint8Array>
  posterize: (pdfData: Uint8Array, options: any) => Promise<Uint8Array>
  interleavePages: (pdfDatas: Uint8Array[], options: any) => Promise<Uint8Array>
  compressPDF: (pdfData: Uint8Array, options: any) => Promise<Uint8Array>
  setMetadata: (pdfData: Uint8Array, metadata: any) => Promise<Uint8Array>
  flattenForms: (pdfData: Uint8Array) => Promise<Uint8Array>
  removeAnnotations: (pdfData: Uint8Array) => Promise<Uint8Array>
  findBlankPages: (pdfData: Uint8Array) => Promise<number[]>
  removePages: (pdfData: Uint8Array, pageIndices: number[]) => Promise<Uint8Array>
  sanitizePDF: (pdfData: Uint8Array, options: any) => Promise<Uint8Array>
  analyzeEncryption: (pdfData: Uint8Array) => Promise<any>
  testPassword: (pdfData: Uint8Array, password: string) => Promise<boolean>
  detectFormFields: (pdfData: Uint8Array) => Promise<FillablePdfField[]>
  fillForms: (pdfData: Uint8Array, formData: Record<string, any>) => Promise<Uint8Array>
  convertToGrayscale: (pdfData: Uint8Array) => Promise<Uint8Array>
  convertImageToPDF: (imageData: Uint8Array, options: any) => Promise<Uint8Array>
  convertPDFPageToImage: (pdfData: Uint8Array, pageIndex: number, format: 'png' | 'jpeg' | 'webp', options?: { dpi?: number; quality?: number }) => Promise<Uint8Array>
  addInvisibleText: (pdfData: Uint8Array, pagesOcrData: any[], scale: number) => Promise<Uint8Array>
}

class PDFWorker implements PDFWorkerAPI {
  private qpdfInstancePromise: Promise<any> | undefined

  private createOffscreenCanvasFactory() {
    return {
      create: (width: number, height: number) => {
        const canvas = new OffscreenCanvas(width, height)
        const context = canvas.getContext('2d')

        if (!context) {
          throw new Error('Failed to create an OffscreenCanvas 2D context.')
        }

        return { canvas, context }
      },
      reset: (
        canvasAndContext: { canvas: OffscreenCanvas; context: OffscreenCanvasRenderingContext2D },
        width: number,
        height: number
      ) => {
        canvasAndContext.canvas.width = width
        canvasAndContext.canvas.height = height
      },
      destroy: (
        canvasAndContext: { canvas: OffscreenCanvas; context: OffscreenCanvasRenderingContext2D }
      ) => {
        canvasAndContext.canvas.width = 0
        canvasAndContext.canvas.height = 0
      }
    }
  }

  private createNoopFilterFactory() {
    return class {
      addFilter() {
        return 'none'
      }

      addHCMFilter() {
        return 'none'
      }

      addAlphaFilter() {
        return 'none'
      }

      addLuminosityFilter() {
        return 'none'
      }

      addHighlightHCMFilter() {
        return 'none'
      }

      destroy() {}
    }
  }

  private async getPdfJsDocument(pdfData: Uint8Array) {
    const pdfjsWorker = await getPdfJsWorker()
    const CanvasFactory = class {
      create(width: number, height: number) {
        const canvas = new OffscreenCanvas(width, height)
        const context = canvas.getContext('2d')

        if (!context) {
          throw new Error('Failed to create an OffscreenCanvas 2D context.')
        }

        return { canvas, context }
      }

      reset(
        canvasAndContext: { canvas: OffscreenCanvas; context: OffscreenCanvasRenderingContext2D },
        width: number,
        height: number
      ) {
        canvasAndContext.canvas.width = width
        canvasAndContext.canvas.height = height
      }

      destroy(
        canvasAndContext: { canvas: OffscreenCanvas; context: OffscreenCanvasRenderingContext2D }
      ) {
        canvasAndContext.canvas.width = 0
        canvasAndContext.canvas.height = 0
      }
    }

    return pdfjsLib.getDocument({
      data: pdfData.slice(),
      worker: pdfjsWorker,
      CanvasFactory,
      FilterFactory: this.createNoopFilterFactory(),
      standardFontDataUrl: new URL(`${import.meta.env.BASE_URL}standard_fonts/`, self.location.origin).href,
      useWorkerFetch: true,
      disableFontFace: true,
      isOffscreenCanvasSupported: true,
      isImageDecoderSupported: false
    })
  }

  private normalizeColor(input: any, fallback = { r: 0, g: 0, b: 0 }) {
    if (typeof input === 'string' && /^#?[0-9a-f]{6}$/i.test(input)) {
      const hex = input.startsWith('#') ? input.slice(1) : input
      return {
        r: parseInt(hex.slice(0, 2), 16) / 255,
        g: parseInt(hex.slice(2, 4), 16) / 255,
        b: parseInt(hex.slice(4, 6), 16) / 255
      }
    }

    if (input && typeof input.r === 'number' && typeof input.g === 'number' && typeof input.b === 'number') {
      return input
    }

    return fallback
  }

  private resolveTemplate(
    template: string,
    context: {
      pageNumber: number | string
      totalPages: number
      filename?: string
    }
  ) {
    const now = new Date()

    return template
      .replace(/\{page\}/g, String(context.pageNumber))
      .replace(/\{pageNumber\}/g, String(context.pageNumber))
      .replace(/\{n\}/g, String(context.pageNumber))
      .replace(/\{N\}/g, String(context.pageNumber))
      .replace(/\{total\}/g, String(context.totalPages))
      .replace(/\{totalPages\}/g, String(context.totalPages))
      .replace(/\{date\}/g, now.toLocaleDateString())
      .replace(/\{time\}/g, now.toLocaleTimeString())
      .replace(/\{filename\}/g, context.filename || '')
  }

  private formatPageNumber(pageNumber: number, style: string) {
    if (style === 'roman-upper' || style === 'roman-lower') {
      const romanDigits: Array<[number, string]> = [
        [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
        [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']
      ]
      let remaining = pageNumber
      let roman = ''
      for (const [value, symbol] of romanDigits) {
        while (remaining >= value) {
          roman += symbol
          remaining -= value
        }
      }
      const formatted = roman || String(pageNumber)
      return style === 'roman-lower' ? formatted.toLowerCase() : formatted
    }

    if (style === 'alpha-upper' || style === 'alpha-lower') {
      let remaining = pageNumber
      let formatted = ''
      while (remaining > 0) {
        remaining -= 1
        formatted = String.fromCharCode(65 + (remaining % 26)) + formatted
        remaining = Math.floor(remaining / 26)
      }
      return style === 'alpha-lower' ? formatted.toLowerCase() : formatted
    }

    return String(pageNumber)
  }

  private getPageNumberFont(fontFamily: string, bold: boolean, italic: boolean) {
    const family = fontFamily.toLowerCase()
    if (family.includes('courier')) {
      return bold
        ? italic ? StandardFonts.CourierBoldOblique : StandardFonts.CourierBold
        : italic ? StandardFonts.CourierOblique : StandardFonts.Courier
    }
    if (family.includes('times') || family.includes('georgia')) {
      return bold
        ? italic ? StandardFonts.TimesRomanBoldItalic : StandardFonts.TimesRomanBold
        : italic ? StandardFonts.TimesRomanItalic : StandardFonts.TimesRoman
    }
    return bold
      ? italic ? StandardFonts.HelveticaBoldOblique : StandardFonts.HelveticaBold
      : italic ? StandardFonts.HelveticaOblique : StandardFonts.Helvetica
  }

  async getPageCount(pdfData: Uint8Array): Promise<number> {
    try {
      const pdfDoc = await PDFDocument.load(pdfData)
      return pdfDoc.getPageCount()
    } catch (error) {
      console.error('Error getting page count:', error)
      throw new Error('Failed to get page count from PDF')
    }
  }

  async renderPageAsImage(pdfData: Uint8Array, pageIndex: number, options: { scale?: number; format?: 'png' | 'jpeg' } = {}): Promise<ImageData> {
    const { scale = 2.0 } = options
    const loadingTask = await this.getPdfJsDocument(pdfData)

    try {
      // Load PDF with PDF.js for rendering
      const pdfDocument = await loadingTask.promise

      // Get the specific page
      const page = await pdfDocument.getPage(pageIndex + 1) // PDF.js uses 1-based indexing

      // Get page dimensions
      const viewport = page.getViewport({ scale })

      // Create canvas for rendering
      const canvas = new OffscreenCanvas(viewport.width, viewport.height)
      const context = canvas.getContext('2d')!
      const canvasFactory = this.createOffscreenCanvasFactory()

      // Render page to canvas
      const renderContext: any = {
        canvasContext: context,
        viewport: viewport,
        canvas,
        canvasFactory
      }

      await page.render(renderContext).promise

      // Get ImageData from canvas
      const imageData = context.getImageData(0, 0, viewport.width, viewport.height)

      // Clean up
      page.cleanup()
      await pdfDocument.destroy()

      return imageData

    } catch (error) {
      console.error('Error rendering PDF page as image:', error)
      throw new Error(`Failed to render PDF page ${pageIndex + 1}: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      await loadingTask.destroy()
    }
  }

  async mergePDFs(pdfDatas: Uint8Array[]): Promise<Uint8Array> {
    const mergedPdf = await PDFDocument.create()

    for (const pdfData of pdfDatas) {
      const sourcePdf = await PDFDocument.load(pdfData)
      const pageCount = sourcePdf.getPageCount()
      const pageIndices = Array.from({ length: pageCount }, (_, i) => i)

      const copiedPages = await mergedPdf.copyPages(sourcePdf, pageIndices)
      copiedPages.forEach(page => mergedPdf.addPage(page))
    }

    return await mergedPdf.save()
  }

  async splitPDF(pdfData: Uint8Array, splitPoints: number[]): Promise<Uint8Array[]> {
    const sourcePdf = await PDFDocument.load(pdfData)
    const totalPages = sourcePdf.getPageCount()
    const results: Uint8Array[] = []

    let currentStart = 0

    for (const splitPoint of [...splitPoints, totalPages].sort((a, b) => a - b)) {
      if (splitPoint <= currentStart || splitPoint > totalPages) continue

      const newPdf = await PDFDocument.create()
      const pageIndices = Array.from(
        { length: splitPoint - currentStart },
        (_, i) => currentStart + i
      )

      const copiedPages = await newPdf.copyPages(sourcePdf, pageIndices)
      copiedPages.forEach(page => newPdf.addPage(page))

      results.push(await newPdf.save())
      currentStart = splitPoint
    }

    return results
  }

  async extractPages(pdfData: Uint8Array, pageIndices: number[]): Promise<Uint8Array> {
    const sourcePdf = await PDFDocument.load(pdfData)
    const newPdf = await PDFDocument.create()

    const copiedPages = await newPdf.copyPages(sourcePdf, pageIndices)
    copiedPages.forEach(page => newPdf.addPage(page))

    return await newPdf.save()
  }

  async rotatePages(
    pdfData: Uint8Array,
    rotations: Array<{ pageIndex: number; degrees: number }>
  ): Promise<Uint8Array> {
    const pdfDoc = await PDFDocument.load(pdfData)

    for (const { pageIndex, degrees: rotationDegrees } of rotations) {
      const page = pdfDoc.getPage(pageIndex)
      const angle = (page.getRotation().angle + rotationDegrees) % 360
      page.setRotation(degrees((angle + 360) % 360))
    }

    return await pdfDoc.save()
  }

  async addWatermark(pdfData: Uint8Array, text: string, options: any = {}): Promise<Uint8Array> {
    const pdfDoc = await PDFDocument.load(pdfData)
    const totalPages = pdfDoc.getPageCount()
    const {
      pageIndices: selectedPageIndices,
      pageRange = 'all',
      fontSize = 48,
      color = { r: 0.5, g: 0.5, b: 0.5 },
      opacity = 0.3,
      rotation = 0,
      position = 'center',
      fontFamily = 'Helvetica',
      bold = false,
      italic = false,
      scale = 1
    } = options

    const pageIndices: number[] = selectedPageIndices ?? (() => {
      switch (pageRange) {
        case 'odd': return Array.from({ length: Math.ceil(totalPages / 2) }, (_, index) => index * 2)
        case 'even': return Array.from({ length: Math.floor(totalPages / 2) }, (_, index) => index * 2 + 1)
        case 'first': return totalPages > 0 ? [0] : []
        case 'last': return totalPages > 0 ? [totalPages - 1] : []
        case 'all': return Array.from({ length: totalPages }, (_, index) => index)
        default: throw new Error(`Unsupported watermark page range: ${pageRange}`)
      }
    })()
    if (pageIndices.length === 0) {
      throw new Error('Select at least one page to watermark.')
    }
    if (pageIndices.some((pageIndex: number) => !Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= totalPages)) {
      throw new Error('The watermark page selection contains an invalid page.')
    }

    const font = await pdfDoc.embedFont(this.getPageNumberFont(fontFamily, bold, italic))
    const textSize = fontSize * scale
    const textWidth = font.widthOfTextAtSize(text, textSize)

    for (const pageIndex of pageIndices) {
      const page = pdfDoc.getPage(pageIndex)
      const { width, height } = page.getSize()

      let x: number, y: number

      const preset = typeof position === 'string' ? position : position.preset
      const marginX = width * 0.05
      const marginY = height * 0.05
      switch (preset) {
        case 'top-left': x = marginX; y = height - marginY - textSize; break
        case 'top-center': x = (width - textWidth) / 2; y = height - marginY - textSize; break
        case 'top-right': x = width - marginX - textWidth; y = height - marginY - textSize; break
        case 'bottom-left': x = marginX; y = marginY; break
        case 'bottom-center': x = (width - textWidth) / 2; y = marginY; break
        case 'bottom-right': x = width - marginX - textWidth; y = marginY; break
        case 'custom':
          x = width * ((position.x ?? 50) / 100) - textWidth / 2
          y = height * (1 - (position.y ?? 50) / 100) - textSize / 2
          break
        case 'center':
        default:
          x = (width - textWidth) / 2; y = (height - textSize) / 2
          break
      }

      page.drawText(text, {
        x,
        y,
        size: textSize,
        font,
        color: rgb(color.r, color.g, color.b),
        opacity,
        rotate: degrees(rotation),
      })
    }

    return await pdfDoc.save()
  }

  async addPageNumbers(pdfData: Uint8Array, options: any = {}): Promise<Uint8Array> {
    const pdfDoc = await PDFDocument.load(pdfData)
    const {
      pageIndices = Array.from({ length: pdfDoc.getPageCount() }, (_, i) => i),
      startNumber = 1,
      fontSize = 12,
      color = { r: 0, g: 0, b: 0 },
      position = 'bottom-center',
      format = '{page}',
      pattern,
      numberingStyle = 'numeric',
      prefix = '',
      suffix = '',
      fontFamily = 'Helvetica',
      bold = false,
      italic = false,
      underline = false,
      marginX = 50,
      marginY = 30
    } = options
    if (pageIndices.length === 0) {
      throw new Error('Select at least one page to number.')
    }

    const font = await pdfDoc.embedFont(this.getPageNumberFont(fontFamily, bold, italic))
    const normalizedColor = this.normalizeColor(color)

    const totalPages = pdfDoc.getPageCount()
    const template = pattern || format

    for (let i = 0; i < pageIndices.length; i++) {
      const pageIndex = pageIndices[i]
      const page = pdfDoc.getPage(pageIndex)
      const { width, height } = page.getSize()

      const pageNumber = startNumber + i
      const numberLabel = `${prefix}${this.formatPageNumber(pageNumber, numberingStyle)}${suffix}`
      const text = this.resolveTemplate(template, {
        pageNumber: numberLabel,
        totalPages
      })
      const textWidth = font.widthOfTextAtSize(text, fontSize)

      let x: number, y: number
      const horizontalMargin = Math.max(0, marginX)
      const verticalMargin = Math.max(0, marginY)

      switch (position) {
        case 'top-left':
          x = horizontalMargin; y = height - verticalMargin - fontSize
          break
        case 'top-center':
          x = (width - textWidth) / 2; y = height - verticalMargin - fontSize
          break
        case 'top-right':
          x = width - horizontalMargin - textWidth; y = height - verticalMargin - fontSize
          break
        case 'bottom-left':
          x = horizontalMargin; y = verticalMargin
          break
        case 'bottom-right':
          x = width - horizontalMargin - textWidth; y = verticalMargin
          break
        case 'left':
          x = horizontalMargin; y = verticalMargin
          break
        case 'right':
          x = width - horizontalMargin - textWidth; y = verticalMargin
          break
        case 'center':
        case 'bottom-center':
        default:
          x = (width - textWidth) / 2; y = verticalMargin
          break
      }

      page.drawText(text, {
        x,
        y,
        size: fontSize,
        font,
        color: rgb(normalizedColor.r, normalizedColor.g, normalizedColor.b),
      })
      if (underline) {
        page.drawLine({
          start: { x, y: y - 2 },
          end: { x: x + textWidth, y: y - 2 },
          thickness: Math.max(0.5, fontSize / 24),
          color: rgb(normalizedColor.r, normalizedColor.g, normalizedColor.b)
        })
      }
    }

    return await pdfDoc.save()
  }

  async addHeadersFooters(pdfData: Uint8Array, options: any = {}): Promise<Uint8Array> {
    const pdfDoc = await PDFDocument.load(pdfData)
    const {
      pageIndices = pdfDoc.getPageIndices(),
      header = {},
      footer = {},
      fontSize = 10,
      fontFamily = 'Helvetica',
      bold = false,
      italic = false,
      color = '#000000',
      marginTop = 30,
      marginBottom = 30,
      leftMargin = 50,
      rightMargin = 50,
      filename = '',
      dateFormat,
      timeFormat
    } = options
    if (pageIndices.length === 0) throw new Error('Select at least one page.')
    const font = await pdfDoc.embedFont(this.getPageNumberFont(fontFamily, bold, italic))
    const normalizedColor = this.normalizeColor(color)
    const textColor = rgb(normalizedColor.r, normalizedColor.g, normalizedColor.b)
    const context = {
      filename, dateFormat, timeFormat, totalPages: pdfDoc.getPageCount(), now: new Date(),
      author: pdfDoc.getAuthor(), title: pdfDoc.getTitle(), subject: pdfDoc.getSubject(), creator: pdfDoc.getCreator()
    }
    let didStamp = false
    for (const pageIndex of pageIndices) {
      const page = pdfDoc.getPage(pageIndex)
      const box = page.getCropBox()
      const angle = ((page.getRotation().angle % 360) + 360) % 360
      const width = angle % 180 ? box.height : box.width
      const height = angle % 180 ? box.width : box.height
      for (const [band, y] of [[header, height - marginTop], [footer, marginBottom]] as const) {
        for (const alignment of ['left', 'center', 'right'] as const) {
          const text = renderHeaderFooterText(band[alignment] || '', { ...context, pageNumber: pageIndex + 1 })
          if (!text.trim()) continue
          const textWidth = font.widthOfTextAtSize(text, fontSize)
          const x = alignment === 'left' ? leftMargin
            : alignment === 'right' ? width - rightMargin - textWidth : (width - textWidth) / 2
          const [pdfX, pdfY] = angle === 90 ? [box.width - y, x]
            : angle === 180 ? [box.width - x, box.height - y]
            : angle === 270 ? [y, box.height - x] : [x, y]
          page.drawText(text, { x: box.x + pdfX, y: box.y + pdfY, rotate: degrees(angle), size: fontSize, font, color: textColor })
          didStamp = true
        }
      }
    }
    if (!didStamp) throw new Error('Enter header or footer text that resolves to a visible value.')
    return await pdfDoc.save()
  }

  async cropPages(
    pdfData: Uint8Array,
    cropBoxes: Array<{ pageIndex: number; x: number; y: number; width: number; height: number }>
  ): Promise<Uint8Array> {
    const pdfDoc = await PDFDocument.load(pdfData)

    for (const { pageIndex, x, y, width, height } of cropBoxes) {
      const page = pdfDoc.getPage(pageIndex)
      page.setCropBox(x, y, width, height)
    }

    return await pdfDoc.save()
  }

  async nUpLayout(pdfDatas: Uint8Array[], options: any = {}): Promise<Uint8Array> {
    const {
      cols = 2,
      rows = 2,
      pageOrder = 'horizontal',
      fillOrder = 'row-first',
      startPosition = 'top-left',
      spacing = 10,
      margin = 20,
      gutterH = spacing,
      gutterV = spacing,
      units = 'points',
      orientation = 'auto',
      scaling = 'fit',
      customScale = 1.0,
      border = { width: 0, color: '#000000' },
      borderStyle = 'solid',
      backgroundColor = '#ffffff',
      addPageNumbers = false,
      pageNumbers,
      centerPages = true,
      maintainAspectRatio = true,
      paperSize = 'Letter',
      customWidth,
      customHeight,
      booklet = false
    } = options

    if (pdfDatas.length === 0 || !Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1) {
      throw new Error('Choose at least one PDF page and a valid row and column count.')
    }

    const outputPdf = await PDFDocument.create()
    const mergedSourcePdf = await PDFDocument.create()
    for (const pdfData of pdfDatas) {
      const sourcePdf = await PDFDocument.load(pdfData)
      const copiedPages = await mergedSourcePdf.copyPages(sourcePdf, sourcePdf.getPageIndices())
      copiedPages.forEach(page => mergedSourcePdf.addPage(page))
    }

    const sourcePageCount = mergedSourcePdf.getPageCount()
    if (sourcePageCount === 0) {
      throw new Error('The selected PDFs do not contain any pages.')
    }

    const paperSizes: Record<string, [number, number]> = {
      A4: [210, 297], Letter: [215.9, 279.4], Legal: [215.9, 355.6],
      A3: [297, 420], A5: [148, 210], Custom: [customWidth, customHeight]
    }
    const paper = paperSizes[paperSize]
    if (!paper || paper.some(value => !Number.isFinite(value) || value <= 0)) {
      throw new Error('Choose a valid output paper size.')
    }
    const pointsPerUnit = units === 'mm' ? 72 / 25.4 : units === 'inches' ? 72 : 1
    const paperPoints = paper.map(value => value * 72 / 25.4)
    const isLandscape = orientation === 'auto' ? cols > rows : orientation === 'landscape'
    const pageWidth = isLandscape ? Math.max(...paperPoints) : Math.min(...paperPoints)
    const pageHeight = isLandscape ? Math.min(...paperPoints) : Math.max(...paperPoints)
    const outerMargin = margin * pointsPerUnit
    const horizontalSpacing = gutterH * pointsPerUnit
    const verticalSpacing = gutterV * pointsPerUnit

    const pagesPerSheet = booklet ? 2 : cols * rows
    const bookletPageCount = booklet ? Math.ceil(sourcePageCount / 4) * 4 : sourcePageCount
    const totalSheets = booklet ? bookletPageCount / 2 : Math.ceil(sourcePageCount / pagesPerSheet)
    const bgColor = this.normalizeColor(backgroundColor, { r: 1, g: 1, b: 1 })
    const borderColor = this.normalizeColor(border.color, { r: 0, g: 0, b: 0 })
    const numberSettings = pageNumbers || { enabled: addPageNumbers, format: 'original' }
    const numberFont = numberSettings.enabled && numberSettings.format !== 'none'
      ? await outputPdf.embedFont(StandardFonts.Helvetica)
      : null
    const numberColor = this.normalizeColor(numberSettings.color, { r: 0, g: 0, b: 0 })

    for (let sheet = 0; sheet < totalSheets; sheet++) {
      const outputPage = outputPdf.addPage([pageWidth, pageHeight])

      if (backgroundColor.toLowerCase() !== '#ffffff') {
        outputPage.drawRectangle({
          x: 0,
          y: 0,
          width: pageWidth,
          height: pageHeight,
          color: rgb(bgColor.r, bgColor.g, bgColor.b)
        })
      }

      const cellWidth = (pageWidth - 2 * outerMargin - (cols - 1) * horizontalSpacing) / cols
      const cellHeight = (pageHeight - 2 * outerMargin - (rows - 1) * verticalSpacing) / rows
      if (cellWidth <= 0 || cellHeight <= 0) {
        throw new Error('Margins and gutters are too large for the selected paper size.')
      }
      const sheetStart = sheet * pagesPerSheet
      const pageIndices: Array<number | null> = booklet
        ? (() => {
            const sheetNumber = Math.floor(sheet / 2)
            const sidePageIndices = sheet % 2 === 0
              ? [bookletPageCount - 1 - sheetNumber, sheetNumber]
              : [sheetNumber + 1, bookletPageCount - 2 - sheetNumber]
            return sidePageIndices.map(pageIndex => pageIndex < sourcePageCount ? pageIndex : null)
          })()
        : Array.from(
            { length: Math.min(pagesPerSheet, sourcePageCount - sheetStart) },
            (_, index) => sheetStart + index
          )
      const basePageOrder = String(pageOrder).replace('reverse-', '')
      if (!booklet && String(pageOrder).startsWith('reverse-')) pageIndices.reverse()
      const verticalOrder = !booklet && (fillOrder === 'column-first' || basePageOrder === 'vertical')

      for (let pos = 0; pos < pageIndices.length; pos++) {
        const sourcePageIndex = pageIndices[pos]
        if (sourcePageIndex === null) continue

        const sourcePage = mergedSourcePdf.getPage(sourcePageIndex)
        const [embeddedPage] = await outputPdf.embedPages([sourcePage])
        const { col, row } = getNUpCell(pos, rows, cols, verticalOrder, booklet ? 'top-left' : startPosition)
        const cellX = outerMargin + col * (cellWidth + horizontalSpacing)
        const cellY = pageHeight - outerMargin - (row + 1) * cellHeight - row * verticalSpacing
        let x = cellX
        let y = cellY
        const { width: originalWidth, height: originalHeight } = sourcePage.getSize()
        const fitScale = Math.min(cellWidth / originalWidth, cellHeight / originalHeight)
        let scaleX: number
        let scaleY: number
        if (scaling === 'custom') {
          scaleX = customScale
          scaleY = customScale
        } else if (scaling === 'actual-size') {
          scaleX = Math.min(1, fitScale)
          scaleY = scaleX
        } else if (scaling === 'fill') {
          scaleX = Math.max(cellWidth / originalWidth, cellHeight / originalHeight)
          scaleY = scaleX
        } else if (scaling === 'fit' && maintainAspectRatio) {
          scaleX = fitScale
          scaleY = fitScale
        } else {
          scaleX = cellWidth / originalWidth
          scaleY = cellHeight / originalHeight
        }
        const scaledWidth = originalWidth * scaleX
        const scaledHeight = originalHeight * scaleY
        if (centerPages) {
          x += (cellWidth - scaledWidth) / 2
          y += (cellHeight - scaledHeight) / 2
        }

        if (scaling === 'fill') {
          outputPage.pushOperators(pushGraphicsState(), rectangle(cellX, cellY, cellWidth, cellHeight), clip(), endPath())
        }
        outputPage.drawPage(embeddedPage, {
          x,
          y,
          width: scaledWidth,
          height: scaledHeight
        })
        if (scaling === 'fill') outputPage.pushOperators(popGraphicsState())

        if (border.width > 0) {
          outputPage.drawRectangle({
            x: cellX,
            y: cellY,
            width: cellWidth,
            height: cellHeight,
            borderColor: rgb(borderColor.r, borderColor.g, borderColor.b),
            borderWidth: border.width,
            borderDashArray: borderStyle === 'dashed' ? [6, 4] : borderStyle === 'dotted' ? [1, 3] : undefined
          })
        }

        if (numberFont) {
          const number = !booklet && numberSettings.format === 'sequential' ? sheetStart + pos + 1 : sourcePageIndex + 1
          const label = String(number)
          const size = numberSettings.fontSize || 8
          const textWidth = numberFont.widthOfTextAtSize(label, size)
          const numberX = cellX + (cellWidth - textWidth) / 2
          const numberY = numberSettings.position === 'outside'
            ? Math.max(2, cellY + cellHeight - size - 2)
            : numberSettings.position === 'margin'
              ? Math.max(2, cellY - size - 2)
              : cellY + 3
          outputPage.drawText(label, {
            x: numberX,
            y: numberY,
            size,
            font: numberFont,
            color: rgb(numberColor.r, numberColor.g, numberColor.b)
          })
        }
      }
    }

    return await outputPdf.save()
  }

  async posterize(pdfData: Uint8Array, options: any = {}): Promise<Uint8Array> {
    const {
      scaleMode = 'fit',
      customScale = 2.0,
      tileSize = { width: 595, height: 842 }, // A4 by default
      orientation = 'auto',
      overlap = 20,
      margin = 20,
      addCutLines = true,
      cutLineStyle = 'dashed',
      cutLineColor = '#cccccc',
      addLabels = true,
      labelPosition = 'corner'
    } = options

    const sourcePdf = await PDFDocument.load(pdfData)
    const sourcePageCount = sourcePdf.getPageCount()

    if (sourcePageCount === 0) {
      throw new Error('The PDF has no pages to tile.')
    }

    const outputPdf = await PDFDocument.create()

    // Parse cut line color
    const cutColor = cutLineColor.startsWith('#')
      ? {
        r: parseInt(cutLineColor.slice(1, 3), 16) / 255,
        g: parseInt(cutLineColor.slice(3, 5), 16) / 255,
        b: parseInt(cutLineColor.slice(5, 7), 16) / 255
      }
      : { r: 0.8, g: 0.8, b: 0.8 }

    for (let pageIndex = 0; pageIndex < sourcePageCount; pageIndex++) {
      const sourcePage = sourcePdf.getPage(pageIndex)
      const box = sourcePage.getCropBox()
      const angle = ((sourcePage.getRotation().angle % 360) + 360) % 360
      const swapped = angle % 180 !== 0
      const visualSize = { width: swapped ? box.height : box.width, height: swapped ? box.width : box.height }
      const layout = getPosterLayout(visualSize, { tileSize, orientation, margin, overlap, scaleMode, customScale })
      const { cols: tilesX, rows: tilesY, width, height, printWidth, printHeight, scale, stepX, stepY, scaledHeight } = layout
      const embeddedPage = await outputPdf.embedPage(sourcePage, {
        left: box.x, right: box.x + box.width, bottom: box.y, top: box.y + box.height
      })
      for (let tileY = 0; tileY < tilesY; tileY++) {
        for (let tileX = 0; tileX < tilesX; tileX++) {
          const tilePage = outputPdf.addPage([width, height])
          const x = margin - tileX * stepX
          const y = height - margin - scaledHeight + tileY * stepY
          const shiftX = angle === 180 ? box.width : angle === 270 ? box.height : 0
          const shiftY = angle === 90 ? box.width : angle === 180 ? box.height : 0
          tilePage.pushOperators(pushGraphicsState(), rectangle(margin, margin, printWidth, printHeight), clip(), endPath())
          tilePage.drawPage(embeddedPage, {
            x: x + shiftX * scale, y: y + shiftY * scale,
            width: box.width * scale, height: box.height * scale, rotate: degrees(-angle)
          })
          tilePage.pushOperators(popGraphicsState())

          // Add cut lines if requested
          if (addCutLines) {
            const lineWidth = 1

            // Draw border cut lines
            tilePage.drawRectangle({
              x: margin,
              y: margin,
              width: width - 2 * margin,
              height: height - 2 * margin,
              borderColor: rgb(cutColor.r, cutColor.g, cutColor.b),
              borderWidth: lineWidth,
              borderDashArray: cutLineStyle === 'dashed' ? [5, 5] : cutLineStyle === 'dotted' ? [2, 2] : undefined
            })

            // Draw overlap indicators if there's overlap
            if (overlap > 0 && (tileX > 0 || tileY > 0 || tileX < tilesX - 1 || tileY < tilesY - 1)) {
              // Left overlap
              if (tileX > 0) {
                tilePage.drawLine({
                  start: { x: margin + overlap, y: margin },
                  end: { x: margin + overlap, y: height - margin },
                  color: rgb(cutColor.r, cutColor.g, cutColor.b),
                  thickness: lineWidth,
                  dashArray: cutLineStyle === 'dashed' ? [5, 5] : cutLineStyle === 'dotted' ? [2, 2] : undefined
                })
              }

              // Top overlap
              if (tileY > 0) {
                tilePage.drawLine({
                  start: { x: margin, y: height - margin - overlap },
                  end: { x: width - margin, y: height - margin - overlap },
                  color: rgb(cutColor.r, cutColor.g, cutColor.b),
                  thickness: lineWidth,
                  dashArray: cutLineStyle === 'dashed' ? [5, 5] : cutLineStyle === 'dotted' ? [2, 2] : undefined
                })
              }
            }
          }

          // Add labels if requested
          if (addLabels) {
            const label = `R${tileY + 1} C${tileX + 1}`
            const fontSize = 12

            let labelX: number, labelY: number
            if (labelPosition === 'corner') {
              labelX = width - margin - 30
              labelY = height - margin - 15
            } else {
              labelX = width - margin - 30
              labelY = margin + 5
            }

            // Draw label background
            tilePage.drawRectangle({
              x: labelX - 15,
              y: labelY - 8,
              width: 30,
              height: 16,
              color: rgb(1, 1, 1),
              borderColor: rgb(0, 0, 0),
              borderWidth: 1
            })

            tilePage.drawText(label, {
              x: labelX - 8,
              y: labelY,
              size: fontSize,
              color: rgb(0, 0, 0)
            })
          }
        }
      }
    }

    return await outputPdf.save()
  }

  private async isPageBlank(pdfData: Uint8Array, pageIndex: number): Promise<boolean> {
    const imageData = await this.renderPageAsImage(pdfData, pageIndex, { scale: 0.25 })
    const pixels = imageData.data
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index + 3] > 8 && (pixels[index] < 250 || pixels[index + 1] < 250 || pixels[index + 2] < 250)) {
        return false
      }
    }
    return true
  }

  async interleavePages(pdfDatas: Uint8Array[], options: any = {}): Promise<Uint8Array> {
    const {
      mode = 'zip',
      customPattern = [1, 2, 1, 2],
      insertAfter = 1,
      skipBlankPages = false,
      preserveOrder = true
    } = options

    const outputPdf = await PDFDocument.create()
    const sourcePdfs = await Promise.all(pdfDatas.map(data => PDFDocument.load(data)))

    if (sourcePdfs.length === 0) {
      throw new Error('Select at least one PDF to interleave.')
    }

    const pageIndicesByDocument: number[][] = []
    for (let pdfIndex = 0; pdfIndex < sourcePdfs.length; pdfIndex++) {
      const pdf = sourcePdfs[pdfIndex]
      const pageCount = pdf.getPageCount()
      const pageIndices: number[] = []

      for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
        if (skipBlankPages && await this.isPageBlank(pdfDatas[pdfIndex], pageIndex)) continue
        pageIndices.push(pageIndex)
      }
      if (!preserveOrder) pageIndices.reverse()
      pageIndicesByDocument.push(pageIndices)
    }

    let pagesToAdd: Array<{ pdfIndex: number; pageIndex: number }> = []

    switch (mode) {
      case 'zip': {
        const maxPages = Math.max(...pageIndicesByDocument.map(indices => indices.length))
        for (let pageIndex = 0; pageIndex < maxPages; pageIndex++) {
          for (let pdfIndex = 0; pdfIndex < sourcePdfs.length; pdfIndex++) {
            const sourcePageIndex = pageIndicesByDocument[pdfIndex][pageIndex]
            if (sourcePageIndex !== undefined) {
              pagesToAdd.push({ pdfIndex, pageIndex: sourcePageIndex })
            }
          }
        }
        break
      }

      case 'alternate': {
        for (let pdfIndex = 0; pdfIndex < sourcePdfs.length; pdfIndex++) {
          for (const pageIndex of pageIndicesByDocument[pdfIndex]) {
            pagesToAdd.push({ pdfIndex, pageIndex })
          }
        }
        break
      }

      case 'burst': {
        const mainPages = pageIndicesByDocument[0]
        const splitIndex = Math.max(0, Math.min(mainPages.length, insertAfter))
        for (const pageIndex of mainPages.slice(0, splitIndex)) {
          pagesToAdd.push({ pdfIndex: 0, pageIndex })
        }
        for (let pdfIndex = 1; pdfIndex < sourcePdfs.length; pdfIndex++) {
          for (const pageIndex of pageIndicesByDocument[pdfIndex]) {
            pagesToAdd.push({ pdfIndex, pageIndex })
          }
        }
        for (const pageIndex of mainPages.slice(splitIndex)) {
          pagesToAdd.push({ pdfIndex: 0, pageIndex })
        }
        break
      }

      case 'custom': {
        if (!Array.isArray(customPattern) || customPattern.length === 0) {
          throw new Error('Add at least one document to the interleave pattern.')
        }
        const maxPagesPerDoc = pageIndicesByDocument.map(indices => indices.length)
        const currentPageIndex = new Array(sourcePdfs.length).fill(0)
        const patternedDocuments = new Set<number>(customPattern.filter(
          (index: number) => Number.isInteger(index) && index >= 1 && index <= sourcePdfs.length
        ))
        if (maxPagesPerDoc.some((count, index) => count > 0 && !patternedDocuments.has(index + 1))) {
          throw new Error('The interleave pattern must include every selected PDF that has pages.')
        }

        let patternIndex = 0
        while (currentPageIndex.some((idx, docIdx) => idx < maxPagesPerDoc[docIdx])) {
          const docIndex = customPattern[patternIndex] - 1 // Convert to 0-based

          if (docIndex >= 0 && docIndex < sourcePdfs.length && currentPageIndex[docIndex] < maxPagesPerDoc[docIndex]) {
            const pageIndex = pageIndicesByDocument[docIndex][currentPageIndex[docIndex]]
            pagesToAdd.push({ pdfIndex: docIndex, pageIndex })
            currentPageIndex[docIndex]++
          }

          patternIndex = (patternIndex + 1) % customPattern.length
        }
        break
      }
      default:
        throw new Error(`Unsupported interleave mode: ${mode}`)
    }

    if (pagesToAdd.length === 0) {
      throw new Error('No pages were available to interleave.')
    }

    for (const { pdfIndex, pageIndex } of pagesToAdd) {
      const sourcePdf = sourcePdfs[pdfIndex]
      const [copiedPage] = await outputPdf.copyPages(sourcePdf, [pageIndex])
      outputPdf.addPage(copiedPage)
    }

    return await outputPdf.save()
  }

  private async optimizeWithQpdf(bytes: Uint8Array): Promise<Uint8Array> {
    try {
      if (!this.qpdfInstancePromise) {
        this.qpdfInstancePromise = (async () => {
          const { log, error } = console
          console.log = () => undefined
          console.error = () => undefined
          try {
            const locateFile = () => {
              if (typeof self !== 'undefined' && self.location) {
                return new URL(wasmUrl, self.location.href).href
              }
              return wasmUrl
            }
            return await createQpdf({ locateFile })
          } finally {
            console.log = log
            console.error = error
          }
        })().catch((err) => {
          this.qpdfInstancePromise = undefined
          throw err
        })
      }
      const qpdf = await this.qpdfInstancePromise
      const randId = Math.random().toString(36).slice(2, 7)
      const inPath = `/in_${randId}.pdf`
      const outPath = `/out_${randId}.pdf`

      qpdf.FS.writeFile(inPath, bytes)
      const args = [
        '--recompress-flate',
        '--compression-level=9',
        '--object-streams=generate',
        inPath,
        outPath
      ]
      const exitCode = qpdf.callMain(args)
      if (exitCode === 0) {
        const qpdfBytes = new Uint8Array(qpdf.FS.readFile(outPath))
        try { qpdf.FS.unlink(outPath) } catch {}
        try { qpdf.FS.unlink(inPath) } catch {}
        if (qpdfBytes.length > 0 && qpdfBytes.length < bytes.length) {
          return qpdfBytes
        }
      } else {
        try { qpdf.FS.unlink(inPath) } catch {}
        try { qpdf.FS.unlink(outPath) } catch {}
      }
    } catch (err) {
      console.warn('QPDF structural optimization skipped:', err)
    }
    return bytes
  }

  private async downsamplePdfImages(
    pdfDoc: PDFDocument,
    maxDpi: number,
    jpegQuality: number,
    grayscale: boolean
  ): Promise<number> {
    let imagesReplaced = 0
    const maxDim = Math.round(11 * Math.max(72, maxDpi))
    const processedImages = new Map<string, PDFRef>()
    const pages = pdfDoc.getPages()

    for (const page of pages) {
      const resources = page.node.Resources()
      if (!resources) continue
      const xObject = resources.lookup(PDFName.of('XObject'))
      if (!(xObject instanceof PDFDict)) continue

      for (const key of xObject.keys()) {
        const refOrObj = xObject.get(key)
        const obj = pdfDoc.context.lookup(refOrObj)
        if (!(obj instanceof PDFStream) && !(obj instanceof PDFRawStream)) continue
        const dict = obj.dict
        if (!dict) continue
        const subtype = dict.lookup(PDFName.of('Subtype'))
        if (subtype?.toString() !== '/Image') continue

        const refStr = refOrObj.toString()
        if (processedImages.has(refStr)) {
          xObject.set(key, processedImages.get(refStr)!)
          continue
        }

        try {
          const contents = typeof (obj as any).getContents === 'function' ? (obj as any).getContents() : (obj as any).contents
          if (!contents || contents.length < 500) continue

          const isJpeg = contents[0] === 0xff && contents[1] === 0xd8
          const filter = dict.lookup(PDFName.of('Filter'))?.toString()
          const isDct = filter === '/DCTDecode'

          let blob = new Blob([contents], { type: isJpeg || isDct ? 'image/jpeg' : 'image/png' })
          let imgBitmap: ImageBitmap | null = null
          try {
            imgBitmap = await createImageBitmap(blob)
          } catch {
            try {
              blob = new Blob([contents], { type: isJpeg ? 'image/png' : 'image/jpeg' })
              imgBitmap = await createImageBitmap(blob)
            } catch {
              imgBitmap = null
            }
          }

          if (!imgBitmap) continue

          const bWidth = imgBitmap.width
          const bHeight = imgBitmap.height
          if (!bWidth || !bHeight) {
            imgBitmap.close()
            continue
          }

          const scale = Math.min(1, maxDim / Math.max(bWidth, bHeight))
          const targetW = Math.max(1, Math.round(bWidth * scale))
          const targetH = Math.max(1, Math.round(bHeight * scale))

          if (scale >= 0.99 && isJpeg && contents.length < 35000 && !grayscale) {
            imgBitmap.close()
            continue
          }

          const offscreen = new OffscreenCanvas(targetW, targetH)
          const ctx = offscreen.getContext('2d')
          if (!ctx) {
            imgBitmap.close()
            continue
          }

          if (grayscale) {
            ctx.filter = 'grayscale(100%)'
          }
          ctx.drawImage(imgBitmap, 0, 0, targetW, targetH)
          imgBitmap.close()

          const compressedBlob = await offscreen.convertToBlob({
            type: 'image/jpeg',
            quality: jpegQuality
          })
          const compressedBytes = new Uint8Array(await compressedBlob.arrayBuffer())

          if (compressedBytes.length < contents.length * 0.95) {
            const newImg = await pdfDoc.embedJpg(compressedBytes)
            xObject.set(key, newImg.ref)
            if (refOrObj instanceof PDFRef) {
              pdfDoc.context.delete(refOrObj)
            }
            processedImages.set(refStr, newImg.ref)
            imagesReplaced++
          }
        } catch (imgErr) {
          console.warn('Skipping image XObject compression:', imgErr)
        }
      }
    }

    return imagesReplaced
  }

  async compressPDF(pdfData: Uint8Array, options: any = {}): Promise<Uint8Array> {
    const configOpt = options.config || options
    const preset = configOpt.preset || 'web'
    const isArchive = preset === 'archive'
    const isPrint = preset === 'print'
    const isMaximum = preset === 'maximum'

    const maxDpi = typeof configOpt.imageProcessing?.maxImageDPI === 'number'
      ? configOpt.imageProcessing.maxImageDPI
      : (isMaximum ? 100 : isPrint ? 300 : isArchive ? 600 : 150)

    const rawQuality = configOpt.imageProcessing?.jpegQuality
      ?? (typeof configOpt.quality?.images === 'number' ? configOpt.quality.images * 100 : undefined)
    const jpegQuality = Math.min(0.95, Math.max(0.1, (rawQuality ? rawQuality / 100 : (isMaximum ? 0.6 : isPrint ? 0.88 : 0.75))))

    const downsampleImages = configOpt.imageProcessing?.downsampleImages !== undefined
      ? Boolean(configOpt.imageProcessing.downsampleImages)
      : !isArchive

    const removeMetadata = Boolean(configOpt.optimization?.removeMetadata ?? isMaximum)
    const removeThumbnails = Boolean(configOpt.optimization?.removeThumbnails ?? true)
    const removeAnnotations = Boolean(configOpt.optimization?.removeAnnotations ?? false)
    const grayscale = Boolean(configOpt.imageProcessing?.grayscaleCompression ?? false)

    let intermediate = pdfData

    try {
      const pdfDoc = await PDFDocument.load(pdfData, { ignoreEncryption: true })

      if (removeMetadata) {
        try {
          pdfDoc.catalog.delete(PDFName.of('PieceInfo'))
          pdfDoc.catalog.delete(PDFName.of('Metadata'))
        } catch {}
      }

      if (removeThumbnails) {
        try {
          pdfDoc.getPages().forEach(page => {
            page.node.delete(PDFName.of('Thumb'))
          })
        } catch {}
      }

      if (removeAnnotations) {
        try {
          pdfDoc.getPages().forEach(page => {
            page.node.delete(PDFName.of('Annots'))
          })
        } catch {}
      }

      if (downsampleImages) {
        await this.downsamplePdfImages(pdfDoc, maxDpi, jpegQuality, grayscale)
      }

      intermediate = await pdfDoc.save({
        useObjectStreams: true,
        addDefaultPage: false
      })
    } catch (docErr) {
      console.warn('pdf-lib optimization encountered an issue, continuing with input:', docErr)
    }

    // Run QPDF structural optimization
    const optimized = await this.optimizeWithQpdf(intermediate)

    const candidates = [pdfData, intermediate, optimized].filter(b => b && b.length > 0)
    candidates.sort((a, b) => a.length - b.length)
    return candidates[0]
  }

  async setMetadata(pdfData: Uint8Array, metadata: any): Promise<Uint8Array> {
    const pdfDoc = await PDFDocument.load(pdfData, { updateMetadata: false })

    if (typeof metadata.title === 'string') pdfDoc.setTitle(metadata.title)
    if (typeof metadata.author === 'string') pdfDoc.setAuthor(metadata.author)
    if (typeof metadata.subject === 'string') pdfDoc.setSubject(metadata.subject)
    if (Array.isArray(metadata.keywords)) pdfDoc.setKeywords([metadata.keywords.join(', ')])
    else if (typeof metadata.keywords === 'string') pdfDoc.setKeywords([metadata.keywords])
    if (typeof metadata.creator === 'string') pdfDoc.setCreator(metadata.creator)
    if (typeof metadata.producer === 'string') pdfDoc.setProducer(metadata.producer)
    if (typeof metadata.language === 'string') pdfDoc.setLanguage(metadata.language)
    if (metadata.creationDate instanceof Date) pdfDoc.setCreationDate(metadata.creationDate)
    if (metadata.modificationDate instanceof Date) pdfDoc.setModificationDate(metadata.modificationDate)

    return await pdfDoc.save()
  }

  async flattenForms(pdfData: Uint8Array): Promise<Uint8Array> {
    const pdfDoc = await PDFDocument.load(pdfData)
    const form = pdfDoc.getForm()

    // Flatten all form fields
    form.flatten()

    return await pdfDoc.save()
  }

  async removeAnnotations(pdfData: Uint8Array): Promise<Uint8Array> {
    const pdf = await PDFDocument.load(pdfData, { updateMetadata: false })
    let removed = 0
    for (const page of pdf.getPages()) {
      const annotations = page.node.Annots()
      if (!annotations) continue
      for (let index = annotations.size() - 1; index >= 0; index--) {
        const annotation = annotations.lookupMaybe(index, PDFDict)
        const subtype = annotation?.lookupMaybe(PDFName.of('Subtype'), PDFName)
        if (!subtype || subtype === PDFName.of('Widget')) continue
        annotations.remove(index)
        removed++
      }
    }
    if (!removed) throw new Error('No removable page annotations were found. Form fields are kept.')
    return pdf.save({ updateFieldAppearances: false })
  }

  async findBlankPages(pdfData: Uint8Array): Promise<number[]> {
    const pdf = await PDFDocument.load(pdfData, { updateMetadata: false })
    const task = await this.getPdfJsDocument(pdfData)
    const blankPages: number[] = []
    try {
      const doc = await task.promise
      for (const pageIndex of pdf.getPageIndices()) {
        if (pdf.getPage(pageIndex).node.Annots()?.size()) continue
        const page = await doc.getPage(pageIndex + 1)
        const { items } = await page.getTextContent()
        if (items.some(item => 'str' in item && item.str.trim())) continue
        const viewport = page.getViewport({ scale: 1 })
        const canvas = new OffscreenCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
        const canvasContext = canvas.getContext('2d')
        if (!canvasContext) throw new Error('Could not render the page for blank-page detection.')
        try {
          await page.render({
            canvas: null,
            canvasContext: canvasContext as unknown as CanvasRenderingContext2D,
            viewport
          }).promise
          const { data } = canvasContext.getImageData(0, 0, canvas.width, canvas.height)
          let blank = true
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] && (data[i] < 254 || data[i + 1] < 254 || data[i + 2] < 254)) {
              blank = false
              break
            }
          }
          if (blank) blankPages.push(pageIndex)
        } finally {
          canvas.width = canvas.height = 0
          page.cleanup()
        }
      }
      return blankPages
    } finally {
      await task.destroy()
    }
  }

  async removePages(pdfData: Uint8Array, pageIndices: number[]): Promise<Uint8Array> {
    const pdf = await PDFDocument.load(pdfData, { updateMetadata: false })
    const indices = [...new Set(pageIndices)].sort((a, b) => b - a)
    const count = pdf.getPageCount()
    if (!indices.length || indices.length >= count || indices.some(index => !Number.isInteger(index) || index < 0 || index >= count)) {
      throw new Error('Choose valid pages to remove and keep at least one page.')
    }
    for (const index of indices) pdf.removePage(index)
    return pdf.save({ updateFieldAppearances: false })
  }

  async sanitizePDF(pdfData: Uint8Array, options: any = {}): Promise<Uint8Array> {
    const {
      removeMetadata = true,
      removeJavaScript = true,
      removeEmbeddedFiles = true
    } = options

    if (removeJavaScript || removeEmbeddedFiles) {
      throw new Error('Removing PDF scripts and embedded files is not available.')
    }

    const pdfDoc = await PDFDocument.load(pdfData)

    if (removeMetadata) {
      pdfDoc.setTitle('')
      pdfDoc.setAuthor('')
      pdfDoc.setSubject('')
      pdfDoc.setKeywords([])
      pdfDoc.setCreator('')
      pdfDoc.setProducer('')
    }

    return await pdfDoc.save()
  }


  async analyzeEncryption(pdfData: Uint8Array): Promise<any> {
    const loadingTask = await this.getPdfJsDocument(pdfData)
    try {
      // Load with pdf.js to analyze encryption
      const pdfDocument = await loadingTask.promise
      const permissions = await pdfDocument.getPermissions()
      await pdfDocument.destroy()

      const isEncrypted = permissions !== null
      const permissionFlags = new Set(permissions || [])

      return {
        isEncrypted,
        isPasswordProtected: false,
        canPrint: !isEncrypted || permissionFlags.has(0x04),
        canCopy: !isEncrypted || permissionFlags.has(0x10),
        canModify: !isEncrypted || permissionFlags.has(0x08)
      }
    } catch (error: any) {
      if (error.name === 'PasswordException') {
        return {
          isEncrypted: true,
          isPasswordProtected: true,
          canPrint: null,
          canCopy: null,
          canModify: null
        }
      }
      throw new Error(`Failed to analyze PDF encryption: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      await loadingTask.destroy()
    }
  }

  async testPassword(pdfData: Uint8Array, password: string): Promise<boolean> {
    try {
      const loadingTask = pdfjsLib.getDocument({
        data: pdfData,
        password: password
      })
      await loadingTask.promise
      return true
    } catch (error) {
      return false
    }
  }

  async detectFormFields(pdfData: Uint8Array): Promise<FillablePdfField[]> {
    const pdfDoc = await PDFDocument.load(pdfData)
    return pdfDoc.getForm().getFields().flatMap<FillablePdfField>(field => {
      const name = field.getName()
      const base = { name, id: name, required: field.isRequired(), readonly: field.isReadOnly() }
      if (field instanceof PDFTextField) {
        return [{
          ...base, type: field.isMultiline() ? 'textarea' : 'text',
          value: field.getText() ?? '', maxLength: field.getMaxLength()
        }]
      }
      if (field instanceof PDFCheckBox) {
        return [{ ...base, type: 'checkbox', value: String(field.isChecked()) }]
      }
      if ((field instanceof PDFDropdown || field instanceof PDFOptionList) && !field.isMultiselect()) {
        return [{ ...base, type: 'select', value: field.getSelected()[0] ?? '', options: field.getOptions() }]
      }
      if (field instanceof PDFRadioGroup) {
        return [{ ...base, type: 'radio', value: field.getSelected() ?? '', options: field.getOptions() }]
      }
      return []
    })
  }

  async fillForms(pdfData: Uint8Array, formData: Record<string, any>): Promise<Uint8Array> {
    const edits = Object.entries(formData)
    if (edits.length === 0) throw new Error('Change at least one form field before saving.')

    const pdfDoc = await PDFDocument.load(pdfData)
    const form = pdfDoc.getForm()
    for (const [name, value] of edits) {
      const field = form.getFieldMaybe(name)
      if (!field) throw new Error(`Form field "${name}" was not found.`)
      if (field.isReadOnly()) throw new Error(`Form field "${name}" is read-only.`)

      if (field instanceof PDFTextField && typeof value === 'string') {
        field.setText(value || undefined)
      } else if (field instanceof PDFCheckBox && typeof value === 'boolean') {
        if (value) field.check()
        else field.uncheck()
      } else if (typeof value === 'string' && (
        field instanceof PDFRadioGroup ||
        ((field instanceof PDFDropdown || field instanceof PDFOptionList) && !field.isMultiselect())
      )) {
        if (value === '') field.clear()
        else if (field.getOptions().includes(value)) field.select(value)
        else throw new Error(`Choose a valid option for form field "${name}".`)
      } else {
        throw new Error(`Unsupported value or field type for form field "${name}".`)
      }
    }
    return await pdfDoc.save()
  }

  async convertToGrayscale(pdfData: Uint8Array): Promise<Uint8Array> {
    try {
      const sourceDoc = await PDFDocument.load(pdfData)
      const newDoc = await PDFDocument.create()
      const pageCount = sourceDoc.getPageCount()

      for (let i = 0; i < pageCount; i++) {
        // Render page to image
        const imageData = await this.renderPageAsImage(pdfData, i, { scale: 2.0 })

        // Convert to grayscale on canvas
        const canvas = new OffscreenCanvas(imageData.width, imageData.height)
        const ctx = canvas.getContext('2d')!
        ctx.putImageData(imageData, 0, 0)

        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const data = pixels.data

        // Apply grayscale
        for (let j = 0; j < data.length; j += 4) {
          const avg = (data[j] * 0.299 + data[j + 1] * 0.587 + data[j + 2] * 0.114)
          data[j] = avg
          data[j + 1] = avg
          data[j + 2] = avg
        }
        ctx.putImageData(pixels, 0, 0)

        // Convert to JPEG blob
        const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 })
        const buffer = await blob.arrayBuffer()

        // Embed in new PDF
        const image = await newDoc.embedJpg(buffer)
        const page = newDoc.addPage([image.width / 2, image.height / 2]) // Scale back down

        page.drawImage(image, {
          x: 0,
          y: 0,
          width: page.getWidth(),
          height: page.getHeight()
        })
      }

      return await newDoc.save()
    } catch (error) {
      console.error('Error converting to grayscale:', error)
      throw error
    }
  }

  async convertImageToPDF(imageData: Uint8Array, options: any = {}): Promise<Uint8Array> {
    try {
      const pdfDoc = await PDFDocument.create()
      const page = pdfDoc.addPage()
      const { width, height } = page.getSize()

      let image
      // Try embedding as PNG first, then JPEG
      try {
        image = await pdfDoc.embedPng(imageData)
      } catch (e) {
        image = await pdfDoc.embedJpg(imageData)
      }

      const imgDims = image.scale(1)

      // Center image
      const x = (width - imgDims.width) / 2
      const y = (height - imgDims.height) / 2

      page.drawImage(image, {
        x: Math.max(0, x),
        y: Math.max(0, y),
        width: Math.min(width, imgDims.width),
        height: Math.min(height, imgDims.height),
      })

      return await pdfDoc.save()
    } catch (error) {
      console.error('Error converting image to PDF:', error)
      throw error
    }
  }

  async convertPDFPageToImage(
    pdfData: Uint8Array,
    pageIndex: number,
    format: 'png' | 'jpeg' | 'webp' = 'png',
    options: { dpi?: number; quality?: number } = {}
  ): Promise<Uint8Array> {
    const dpi = options.dpi ?? 144
    if (!Number.isFinite(dpi) || dpi <= 0) throw new Error('DPI must be greater than zero.')
    if (!['png', 'jpeg', 'webp'].includes(format)) throw new Error(`Unsupported image format: ${format}`)
    const imageData = await this.renderPageAsImage(pdfData, pageIndex, { scale: dpi / 72 })

    if (format === 'jpeg') {
      const pixels = imageData.data
      for (let index = 0; index < pixels.length; index += 4) {
        const alpha = pixels[index + 3] / 255
        pixels[index] = pixels[index] * alpha + 255 * (1 - alpha)
        pixels[index + 1] = pixels[index + 1] * alpha + 255 * (1 - alpha)
        pixels[index + 2] = pixels[index + 2] * alpha + 255 * (1 - alpha)
        pixels[index + 3] = 255
      }
    }

    const canvas = new OffscreenCanvas(imageData.width, imageData.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Failed to create an image conversion canvas.')
    ctx.putImageData(imageData, 0, 0)

    const quality = Math.max(0, Math.min(1, (options.quality ?? 90) / 100))
    const blob = await canvas.convertToBlob({
      type: `image/${format}`,
      ...(format === 'png' ? {} : { quality })
    })
    if (blob.type !== `image/${format}`) {
      throw new Error(`This browser cannot export ${format.toUpperCase()} images.`)
    }
    return new Uint8Array(await blob.arrayBuffer())
  }

  async addInvisibleText(pdfData: Uint8Array, pagesOcrData: any[], scale: number): Promise<Uint8Array> {
    const pdfDoc = await PDFDocument.load(pdfData)
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica)
    const loadingTask = await this.getPdfJsDocument(pdfData)
    try {
      const source = await loadingTask.promise
      for (const [index, page] of pdfDoc.getPages().entries()) {
        const words = pagesOcrData[index]?.words
        if (!words?.length) continue
        const viewport = (await source.getPage(index + 1)).getViewport({ scale })
        for (const word of words) {
          const { bbox, text } = word
          if (!bbox || !text?.trim()) continue
          const [x, y] = viewport.convertToPdfPoint(bbox.x0, bbox.y1)
          const [topX, topY] = viewport.convertToPdfPoint(bbox.x0, bbox.y0)
          const size = Math.hypot(x - topX, y - topY)
          if (!size || !Number.isFinite(size)) continue
          try {
            font.encodeText(text)
          } catch {
            throw new Error(`Page ${index + 1} contains characters unsupported by PDF text export. Use OCR Text Recognition to export the recognized text.`)
          }
          page.drawText(text, { x, y, size, font, rotate: degrees(viewport.rotation), opacity: 0 })
        }
      }
      return await pdfDoc.save()
    } finally {
      await loadingTask.destroy()
    }
  }

}

expose(new PDFWorker())
