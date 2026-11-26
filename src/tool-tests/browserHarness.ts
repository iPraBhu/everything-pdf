import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFString, StandardFonts, degrees, rgb } from 'pdf-lib'
import { getDocument, PasswordResponses, PermissionFlag } from 'pdfjs-dist'
import { buildPdfFromInputs, type ConvertToPdfInputFile, type ConvertToPdfOptions } from '../lib/convertToPdf'
import { extractPageText, getPDFInfo, loadPDFDocument, searchPageText } from '../lib/pdf'
import { processPdfSecurity } from '../lib/pdfSecurity'
import { buildPageNumberWorkerOptions, type PageNumberConfig } from '../lib/pageNumbers'
import { splitPdfByMaxSize } from '../lib/splitBySize'
import { cropAreaToPdfBox, findContentBounds, getPresetCropArea } from '../lib/cropDetection'
import { workerManager } from '../lib/workerManager'

declare global {
  interface Window {
    runToolTests?: () => Promise<ToolTestSummary>
    __toolTestStatus?: {
      state: 'idle' | 'running' | 'done' | 'failed'
      summary?: ToolTestSummary
      error?: string
    }
  }
}

type ToolTestStatus = 'passed' | 'failed'

interface ToolTestResult {
  id: string
  name: string
  status: ToolTestStatus
  durationMs: number
  details: string
}

interface ToolTestSummary {
  total: number
  passed: number
  failed: number
  results: ToolTestResult[]
}

interface Fixtures {
  basePdf: Uint8Array
  mergePdfA: Uint8Array
  mergePdfB: Uint8Array
  formPdf: Uint8Array
  posterPdf: Uint8Array
  scannedPdf: Uint8Array
  colorPdf: Uint8Array
  pngFile: File
  textFile: File
}

const convertOptions: ConvertToPdfOptions = {
  pageSize: 'letter',
  customWidth: 8.5,
  customHeight: 11,
  orientation: 'portrait',
  margins: {
    top: 72,
    bottom: 72,
    left: 72,
    right: 72
  },
  imageSettings: {
    quality: 85,
    dpi: 144,
    compression: 'auto',
    resizeMode: 'fit'
  },
  textSettings: {
    fontFamily: 'Helvetica',
    fontSize: 14,
    lineHeight: 1.5,
    encoding: 'utf-8'
  },
  outputSettings: {
    title: 'Harness Output',
    author: 'Tool Harness',
    subject: 'Integration tests',
    keywords: 'pdf,tests',
    creator: 'Tool Harness'
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message)
  }
}

async function assertRejects(operation: Promise<unknown>, message: string) {
  try {
    await operation
  } catch {
    return
  }
  throw new Error(message)
}

function normalizeText(text: string) {
  return text.replace(/\s+/g, ' ').trim().toUpperCase()
}

function blobFromCanvas(canvas: HTMLCanvasElement, type = 'image/png', quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to encode canvas content.'))
        return
      }

      resolve(blob)
    }, type, quality)
  })
}

async function createTextPdf(pageTexts: string[], size: [number, number] = [612, 792]) {
  const pdfDoc = await PDFDocument.create()
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica)

  pageTexts.forEach((text, index) => {
    const page = pdfDoc.addPage(size)
    page.drawText(`Fixture Page ${index + 1}`, {
      x: 50,
      y: size[1] - 70,
      size: 16,
      font
    })
    page.drawText(text, {
      x: 50,
      y: size[1] - 120,
      size: 22,
      font
    })
  })

  return pdfDoc.save()
}

async function createFormPdf() {
  const pdfDoc = await PDFDocument.create()
  const page = pdfDoc.addPage([612, 792])
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica)
  const form = pdfDoc.getForm()

  page.drawText('Form Fixture', { x: 50, y: 740, size: 18, font })
  page.drawText('Full Name', { x: 50, y: 700, size: 12, font })
  page.drawText('Agree Terms', { x: 50, y: 650, size: 12, font })

  const textField = form.createTextField('FullName')
  textField.setText('Original Name')
  textField.addToPage(page, { x: 140, y: 690, width: 220, height: 24 })

  const checkbox = form.createCheckBox('AgreeTerms')
  checkbox.addToPage(page, { x: 140, y: 646, width: 16, height: 16 })

  const dropdown = form.createDropdown('PreferredColor')
  dropdown.setOptions(['Red', 'Blue'])
  dropdown.select('Red')
  dropdown.addToPage(page, { x: 140, y: 605, width: 100, height: 24 })

  const radio = form.createRadioGroup('Delivery')
  radio.addOptionToPage('Pickup', page, { x: 140, y: 570, width: 16, height: 16 })
  radio.addOptionToPage('Mail', page, { x: 170, y: 570, width: 16, height: 16 })

  return pdfDoc.save()
}

async function createPngFile(name: string, draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 800
  const ctx = canvas.getContext('2d')

  if (!ctx) {
    throw new Error('Failed to create 2D context.')
  }

  draw(ctx, canvas.width, canvas.height)

  const blob = await blobFromCanvas(canvas)
  const bytes = await blob.arrayBuffer()
  return new File([bytes], name, { type: 'image/png' })
}

async function createScannedPdf(text: string) {
  const pdfDoc = await PDFDocument.create()
  const page = pdfDoc.addPage([1200, 800])
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold)

  page.drawRectangle({
    x: 0,
    y: 0,
    width: 1200,
    height: 800,
    color: rgb(1, 1, 1)
  })
  page.drawText(text, {
    x: 180,
    y: 360,
    size: 120,
    font,
    color: rgb(0.1, 0.1, 0.1)
  })

  return pdfDoc.save()
}

async function createColorPdf() {
  const pdfDoc = await PDFDocument.create()
  const page = pdfDoc.addPage([800, 600])
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold)

  page.drawRectangle({
    x: 0,
    y: 0,
    width: 800,
    height: 600,
    color: rgb(1, 1, 1)
  })
  page.drawRectangle({
    x: 80,
    y: 300,
    width: 220,
    height: 180,
    color: rgb(1, 0, 0)
  })
  page.drawRectangle({
    x: 420,
    y: 260,
    width: 220,
    height: 180,
    color: rgb(0, 0, 1)
  })
  page.drawText('COLOR', {
    x: 250,
    y: 120,
    size: 96,
    font,
    color: rgb(0, 0.5, 0)
  })

  return pdfDoc.save()
}

