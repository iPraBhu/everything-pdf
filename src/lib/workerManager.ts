import { wrap, Remote } from 'comlink'
import type { PDFWorkerAPI } from '../workers/pdfWorker'
import type { OCRWorkerAPI, OCROptions } from '../workers/ocrWorker'
import type { ImageWorkerAPI } from '../workers/imageWorker'
import { processPdfSecurity, type PdfPermissions } from './pdfSecurity'

class WorkerManager {
  private pdfWorker: Remote<PDFWorkerAPI> | null = null
  private ocrWorker: Remote<OCRWorkerAPI> | null = null
  private imageWorker: Remote<ImageWorkerAPI> | null = null

  private pdfWorkerInstance: Worker | null = null
  private ocrWorkerInstance: Worker | null = null
  private imageWorkerInstance: Worker | null = null

  async getPDFWorker(): Promise<Remote<PDFWorkerAPI>> {
    if (!this.pdfWorker) {
      this.pdfWorkerInstance = new Worker(
        new URL('../workers/pdfWorker.ts', import.meta.url),
        { type: 'module' }
      )
      this.pdfWorker = wrap<PDFWorkerAPI>(this.pdfWorkerInstance)
    }
    return this.pdfWorker
  }

  async getOCRWorker(): Promise<Remote<OCRWorkerAPI>> {
    if (!this.ocrWorker) {
      this.ocrWorkerInstance = new Worker(
        new URL('../workers/ocrWorker.ts', import.meta.url),
        { type: 'module' }
      )
      this.ocrWorker = wrap<OCRWorkerAPI>(this.ocrWorkerInstance)
    }
    return this.ocrWorker
  }

  async getImageWorker(): Promise<Remote<ImageWorkerAPI>> {
    if (!this.imageWorker) {
      this.imageWorkerInstance = new Worker(
        new URL('../workers/imageWorker.ts', import.meta.url),
        { type: 'module' }
      )
      this.imageWorker = wrap<ImageWorkerAPI>(this.imageWorkerInstance)
    }
    return this.imageWorker
  }

  async submitJob(jobConfig: any): Promise<any> {
    const { type } = jobConfig
    const pdfWorker = await this.getPDFWorker()

    switch (type) {
      case 'merge':
      case 'enhanced-merge':
        return await pdfWorker.mergePDFs(jobConfig.files)

      case 'split':
      case 'smart-split': {
        if (Array.isArray(jobConfig.options)) {
          return await pdfWorker.splitPDF(jobConfig.file, jobConfig.options)
        }

        if (Array.isArray(jobConfig.splitPoints)) {
          return await pdfWorker.splitPDF(jobConfig.file, jobConfig.splitPoints)
        }

        const splits = jobConfig.options?.splits
        if (Array.isArray(splits) && splits.length > 0) {
          const files = await Promise.all(splits.map(async (split: { start: number; end: number }) => {
            const start = Math.max(1, split.start || 1)
            const end = Math.max(start, split.end || start)
            const pageIndices = Array.from({ length: end - start + 1 }, (_, index) => start - 1 + index)
            return pdfWorker.extractPages(jobConfig.file, pageIndices)
          }))

          return { files }
        }

        return await pdfWorker.splitPDF(jobConfig.file, jobConfig.options?.splitPoints || [])
      }

      case 'compress':
        if (Array.isArray(jobConfig.files)) {
          return await Promise.all(
            jobConfig.files.map((file: Uint8Array) => pdfWorker.compressPDF(file, jobConfig.options?.config || jobConfig.options))
          )
        }
        return await pdfWorker.compressPDF(jobConfig.file, jobConfig.options?.config || jobConfig.options)

      case 'encrypt':
        return await this.encryptPDF(
          jobConfig.file,
          jobConfig.userPassword,
          jobConfig.ownerPassword,
          jobConfig.permissions
        )

      case 'decrypt':
        return await this.decryptPDF(jobConfig.file, jobConfig.password)

      case 'rotate':
        return await pdfWorker.rotatePages(jobConfig.file, jobConfig.rotations)

      case 'watermark':
        return await pdfWorker.addWatermark(jobConfig.file, jobConfig.text, jobConfig.options)

      case 'page-numbers':
        return await pdfWorker.addPageNumbers(jobConfig.file, jobConfig.options)

      case 'headers-footers':
        return await pdfWorker.addHeadersFooters(jobConfig.file, jobConfig.options)

      case 'crop':
        return await pdfWorker.cropPages(jobConfig.file, jobConfig.cropBoxes)

      case 'n-up':
        return await pdfWorker.nUpLayout(jobConfig.files, jobConfig.options)

      case 'posterize':
        return await pdfWorker.posterize(jobConfig.file, jobConfig.options)

      case 'interleave':
        return await pdfWorker.interleavePages(jobConfig.files, jobConfig.options)

      case 'grayscale':
        return await pdfWorker.convertToGrayscale(jobConfig.file)

      case 'extract-pages':
        return await pdfWorker.extractPages(jobConfig.file, jobConfig.pageIndices)

      case 'reorder-pages':
        return await pdfWorker.extractPages(jobConfig.file, jobConfig.pageIndices)

      case 'fill-forms':
        return await pdfWorker.fillForms(jobConfig.file, jobConfig.formData)

      case 'metadata':
        return await pdfWorker.setMetadata(
          jobConfig.file,
          jobConfig.options?.metadata || jobConfig.metadata || jobConfig.options || {}
        )

      case 'searchable-pdf':
        return await this.createSearchablePDF(jobConfig.file, jobConfig.options)

      default:
        throw new Error(`Unsupported job type: ${type}`)
    }
  }

