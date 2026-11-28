import { TextLayer, type PDFPageProxy, type PageViewport } from 'pdfjs-dist'
import '../styles/pdf-preview.css'

export function renderPdfPreview(page: PDFPageProxy, viewport: PageViewport, label: string) {
  const preview = document.createElement('div')
  preview.className = 'pdf-page-preview'
  preview.style.setProperty('--total-scale-factor', String(viewport.scale * viewport.userUnit))

  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas rendering is unavailable.')
  canvas.width = viewport.width
  canvas.height = viewport.height
  canvas.className = 'block max-w-none bg-white shadow-md ring-1 ring-black/10'
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', label)

  const text = document.createElement('div')
  text.className = 'pdf-page-text'
  preview.append(canvas, text)

  const rendering = page.render({ canvasContext: context, viewport, canvas })
  let textLayer: TextLayer | undefined
  let cancelled = false
  const ready = rendering.promise.then(() => {
    if (cancelled) return
    try {
      textLayer = new TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport })
      void textLayer.render().catch(error => {
        if (cancelled) return
        text.remove()
        console.warn('Could not render selectable PDF text:', error)
      })
    } catch (error) {
      text.remove()
      console.warn('Could not start the PDF text layer:', error)
    }
  })

  return {
    preview,
    ready,
    cancel() {
      cancelled = true
      rendering.cancel()
      textLayer?.cancel()
    }
  }
}