async function createFixtures(): Promise<Fixtures> {
  const pngFile = await createPngFile('fixture-image.png', (ctx, width, height) => {
    ctx.fillStyle = '#f7f1e3'
    ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = '#d45d42'
    ctx.fillRect(100, 100, width - 200, height - 200)
    ctx.fillStyle = '#ffffff'
    ctx.font = 'bold 96px Arial'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('IMAGE FIXTURE', width / 2, height / 2)
  })

  return {
    basePdf: await createTextPdf([
      'ALPHA PAGE ONE',
      'BRAVO PAGE TWO',
      'CHARLIE PAGE THREE'
    ]),
    mergePdfA: await createTextPdf([
      'MERGE ALPHA ONE',
      'MERGE ALPHA TWO'
    ]),
    mergePdfB: await createTextPdf([
      'MERGE BRAVO ONE',
      'MERGE BRAVO TWO'
    ]),
    formPdf: await createFormPdf(),
    posterPdf: await createTextPdf(['POSTER SOURCE PAGE'], [1200, 1600]),
    scannedPdf: await createScannedPdf('OCR SAMPLE'),
    colorPdf: await createColorPdf(),
    pngFile,
    textFile: new File(
      ['This is a text conversion fixture.\nIt should become searchable text in the output PDF.'],
      'fixture.txt',
      { type: 'text/plain' }
    )
  }
}

async function extractAllPageText(pdfData: Uint8Array) {
  const doc = await loadPDFDocument(pdfData)
  const texts: string[] = []

  try {
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
      const page = await doc.getPage(pageNumber)
      texts.push(await extractPageText(page))
    }
  } finally {
    await doc.destroy()
  }

  return texts
}

async function findMatches(pdfData: Uint8Array, query: string) {
  const doc = await loadPDFDocument(pdfData)
  const matches: number[] = []

  try {
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
      const page = await doc.getPage(pageNumber)
      const pageMatches = await searchPageText(page, query)
      if (pageMatches.length > 0) {
        matches.push(pageNumber)
      }
    }
  } finally {
    await doc.destroy()
  }

  return matches
}

async function getImageDimensions(bytes: Uint8Array) {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  const bitmap = await createImageBitmap(new Blob([buffer]))
  const dimensions = { width: bitmap.width, height: bitmap.height }
  bitmap.close()
  return dimensions
}

async function runTest(id: string, name: string, fn: () => Promise<string>): Promise<ToolTestResult> {
  const startedAt = performance.now()

  try {
    const details = await fn()
    return {
      id,
      name,
      status: 'passed',
      durationMs: Math.round(performance.now() - startedAt),
      details
    }
  } catch (error) {
    return {
      id,
      name,
      status: 'failed',
      durationMs: Math.round(performance.now() - startedAt),
      details: error instanceof Error ? error.message : 'Unknown error'
    }
  }
}