  async terminateAll(): Promise<void> {
    const ocrWorker = this.ocrWorker
    const ocrWorkerInstance = this.ocrWorkerInstance
    const pdfWorkerInstance = this.pdfWorkerInstance
    const imageWorkerInstance = this.imageWorkerInstance

    this.ocrWorker = null
    this.ocrWorkerInstance = null
    this.pdfWorker = null
    this.pdfWorkerInstance = null
    this.imageWorker = null
    this.imageWorkerInstance = null

    if (ocrWorker) {
      try {
        await ocrWorker.terminate()
      } catch {
        // The dedicated worker may already be closing; fall back to force-termination below.
      }
    }

    if (pdfWorkerInstance) {
      pdfWorkerInstance.terminate()
    }

    if (ocrWorkerInstance) {
      ocrWorkerInstance.terminate()
    }

    if (imageWorkerInstance) {
      imageWorkerInstance.terminate()
    }
  }

  async terminatePDFWorker(): Promise<void> {
    if (this.pdfWorkerInstance) {
      this.pdfWorkerInstance.terminate()
      this.pdfWorkerInstance = null
      this.pdfWorker = null
    }
  }

  async terminateOCRWorker(): Promise<void> {
    const ocrWorker = this.ocrWorker
    const ocrWorkerInstance = this.ocrWorkerInstance

    this.ocrWorker = null
    this.ocrWorkerInstance = null

    if (ocrWorker) {
      try {
        await ocrWorker.terminate()
      } catch {
        // Fall through and force-terminate the dedicated worker instance.
      }
    }

    if (ocrWorkerInstance) {
      ocrWorkerInstance.terminate()
    }
  }

  async terminateImageWorker(): Promise<void> {
    if (this.imageWorkerInstance) {
      this.imageWorkerInstance.terminate()
      this.imageWorkerInstance = null
      this.imageWorker = null
    }
  }

  // Convenience methods for common operations
  async getPageCount(pdfData: Uint8Array): Promise<number> {
    const worker = await this.getPDFWorker()
    return worker.getPageCount(pdfData)
  }

  async renderPageAsImage(pdfData: Uint8Array, pageIndex: number, options?: { scale?: number; format?: 'png' | 'jpeg' }): Promise<ImageData> {
    const worker = await this.getPDFWorker()
    return worker.renderPageAsImage(pdfData, pageIndex, options)
  }

  async generateThumbnails(
    pdfData: Uint8Array,
    pageIndices: number[],
    options?: { scale?: number; format?: 'png' | 'jpeg' }
  ): Promise<ImageData[]> {
    const thumbnails: ImageData[] = []

    for (const pageIndex of pageIndices) {
      thumbnails.push(await this.renderPageAsImage(pdfData, pageIndex, options))
    }

    return thumbnails
  }

  async mergePDFs(pdfDatas: Uint8Array[]): Promise<Uint8Array> {
    const worker = await this.getPDFWorker()
    return worker.mergePDFs(pdfDatas)
  }

  async splitPDF(pdfData: Uint8Array, splitPoints: number[]): Promise<Uint8Array[]> {
    const worker = await this.getPDFWorker()
    return worker.splitPDF(pdfData, splitPoints)
  }

  async extractPages(pdfData: Uint8Array, pageIndices: number[]): Promise<Uint8Array> {
    const worker = await this.getPDFWorker()
    return worker.extractPages(pdfData, pageIndices)
  }

  async rotatePages(
    pdfData: Uint8Array,
    rotations: Array<{ pageIndex: number; degrees: number }>
  ): Promise<Uint8Array> {
    const worker = await this.getPDFWorker()
    return worker.rotatePages(pdfData, rotations)
  }

  async addWatermark(pdfData: Uint8Array, text: string, options: any = {}): Promise<Uint8Array> {
    const worker = await this.getPDFWorker()
    return worker.addWatermark(pdfData, text, options)
  }

  async addPageNumbers(pdfData: Uint8Array, options: any = {}): Promise<Uint8Array> {
    const worker = await this.getPDFWorker()
    return worker.addPageNumbers(pdfData, options)
  }

