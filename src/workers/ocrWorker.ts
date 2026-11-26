import { expose } from 'comlink'
import { createWorker, PSM, OEM } from 'tesseract.js'
import workerUrl from 'tesseract.js/dist/worker.min.js?url'
import coreUrl from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url'

export interface OCRWorkerAPI {
  performOCR: (imageData: ImageData, options: OCROptions) => Promise<OCRResult>
  setLanguage: (language: string) => Promise<void>
  terminate: () => Promise<void>
}

export interface OCROptions {
  language?: string
  pageSegMode?: PSM
}

export interface OCRResult {
  text: string
  confidence: number
  words: Array<{
    text: string
    confidence: number
    bbox: { x0: number; y0: number; x1: number; y1: number }
  }>
  lines: Array<{
    text: string
    confidence: number
    bbox: { x0: number; y0: number; x1: number; y1: number }
    words: Array<{
      text: string
      confidence: number
      bbox: { x0: number; y0: number; x1: number; y1: number }
    }>
  }>
  paragraphs: Array<{
    text: string
    confidence: number
    bbox: { x0: number; y0: number; x1: number; y1: number }
  }>
}

class OCRWorker implements OCRWorkerAPI {
  private worker: any = null
  private currentLanguage = 'eng'

  async initializeWorker(): Promise<void> {
    if (this.worker) return

    try {
      console.log('Initializing Tesseract.js worker...')
      
      this.worker = await createWorker(this.currentLanguage, OEM.LSTM_ONLY, {
        workerPath: new URL(workerUrl, self.location.origin).href,
        corePath: new URL(coreUrl, self.location.origin).href,
        logger: (m: any) => {
          console.log('Tesseract worker:', m.status, m.progress ? `${Math.round(m.progress * 100)}%` : '')
        }
      })
      
      console.log('Tesseract.js worker initialized successfully')
    } catch (error) {
      console.error('Failed to initialize Tesseract.js worker:', error)
      throw new Error(`OCR worker initialization failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }

  async performOCR(imageData: ImageData, options: OCROptions = {}): Promise<OCRResult> {
    try {
      await this.initializeWorker()

      const {
        language = 'eng',
        pageSegMode = PSM.SINGLE_BLOCK
      } = options

      console.log(`Performing OCR with language: ${language}, PSM: ${pageSegMode}`)

      // Set language if different
      if (language !== this.currentLanguage) {
        await this.setLanguage(language)
      }

      // Set page segmentation mode
      await this.worker.setParameters({
        tessedit_pageseg_mode: pageSegMode
      })

      // Convert ImageData to Canvas for Tesseract
      const canvas = new OffscreenCanvas(imageData.width, imageData.height)
      const ctx = canvas.getContext('2d')!
      ctx.putImageData(imageData, 0, 0)

      // Perform OCR with simplified logger
      const { data } = await this.worker.recognize(canvas, {}, { blocks: true })
      const paragraphs = Array.isArray(data.blocks)
        ? data.blocks.flatMap((block: any) => block.paragraphs || [])
        : Array.isArray(data.paragraphs) ? data.paragraphs : []
      const lines = paragraphs.length ? paragraphs.flatMap((paragraph: any) => paragraph.lines || [])
        : Array.isArray(data.lines) ? data.lines : []
      const words = lines.length ? lines.flatMap((line: any) => line.words || [])
        : Array.isArray(data.words) ? data.words : []

      console.log('OCR completed successfully, text length:', data.text.length)

      return {
        text: data.text,
        confidence: data.confidence,
        words: words.map((word: any) => ({
          text: word.text,
          confidence: word.confidence,
          bbox: word.bbox
        })),
        lines: lines.map((line: any) => ({
          text: line.text,
          confidence: line.confidence,
          bbox: line.bbox,
          words: (Array.isArray(line.words) ? line.words : []).map((word: any) => ({
            text: word.text,
            confidence: word.confidence,
            bbox: word.bbox
          }))
        })),
        paragraphs: paragraphs.map((paragraph: any) => ({
          text: paragraph.text,
          confidence: paragraph.confidence,
          bbox: paragraph.bbox
        }))
      }
    } catch (error) {
      console.error('OCR processing failed:', error)
      throw new Error(`OCR processing failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  async setLanguage(language: string): Promise<void> {
    if (this.currentLanguage === language) return

    if (this.worker) {
      await this.worker.terminate()
      this.worker = null
    }

    this.currentLanguage = language
    await this.initializeWorker()
  }

  async terminate(): Promise<void> {
    if (this.worker) {
      await this.worker.terminate()
      this.worker = null
    }
  }
}

expose(new OCRWorker())