export async function runAllToolTests(): Promise<ToolTestSummary> {
  const fixtures = await createFixtures()
  const convertInputs: ConvertToPdfInputFile[] = [
    { id: 'text', file: fixtures.textFile, type: 'text', order: 0 },
    { id: 'image', file: fixtures.pngFile, type: 'image', order: 1 }
  ]

  const tests: Array<() => Promise<ToolTestResult>> = [
    () => runTest('view', 'View PDF', async () => {
      const doc = await loadPDFDocument(fixtures.basePdf)

      try {
        const info = await getPDFInfo(doc)
        const page = await doc.getPage(2)
        const matches = await searchPageText(page, 'BRAVO')

        assert(info.pageCount === 3, 'Expected the viewer fixture to contain 3 pages.')
        assert(matches.length > 0, 'Expected to find BRAVO on page 2.')
        return 'Loaded and searched a real 3-page PDF.'
      } finally {
        await doc.destroy()
      }
    }),
    () => runTest('merge', 'Merge PDFs', async () => {
      const result = await workerManager.submitJob({
        type: 'enhanced-merge',
        files: [fixtures.mergePdfA, fixtures.mergePdfB]
      })
      const texts = await extractAllPageText(result)

      assert(texts.length === 4, 'Expected merged output to contain 4 pages.')
      assert(normalizeText(texts[0]).includes('MERGE ALPHA ONE'), 'Merged page order was incorrect.')
      assert(normalizeText(texts[3]).includes('MERGE BRAVO TWO'), 'Merged output is missing the last source page.')
      return 'Merged two real PDFs into a 4-page output.'
    }),
    () => runTest('split', 'Split PDF', async () => {
      const outputs = await workerManager.splitPDF(fixtures.basePdf, [2])
      assert(outputs.length === 2, 'Expected split output to produce 2 files.')

      const firstTexts = await extractAllPageText(outputs[0])
      const secondTexts = await extractAllPageText(outputs[1])

      assert(firstTexts.length === 2, 'First split should contain 2 pages.')
      assert(secondTexts.length === 1, 'Second split should contain 1 page.')
      assert(normalizeText(secondTexts[0]).includes('CHARLIE PAGE THREE'), 'Split output lost the final page.')
      return 'Split a 3-page PDF at page 2.'
    }),
    () => runTest('split-by-size', 'Split PDF by maximum size', async () => {
      const pageSizes = await Promise.all([0, 1, 2].map(async (pageIndex) => {
        const page = await workerManager.extractPages(fixtures.basePdf, [pageIndex])
        return page.byteLength
      }))
      const maxBytes = Math.max(...pageSizes)
      const parts = await splitPdfByMaxSize(fixtures.basePdf, 3, maxBytes)

      assert(parts.every((part) => part.data.byteLength <= maxBytes), 'A size-limited output exceeded the selected maximum.')
      assert(parts.reduce((count, part) => count + part.endPage - part.startPage + 1, 0) === 3, 'Size-limited outputs did not preserve every input page.')
      return `Produced ${parts.length} output file(s), each at or below ${maxBytes} bytes.`
    }),
    () => runTest('smart-split', 'Smart Split', async () => {
      const result = await workerManager.submitJob({
        type: 'split',
        file: fixtures.basePdf,
        options: {
          splits: [
            { start: 1, end: 2 },
            { start: 3, end: 3 }
          ]
        }
      })

      assert(Array.isArray(result.files), 'Smart split did not return a files array.')
      assert(result.files.length === 2, 'Smart split should have created 2 files.')
      return 'Split by predicted ranges through the same job path used by the UI.'
    }),
    () => runTest('reorder', 'Reorder Pages', async () => {
      const result = await workerManager.extractPages(fixtures.basePdf, [2, 0, 1])
      const texts = await extractAllPageText(result)

      assert(normalizeText(texts[0]).includes('CHARLIE PAGE THREE'), 'Reorder did not move page 3 to the front.')
      assert(normalizeText(texts[2]).includes('BRAVO PAGE TWO'), 'Reorder did not preserve the requested order.')
      return 'Reordered pages to 3-1-2.'
    }),
    () => runTest('extract', 'Extract Pages', async () => {
      const result = await workerManager.extractPages(fixtures.basePdf, [0, 2])
      const texts = await extractAllPageText(result)

      assert(texts.length === 2, 'Extract output should contain 2 pages.')
      assert(normalizeText(texts[1]).includes('CHARLIE PAGE THREE'), 'Extracted output is missing page 3.')
      return 'Extracted pages 1 and 3 into a new PDF.'
    }),
    () => runTest('advanced-extract', 'Advanced Extract', async () => {
      const result = await workerManager.extractPages(fixtures.basePdf, [1, 2])
      const texts = await extractAllPageText(result)

      assert(texts.length === 2, 'Advanced extract output should contain 2 pages.')
      assert(normalizeText(texts[0]).includes('BRAVO PAGE TWO'), 'Advanced extract did not preserve page 2.')
      return 'Extracted a non-default page range using the shared extraction path.'
    }),
    () => runTest('rotate', 'Rotate Pages', async () => {
      const result = await workerManager.rotatePages(fixtures.basePdf, [{ pageIndex: 0, degrees: 90 }])
      const pdfDoc = await PDFDocument.load(result)

      assert(pdfDoc.getPage(0).getRotation().angle === 90, 'Expected page 1 rotation to be 90 degrees.')
      const again = await workerManager.rotatePages(result, [{ pageIndex: 0, degrees: 90 }, { pageIndex: 1, degrees: -90 }])
      const rotated = await PDFDocument.load(again)
      assert(rotated.getPage(0).getRotation().angle === 180, 'A second quarter turn should build on the existing rotation.')
      assert(rotated.getPage(1).getRotation().angle === 270, 'Counterclockwise rotation should normalize to 270 degrees.')
      return 'Applied relative clockwise and counterclockwise turns to existing rotations.'
    }),
    () => runTest('crop', 'Crop Pages', async () => {
      const result = await workerManager.submitJob({
        type: 'crop',
        file: fixtures.basePdf,
        cropBoxes: [{ pageIndex: 0, x: 20, y: 20, width: 300, height: 400 }]
      })
      const pdfDoc = await PDFDocument.load(result)
      const cropBox = pdfDoc.getPage(0).getCropBox()

      assert(Math.round(cropBox.width) === 300, 'Crop width did not match the requested size.')
      assert(Math.round(cropBox.height) === 400, 'Crop height did not match the requested size.')
      return 'Set a custom crop box on page 1.'
    }),
    () => runTest('crop-rotated', 'Crop a rotated page with an existing crop box', async () => {
      const source = await PDFDocument.create()
      const page = source.addPage([400, 500])
      page.setCropBox(40, 60, 200, 300)
      page.setRotation(degrees(90))
      const data = await source.save()
      const input = await loadPDFDocument(data)
      try {
        const viewport = (await input.getPage(1)).getViewport({ scale: 1 })
        const cropBox = cropAreaToPdfBox(viewport, { x: 10, y: 25, width: 40, height: 50 })
        const output = await workerManager.submitJob({ type: 'crop', file: data, cropBoxes: [{ pageIndex: 0, ...cropBox }] })
        const result = (await PDFDocument.load(output)).getPage(0)
        const { x, y, width, height } = result.getCropBox()
        assert(x === 90 && y === 90 && width === 100 && height === 120, 'Crop did not preserve the visual selection on the rotated page.')
        assert(result.getRotation().angle === 90, 'Crop changed the page rotation.')
      } finally {
        await input.destroy()
      }
      return 'Cropped the selected visual rectangle on a rotated page with an offset crop box.'
    }),
    () => runTest('crop-presets', 'Crop paper sizes and aspect ratios', async () => {
      const source = await PDFDocument.create()
      source.addPage([1100, 800])
      source.addPage([300, 500])
      const data = await source.save()
      const input = await loadPDFDocument(data)
      try {
        const landscape = (await input.getPage(1)).getViewport({ scale: 1 })
        const portrait = (await input.getPage(2)).getViewport({ scale: 1 })
        const a4 = getPresetCropArea(landscape, 'a4')
        const square = getPresetCropArea(portrait, 'square')
        const golden = getPresetCropArea(portrait, 'golden')
        assert(a4 && square && golden, 'Expected all three presets to fit the test pages.')
        assert(getPresetCropArea(portrait, 'letter') === null, 'Letter should not fit on the smaller page.')
        const result = await workerManager.submitJob({ type: 'crop', file: data, cropBoxes: [
          { pageIndex: 0, ...cropAreaToPdfBox(landscape, a4) },
          { pageIndex: 1, ...cropAreaToPdfBox(portrait, square) }
        ] })
        const [paper, ratio] = (await PDFDocument.load(result)).getPages().map(page => page.getCropBox())
        assert(Math.abs(paper.width * 25.4 / 72 - 297) < 0.001 && Math.abs(paper.height * 25.4 / 72 - 210) < 0.001,
          'Expected a landscape A4 crop at the stated dimensions.')
        assert(Math.abs(paper.x - (1100 - paper.width) / 2) < 0.001 && Math.abs(paper.y - (800 - paper.height) / 2) < 0.001,
          'Expected the A4 crop to be centered.')
        assert(ratio.width === 300 && ratio.height === 300 && ratio.y === 100, 'Expected the largest centered square.')
        const goldenBox = cropAreaToPdfBox(portrait, golden)
        assert(Math.abs(goldenBox.height / goldenBox.width - 1.618034) < 0.00001, 'Expected the golden ratio in physical units.')
      } finally {
        await input.destroy()
      }
      return 'Exported exact landscape A4 and square crops, checked golden ratio, and rejected an oversized preset.'
    }),
    () => runTest('crop-auto-detection', 'Crop whitespace detection', async () => {
      const image = new ImageData(100, 80)
      for (let index = 0; index < image.data.length; index += 4) {
        image.data[index] = 255
        image.data[index + 1] = 255
        image.data[index + 2] = 255
        image.data[index + 3] = 255
      }
      for (let y = 10; y < 50; y += 1) {
        for (let x = 20; x < 70; x += 1) {
          const offset = (y * image.width + x) * 4
          image.data[offset] = 0
          image.data[offset + 1] = 0
          image.data[offset + 2] = 0
        }
      }

      const bounds = findContentBounds(image)
      assert(bounds.x === 20 && bounds.y === 12.5, 'Detected content origin did not match the rendered content bounds.')
      assert(bounds.width === 50 && bounds.height === 50, 'Detected crop dimensions did not match the rendered content bounds.')
      return 'Detected the visible content bounds from a rendered page image.'
    }),
    () => runTest('page-numbers', 'Page Numbers', async () => {
      const config: PageNumberConfig = {
        format: { style: 'roman-upper', pattern: 'Page {n} of {total}', startNumber: 1, prefix: 'Part ', suffix: ' end' },
        position: { location: 'header', alignment: 'left', marginX: 20, marginY: 20 },
        styling: { fontSize: 14, fontFamily: 'Times New Roman', color: '#336699', bold: true, italic: true, underline: true },
        pageRange: { type: 'range', startPage: 2, endPage: 2 },
        advanced: { duplicateHandling: 'replace', numberingStyle: 'continuous', showOnBlankPages: true }
      }
      const options = buildPageNumberWorkerOptions(config, 3)
      const result = await workerManager.addPageNumbers(fixtures.basePdf, options)
      const matches = await findMatches(result, 'Part I end')

      const customConfig: PageNumberConfig = {
        ...config,
        format: { style: 'custom', pattern: 'Sheet {n} / {total}', startNumber: 1, prefix: '', suffix: '' },
        pageRange: { type: 'range', startPage: 1, endPage: 1 }
      }
      const customResult = await workerManager.addPageNumbers(
        fixtures.basePdf,
        buildPageNumberWorkerOptions(customConfig, 3)
      )
      const customMatches = await findMatches(customResult, 'Sheet 1 / 3')

      assert(options.position === 'top-left', 'Header location or left alignment was not applied.')
      assert(options.marginX === 15 && options.marginY === 15, 'Pixel margins were not converted to PDF points.')
      assert(matches.length === 1 && matches[0] === 2, 'Roman page numbering was not restricted to selected page 2.')
      assert(customMatches.length === 1 && customMatches[0] === 1, 'Custom page-number patterns were not applied to the selected page.')
      return 'Applied Roman and custom page numbering to their selected pages with the requested position.'
    }),
    () => runTest('headers-footers', 'Headers & Footers', async () => {
      const source = await PDFDocument.load(fixtures.basePdf)
      source.setAuthor('Sample Author')
      const result = await workerManager.submitJob({
        type: 'headers-footers',
        file: await source.save(),
        options: {
          pageIndices: [1],
          header: { left: 'HEADER TEXT {author}' },
          footer: { right: 'FOOTER TEXT {pageNumber}/{totalPages}' },
          fontFamily: 'Courier', bold: true
        }
      })
      const headerMatches = await findMatches(result, 'HEADER TEXT SAMPLE AUTHOR')
      const footerMatches = await findMatches(result, 'FOOTER TEXT 2/3')

      assert(headerMatches.length === 1 && headerMatches[0] === 2, 'Expected header metadata on the selected page.')
      assert(footerMatches.length === 1 && footerMatches[0] === 2, 'Expected the current and total page numbers on the selected page.')
      return 'Stamped styled header metadata and footer numbering on page 2.'
    }),
    () => runTest('watermark', 'Watermark', async () => {
      const result = await workerManager.addWatermark(fixtures.basePdf, 'CONFIDENTIAL', {
        pageRange: 'even',
        fontSize: 24,
        opacity: 1,
        rotation: 0,
        position: { preset: 'top-right', x: 95, y: 5 }
      })
      const matches = await findMatches(result, 'CONFIDENTIAL')
      const output = await PDFDocument.load(result)

      assert(matches.length === 1 && matches[0] === 2, `Watermark page range did not select only even page 2. Found pages: ${matches.join(', ')}.`)
      assert(output.getPageCount() === 3, 'Watermarking changed the source page count.')
      return 'Applied a styled watermark to the selected even page and preserved the page count.'
    }),
    () => runTest('nup', 'N-Up Layout', async () => {
      const result = await workerManager.nUpLayout([fixtures.basePdf], {
        cols: 2,
        rows: 2,
        paperSize: 'A4',
        orientation: 'portrait',
        pageOrder: 'vertical',
        startPosition: 'top-right',
        units: 'mm',
        margin: 10,
        gutterH: 5,
        gutterV: 8
      })
      const pdfDoc = await PDFDocument.load(result)
      const sheet = pdfDoc.getPages()[0].getSize()

      assert(pdfDoc.getPageCount() === 1, 'A 2x2 N-up layout should fit the 3 input pages onto 1 sheet.')
      assert(Math.abs(sheet.width - 595.28) < 1 && Math.abs(sheet.height - 841.89) < 1, 'The requested A4 portrait paper size was not applied.')
      const doc = await loadPDFDocument(result)
      try {
        const { items } = await (await doc.getPage(1)).getTextContent()
        const positions = ['ALPHA', 'BRAVO', 'CHARLIE'].map(label => {
          const item = items.find(item => 'str' in item && normalizeText(item.str).startsWith(label))
          assert(item && 'transform' in item, `Missing ${label} on the N-Up sheet.`)
          return item.transform.slice(4)
        })
        const [[alphaX, alphaY], [bravoX, bravoY], [charlieX, charlieY]] = positions
        assert(alphaX > sheet.width / 2 && bravoX > sheet.width / 2 && charlieX < sheet.width / 2 &&
          alphaY > sheet.height / 2 && bravoY < sheet.height / 2 && charlieY > sheet.height / 2,
        'Expected pages in the top-right, bottom-right, and top-left cells.')
      } finally {
        await doc.destroy()
      }
      return 'Placed 3 pages down columns starting from the top right of one A4 sheet.'
    }),
    () => runTest('nup-fill', 'N-Up Fill Proportions and Clipping', async () => {
      const source = await PDFDocument.create()
      const page = source.addPage([100, 200])
      page.drawRectangle({ x: 0, y: 0, width: 100, height: 200, color: rgb(0, 1, 0) })
      page.drawRectangle({ x: 40, y: 90, width: 20, height: 20, color: rgb(1, 0, 0) })
      const result = await workerManager.nUpLayout([await source.save()], {
        rows: 1, cols: 1, paperSize: 'Custom', customWidth: 240 * 25.4 / 72,
        customHeight: 140 * 25.4 / 72, orientation: 'landscape', margin: 20,
        scaling: 'fill', centerPages: true
      })
      const image = await workerManager.renderPageAsImage(result, 0, { scale: 1 })
      let minX = image.width, minY = image.height, maxX = -1, maxY = -1
      for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
          const offset = (y * image.width + x) * 4
          if (image.data[offset] > 200 && image.data[offset + 1] < 50) {
            minX = Math.min(minX, x); maxX = Math.max(maxX, x)
            minY = Math.min(minY, y); maxY = Math.max(maxY, y)
          }
        }
      }
      assert(maxX - minX >= 38 && Math.abs((maxX - minX) - (maxY - minY)) <= 1, 'Fill distorted a square instead of preserving proportions.')
      const marginPixel = (5 * image.width + 120) * 4
      assert(image.data[marginPixel] > 240 && image.data[marginPixel + 1] > 240, 'Fill overflow painted outside its cell.')
      return 'Preserved square proportions and clipped overflowing content to the layout cell.'
    }),
    () => runTest('nup-booklet', 'N-Up Booklet Imposition', async () => {
      const result = await workerManager.nUpLayout([fixtures.basePdf], {
        rows: 1,
        cols: 2,
        paperSize: 'A4',
        units: 'mm',
        margin: 10,
        gutterH: 5,
        gutterV: 5,
        orientation: 'landscape',
        pageOrder: 'reverse-vertical',
        startPosition: 'bottom-right',
        fillOrder: 'column-first',
        booklet: true
      })
      const pageTexts = await extractAllPageText(result)

      assert(pageTexts.length === 2, 'A three-page booklet should pad to four pages and produce two PDF sides.')
      assert(normalizeText(pageTexts[0]).includes('ALPHA PAGE ONE'), 'The booklet cover side did not place the first page.')
      assert(normalizeText(pageTexts[1]).includes('BRAVO PAGE TWO'), 'The booklet inside side did not place the second page.')
      assert(normalizeText(pageTexts[1]).includes('CHARLIE PAGE THREE'), 'The booklet inside side did not place the third page.')
      const doc = await loadPDFDocument(result)
      try {
        const cover = await doc.getPage(1)
        const { items } = await cover.getTextContent()
        const firstPageText = items.find(item => 'str' in item && normalizeText(item.str).includes('ALPHA'))
        assert(firstPageText && 'transform' in firstPageText && firstPageText.transform[4] > cover.getViewport({ scale: 1 }).width / 2,
          'Booklet must put the front cover on the right regardless of the regular layout settings.')
      } finally {
        await doc.destroy()
      }
      return 'Imposed pages into front and inside booklet sides with blank padding.'
    }),
    () => runTest('interleave', 'Interleave', async () => {
      const result = await workerManager.interleavePages([fixtures.mergePdfA, fixtures.mergePdfB], { mode: 'zip' })
      const texts = await extractAllPageText(result)

      assert(normalizeText(texts[0]).includes('MERGE ALPHA ONE'), 'Interleave page 1 is incorrect.')
      assert(normalizeText(texts[1]).includes('MERGE BRAVO ONE'), 'Interleave page 2 is incorrect.')
      assert(normalizeText(texts[2]).includes('MERGE ALPHA TWO'), 'Interleave page 3 is incorrect.')
      const blankPdf = await PDFDocument.create()
      blankPdf.addPage([612, 792])
      const withBlankPage = await workerManager.interleavePages(
        [fixtures.basePdf, await blankPdf.save()],
        { mode: 'zip', skipBlankPages: true }
      )
      const output = await PDFDocument.load(withBlankPage)

      assert(output.getPageCount() === 3, 'Blank-page skipping did not remove the rendered blank page.')
      return 'Alternated pages and removed a visually blank page when requested.'
    }),
    () => runTest('posterize', 'Posterize', async () => {
      const result = await workerManager.posterize(fixtures.posterPdf, {
        scaleMode: 'custom',
        customScale: 2,
        tileSize: { width: 595, height: 842 },
        overlap: 20,
        margin: 20,
        addCutLines: true,
        addLabels: true
      })
      const pdfDoc = await PDFDocument.load(result)

      assert(pdfDoc.getPageCount() > 1, 'Posterize should have produced multiple output tiles.')
      return 'Split a large-format source page into poster tiles.'
    }),
    () => runTest('posterize-placement', 'Poster tiles preserve artwork and margins', async () => {
      const source = await PDFDocument.create()
      const page = source.addPage([150, 150])
      page.drawRectangle({ x: 0, y: 90, width: 60, height: 60, color: rgb(1, 0, 0) })
      page.drawRectangle({ x: 90, y: 0, width: 60, height: 60, color: rgb(0, 0, 1) })
      const output = await workerManager.posterize(await source.save(), {
        scaleMode: 'custom', customScale: 1, tileSize: { width: 100, height: 100 }, margin: 10,
        overlap: 10, addCutLines: false, addLabels: false
      })
      assert(await workerManager.getPageCount(output) === 4, 'Expected four printable tiles.')
      const first = await workerManager.renderPageAsImage(output, 0, { scale: 1 })
      const last = await workerManager.renderPageAsImage(output, 3, { scale: 1 })
      const sample = (image: ImageData, x: number, y: number) => image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 3)
      assert(sample(first, 25, 25).join(',') === '255,0,0', 'The first tile should show the top-left artwork.')
      assert(sample(last, 60, 60).join(',') === '0,0,255', 'The last tile should show the bottom-right artwork.')
      assert(sample(last, 95, 60).join(',') === '255,255,255', 'Artwork must not bleed beyond the printable area.')
      return 'Verified top-first tiling, overlap, and printable margins on rendered output.'
    }),
    () => runTest('convert-to-pdf', 'Convert to PDF', async () => {
      const result = await buildPdfFromInputs(convertInputs, convertOptions)
      const pdfDoc = await PDFDocument.load(result)

      assert(pdfDoc.getPageCount() === 2, 'Convert to PDF should have created one page per input file.')
      assert(pdfDoc.getTitle() === 'Harness Output', 'Converted PDF metadata title was not applied.')
      return 'Built a PDF from a text file and a PNG image.'
    }),
    () => runTest('convert-from-pdf', 'Convert from PDF', async () => {
      const result = await workerManager.convertPDFPageToImage(fixtures.basePdf, 0, 'jpeg', { dpi: 72, quality: 40 })
      const image = await getImageDimensions(result)

      assert(image.width === 612 && image.height === 792, 'The selected 72 DPI output resolution was not applied.')
      assert(result[0] === 0xff && result[1] === 0xd8, 'The selected JPEG format was not applied.')
      return `Rendered page 1 to JPEG at 72 DPI (${image.width}x${image.height}).`
    }),
    () => runTest('grayscale', 'Grayscale', async () => {
      const result = await workerManager.submitJob({
        type: 'grayscale',
        file: fixtures.colorPdf
      })
      const imageData = await workerManager.renderPageAsImage(result, 0, { scale: 1 })
      const sampleOffset = ((100 * imageData.width) + 100) * 4
      const r = imageData.data[sampleOffset]
      const g = imageData.data[sampleOffset + 1]
      const b = imageData.data[sampleOffset + 2]

      assert(r === g && g === b, 'Expected the sampled output pixel to be grayscale.')
      return 'Converted a color PDF page into grayscale image content.'
    }),
    () => runTest('fill-forms', 'Fill Forms', async () => {
      const fields = await workerManager.detectFormFields(fixtures.formPdf)
      assert(fields.some(field => field.name === 'FullName' && field.type === 'text' && field.value === 'Original Name'),
        'Text field type or existing value was not detected.')
      assert(fields.some(field => field.name === 'AgreeTerms' && field.type === 'checkbox' && field.value === 'false'),
        'Checkbox type or existing value was not detected.')
      assert(fields.some(field => field.name === 'PreferredColor' && field.type === 'select' && field.value === 'Red' && field.options.includes('Blue')),
        'Dropdown type, options, or existing value was not detected.')
      assert(fields.some(field => field.name === 'Delivery' && field.type === 'radio' && field.options.includes('Mail')),
        'Radio group type or options were not detected.')

      const result = await workerManager.fillForms(fixtures.formPdf, {
        FullName: '',
        AgreeTerms: true,
        PreferredColor: 'Blue',
        Delivery: 'Mail'
      })
      const pdfDoc = await PDFDocument.load(result)
      const form = pdfDoc.getForm()

      assert(!form.getTextField('FullName').getText(), 'Text field was not cleared.')
      assert(form.getCheckBox('AgreeTerms').isChecked(), 'Checkbox value was not saved.')
      assert(form.getDropdown('PreferredColor').getSelected()[0] === 'Blue', 'Dropdown value was not saved.')
      assert(form.getRadioGroup('Delivery').getSelected() === 'Mail', 'Radio selection was not saved.')

      let rejected = false
      try {
        await workerManager.fillForms(fixtures.formPdf, { PreferredColor: 'Invalid option' })
      } catch {
        rejected = true
      }
      assert(rejected, 'An invalid dropdown value returned a successful PDF.')
      return 'Detected stable field types and options, saved changes, and rejected an invalid selection.'
    }),
    () => runTest('metadata', 'Metadata', async () => {
      const original = await PDFDocument.load(fixtures.basePdf, { updateMetadata: false })
      const creation = new Date('2018-04-05T06:07:08Z')
      const modification = new Date('2020-01-02T03:04:05Z')
      original.setCreationDate(creation)
      original.setModificationDate(modification)
      original.setAuthor('Old Author')
      original.setKeywords(['Old keywords'])
      const result = await workerManager.submitJob({
        type: 'metadata',
        file: await original.save(),
        options: {
          metadata: {
            title: 'Updated Metadata Title',
            author: '',
            keywords: [],
            language: 'fr-FR'
          }
        }
      })
      const pdfDoc = await PDFDocument.load(result, { updateMetadata: false })
      const inspected = await loadPDFDocument(result)
      try {
        const { info } = await inspected.getMetadata()
        assert((info as { Language?: string }).Language === 'fr-FR', 'Document language did not persist.')
      } finally {
        await inspected.destroy()
      }

      assert(pdfDoc.getTitle() === 'Updated Metadata Title', 'Metadata title update did not persist.')
      assert(!pdfDoc.getAuthor() && !pdfDoc.getKeywords(), 'Blank edits did not clear the original metadata.')
      assert(pdfDoc.getCreationDate()?.getTime() === creation.getTime(), 'Metadata export changed the creation date.')
      assert(pdfDoc.getModificationDate()?.getTime() === modification.getTime(), 'Metadata export changed the modification date.')
      return 'Updated title and language, cleared values, and preserved original dates.'
    }),
    () => runTest('compress', 'Compress PDF', async () => {
      const result = await workerManager.submitJob({
        type: 'compress',
        files: [fixtures.basePdf],
        options: {
          config: {
            quality: { overall: 0.8 },
            imageProcessing: { downsampleImages: false }
          }
        }
      })

      assert(Array.isArray(result), 'Compression job should return an array for multi-file input.')
      assert(result.length === 1, 'Compression job should have returned one output file.')
      const pdfDoc = await PDFDocument.load(result[0])
      assert(pdfDoc.getPageCount() === 3, 'Compressed PDF lost pages.')
      return 'Compressed a PDF through the batch-oriented component job path.'
    }),
    () => runTest('ocr', 'OCR Text Recognition', async () => {
      const imageData = await workerManager.renderPageAsImage(fixtures.scannedPdf, 0, { scale: 2 })
      const ocrResult = await workerManager.performOCR(imageData, { language: 'eng', pageSegMode: '6' as any })
      const text = normalizeText(ocrResult.text)

      assert(text.includes('OCR') || text.includes('SAMPLE'), 'OCR output did not contain the expected words.')
      assert(ocrResult.words.some(word => word.bbox && word.bbox.x1 > word.bbox.x0), 'OCR should return located words.')
      return `OCR extracted "${ocrResult.text.trim()}".`
    }),
    () => runTest('searchable-pdf', 'Searchable PDF', async () => {
      const imageData = await workerManager.renderPageAsImage(fixtures.scannedPdf, 0, { scale: 2 })
      const ocrResult = await workerManager.performOCR(imageData, { language: 'eng' })
      const result = await workerManager.addInvisibleText(fixtures.scannedPdf, [ocrResult], 2)
      const matches = await findMatches(result, 'OCR')

      assert(matches.length > 0, 'Searchable PDF output did not expose OCR text to search.')
      return 'Added an invisible searchable text layer to a scanned PDF.'
    }),
    () => runTest('searchable-rotated', 'Searchable PDF position on a rotated page', async () => {
      const source = await PDFDocument.create()
      const page = source.addPage([400, 500])
      page.setCropBox(40, 60, 200, 300)
      page.setRotation(degrees(90))
      const output = await workerManager.addInvisibleText(await source.save(), [{ words: [
        { text: 'ROTATED OCR', bbox: { x0: 40, y0: 80, x1: 160, y1: 100 } }
      ] }], 2)
      const pdf = await loadPDFDocument(output)
      try {
        const { items } = await (await pdf.getPage(1)).getTextContent()
        const word = items.find(item => 'str' in item && item.str === 'ROTATED OCR')
        assert(word && 'transform' in word && word.transform[4] === 90 && word.transform[5] === 80,
          'Expected the invisible text baseline to honor the crop offset and page rotation.')
      } finally {
        await pdf.destroy()
      }
      return 'Positioned invisible text in the OCR rectangle on a rotated, cropped page.'
    }),
    () => runTest('text-extraction', 'Text Extraction', async () => {
      const imageData = await workerManager.renderPageAsImage(fixtures.scannedPdf, 0, { scale: 2 })
      const ocrResult = await workerManager.performOCR(imageData, { language: 'eng' })
      const cleaned = ocrResult.text.trim().replace(/\s+/g, ' ')
      const wordCount = cleaned.length > 0 ? cleaned.split(' ').length : 0

      assert(wordCount > 0, 'Text extraction did not return any words.')
      assert(normalizeText(cleaned).includes('OCR') || normalizeText(cleaned).includes('SAMPLE'), 'Extracted text did not contain the expected content.')
      return `Extracted ${wordCount} words from a scanned PDF page.`
    }),
    () => runTest('blank-cleanup', 'Review and remove blank pages', async () => {
      const source = await PDFDocument.create()
      source.addPage([120, 140]).drawText('Keep this page', { x: 8, y: 45 })
      source.addPage([140, 140])
      const formPage = source.addPage([160, 140])
      source.getForm().createTextField('answer').addToPage(formPage, { x: 10, y: 12, width: 100, height: 18 })
      source.addPage([180, 140]).drawRectangle({ x: 1, y: 1, width: 8, height: 8, color: rgb(0, 0, 0) })
      const bytes = await source.save()
      const worker = await workerManager.getPDFWorker()
      const blank = await worker.findBlankPages(bytes)
      assert(blank.join(',') === '1', 'Expected only the genuinely blank page to be removable.')
      const output = await PDFDocument.load(await worker.removePages(bytes, blank))
      assert(output.getPages().map(page => page.getWidth()).join(',') === '120,160,180', 'Expected the other pages to stay in order.')
      assert(output.getForm().getTextField('answer'), 'Expected form fields to survive page removal.')
      return 'Detected one blank page and preserved the text, drawing, and form pages.'
    }),
    () => runTest('annotation-cleanup', 'Remove page comments and preserve form widgets', async () => {
      const source = await PDFDocument.create()
      const page = source.addPage([200, 200])
      const field = source.getForm().createTextField('answer')
      field.addToPage(page, { x: 10, y: 12, width: 100, height: 18 })
      field.setText('Keep this value')
      page.node.addAnnot(source.context.register(source.context.obj({
        Type: 'Annot', Subtype: 'Text', Rect: [20, 70, 40, 90], Contents: PDFString.of('Remove this comment')
      })))
      const worker = await workerManager.getPDFWorker()
      const output = await PDFDocument.load(await worker.removeAnnotations(await source.save()))
      const annotations = output.getPage(0).node.Annots()
      assert(annotations?.size() === 1, 'Expected only the form widget to remain on the page.')
      assert(output.getForm().getTextField('answer').getText() === 'Keep this value', 'Expected the form value to survive annotation cleanup.')
      return 'Removed a page comment and retained the interactive form field and its value.'
    }),
    () => runTest('pdf-security-roundtrip', 'Encrypt, decrypt, and change PDF permissions', async () => {
      const userPassword = 'fixture-open-password'
      const ownerPassword = 'fixture-owner-password'
      const encrypted = await processPdfSecurity(fixtures.formPdf, {
        mode: 'encrypt', userPassword, ownerPassword,
        permissions: { printing: 'none', modify: 'none', extract: false }
      })
      const structure = await PDFDocument.load(encrypted, { ignoreEncryption: true, updateMetadata: false })
      const encryptDict = structure.context.lookup(structure.context.trailerInfo.Encrypt, PDFDict)
      const cryptFilter = encryptDict.lookup(PDFName.of('CF'), PDFDict).lookup(PDFName.of('StdCF'), PDFDict)
      assert(encryptDict.lookup(PDFName.of('Length'), PDFNumber).asNumber() === 256 &&
        cryptFilter.lookup(PDFName.of('CFM'), PDFName).asString() === '/AESV3', 'Expected actual AES-256 encryption.')

      const locked = getDocument({ data: encrypted.slice() })
      try {
        const requiresPassword = await locked.promise.then(() => false, (error: unknown) =>
          (error as { code?: number }).code === PasswordResponses.NEED_PASSWORD)
        assert(requiresPassword, 'Opening the encrypted PDF must require a password.')
      } finally {
        await locked.destroy()
      }
      await assertRejects(processPdfSecurity(encrypted, { mode: 'decrypt', password: 'fixture-wrong-password' }),
        'A wrong password must not produce a decrypted PDF.')

      const cleared = await processPdfSecurity(encrypted, { mode: 'decrypt', password: userPassword })
      const decrypted = await PDFDocument.load(cleared, { updateMetadata: false })
      assert(!decrypted.isEncrypted && decrypted.getPageCount() === 1, 'Decryption must remove protection and keep the page.')
      assert(decrypted.getForm().getTextField('FullName').getText() === 'Original Name', 'Decryption lost the form field value.')
      const verified = await loadPDFDocument(cleared)
      try {
        assert((await extractPageText(await verified.getPage(1))).includes('Form Fixture'), 'Decryption lost page text.')
      } finally {
        await verified.destroy()
      }

      const changes = {
        mode: 'permissions' as const, userPassword: 'fixture-next-open', ownerPassword: 'fixture-next-owner',
        permissions: { printing: 'low' as const, modify: 'form' as const, extract: true }
      }
      await assertRejects(processPdfSecurity(encrypted, { ...changes, password: userPassword }),
        'The open password must not authorize permission changes.')
      const updated = await processPdfSecurity(encrypted, { ...changes, password: ownerPassword })
      await assertRejects(processPdfSecurity(updated, { mode: 'decrypt', password: userPassword }),
        'The original open password must stop working after the permission update.')
      const inspection = getDocument({ data: updated.slice(), password: changes.userPassword })
      try {
        const doc = await inspection.promise
        const permissions = await doc.getPermissions()
        assert(permissions && permissions.includes(PermissionFlag.PRINT) && !permissions.includes(PermissionFlag.PRINT_HIGH_QUALITY),
          'Expected low-resolution printing only.')
        assert(permissions.includes(PermissionFlag.FILL_INTERACTIVE_FORMS) && !permissions.includes(PermissionFlag.MODIFY_CONTENTS) &&
          permissions.includes(PermissionFlag.COPY), 'Expected the requested form and copying permissions.')
      } finally {
        await inspection.destroy()
      }
      return 'Verified AES-256, password rejection, content and form preservation, and owner-authorized permission changes.'
    }),
    () => runTest('render-failure', 'Render failure propagation', async () => {
      let rejected = false

      try {
        await workerManager.renderPageAsImage(new Uint8Array([1, 2, 3]), 0, { scale: 1 })
      } catch {
        rejected = true
      }

      assert(rejected, 'Invalid PDF data returned a rendered image instead of failing.')
      return 'Rejected invalid PDF data instead of returning a placeholder image.'
    }),
    () => runTest('ocr-failure', 'OCR failure propagation', async () => {
      let rejected = false

      try {
        await workerManager.performOCR(null as unknown as ImageData, { language: 'eng' })
      } catch {
        rejected = true
      }

      assert(rejected, 'Invalid image data returned an OCR result instead of failing.')
      return 'Rejected invalid image data instead of returning error text as OCR output.'
    }),
    () => runTest('encryption-analysis-failure', 'Encryption analysis failure propagation', async () => {
      let rejected = false

      try {
        await workerManager.analyzeEncryption(new Uint8Array([1, 2, 3]))
      } catch {
        rejected = true
      }

      assert(rejected, 'Invalid PDF data was reported as unencrypted.')
      return 'Rejected invalid PDF data instead of reporting an unencrypted document.'
    })
  ]

  const results: ToolTestResult[] = []

  for (const test of tests) {
    results.push(await test())
  }
  await workerManager.terminateAll()

  return {
    total: results.length,
    passed: results.filter((result) => result.status === 'passed').length,
    failed: results.filter((result) => result.status === 'failed').length,
    results
  }
}

export function attachToolTestHarness() {
  window.runToolTests = runAllToolTests

  if (!window.__toolTestStatus || window.__toolTestStatus.state === 'idle') {
    window.__toolTestStatus = { state: 'running' }

    void runAllToolTests()
      .then((summary) => {
        window.__toolTestStatus = {
          state: 'done',
          summary
        }
      })
      .catch((error) => {
        window.__toolTestStatus = {
          state: 'failed',
          error: error instanceof Error ? error.message : 'Unknown tool harness error'
        }
      })
  }
}

if (typeof window !== 'undefined') {
  attachToolTestHarness()
}