  async nUpLayout(pdfDatas: Uint8Array[], options: any = {}): Promise<Uint8Array> {
    const worker = await this.getPDFWorker()
    return worker.nUpLayout(pdfDatas, options)
  }

  async posterize(pdfData: Uint8Array, options: any = {}): Promise<Uint8Array> {
    const worker = await this.getPDFWorker()
    return worker.posterize(pdfData, options)
  }

  async interleavePages(pdfDatas: Uint8Array[], options: any = {}): Promise<Uint8Array> {
    const worker = await this.getPDFWorker()
    return worker.interleavePages(pdfDatas, options)
  }

  async performOCR(
    imageData: ImageData,
    options: OCROptions = {}
  ): Promise<any> {
    const worker = await this.getOCRWorker()
    return worker.performOCR(imageData, options)
  }

  async resizeImage(imageData: ImageData, width: number, height: number): Promise<ImageData> {
    const worker = await this.getImageWorker()
    return worker.resizeImage(imageData, width, height)
  }

  async convertToGrayscale(imageData: ImageData): Promise<ImageData> {
    const worker = await this.getImageWorker()
    return worker.convertToGrayscale(imageData)
  }

  async compressImage(
    imageData: ImageData,
    quality: number,
    format: 'jpeg' | 'png' | 'webp'
  ): Promise<Uint8Array> {
    const worker = await this.getImageWorker()
    return worker.compressImage(imageData, quality, format)
  }

  // PDF Worker Methods - Encryption & Forms
  async analyzeEncryption(pdfData: Uint8Array): Promise<any> {
    const worker = await this.getPDFWorker()
    return worker.analyzeEncryption(pdfData)
  }

  async testPassword(pdfData: Uint8Array, password: string): Promise<boolean> {
    const worker = await this.getPDFWorker()
    return worker.testPassword(pdfData, password)
  }

  async detectFormFields(pdfData: Uint8Array): Promise<any[]> {
    const worker = await this.getPDFWorker()
    return worker.detectFormFields(pdfData)
  }

  async fillForms(pdfData: Uint8Array, formData: Record<string, any>): Promise<Uint8Array> {
    const worker = await this.getPDFWorker()
    return worker.fillForms(pdfData, formData)
  }

  async convertToGrayscalePDF(pdfData: Uint8Array): Promise<Uint8Array> {
    const worker = await this.getPDFWorker()
    return worker.convertToGrayscale(pdfData)
  }

  async convertImageToPDF(imageData: Uint8Array, options: any = {}): Promise<Uint8Array> {
    const worker = await this.getPDFWorker()
    return worker.convertImageToPDF(imageData, options)
  }

  async convertPDFPageToImage(
    pdfData: Uint8Array,
    pageIndex: number,
    format: 'png' | 'jpeg' | 'webp' = 'png',
    options: { dpi?: number; quality?: number } = {}
  ): Promise<Uint8Array> {
    const worker = await this.getPDFWorker()
    return worker.convertPDFPageToImage(pdfData, pageIndex, format, options)
  }

  async createSearchablePDF(pdfData: Uint8Array, options: any = {}): Promise<Uint8Array> {
    const pdfWorker = await this.getPDFWorker()
    const ocrWorker = await this.getOCRWorker()

    const pageCount = await pdfWorker.getPageCount(pdfData)
    const pagesOcrData = []
    const scale = 2.0 // Use high quality for OCR
    const language = options.language
      || options.ocrLanguage?.join?.('+')
      || 'eng'

    for (let i = 0; i < pageCount; i++) {
      const imageData = await pdfWorker.renderPageAsImage(pdfData, i, { scale })

      const ocrResult = await ocrWorker.performOCR(imageData, {
        language
      })

      pagesOcrData.push(ocrResult)
    }

    return await pdfWorker.addInvisibleText(pdfData, pagesOcrData, scale)
  }

  async addInvisibleText(pdfData: Uint8Array, pagesOcrData: any[], scale: number): Promise<Uint8Array> {
    const worker = await this.getPDFWorker()
    return worker.addInvisibleText(pdfData, pagesOcrData, scale)
  }

  async compressPDF(pdfData: Uint8Array, options: any = {}): Promise<Uint8Array> {
    const worker = await this.getPDFWorker()
    return worker.compressPDF(pdfData, options)
  }

  async encryptPDF(
    pdfData: Uint8Array,
    userPassword: string,
    ownerPassword = '',
    permissions: PdfPermissions = { printing: 'full', modify: 'all', extract: true }
  ): Promise<Uint8Array> {
    return processPdfSecurity(pdfData, { mode: 'encrypt', userPassword, ownerPassword, permissions })
  }

  async decryptPDF(pdfData: Uint8Array, password: string): Promise<Uint8Array> {
    return processPdfSecurity(pdfData, { mode: 'decrypt', password })
  }
}

// Export singleton instance
export const workerManager = new WorkerManager()

// Cleanup workers on page unload
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    workerManager.terminateAll()
  })
}
