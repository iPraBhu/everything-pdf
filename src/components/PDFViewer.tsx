import React, { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { ZoomIn, ZoomOut, RotateCw, ChevronLeft, ChevronRight, Download, Maximize2, FileText } from 'lucide-react'
import { useAppStore } from '../state/store'

import { loadPDFDocument } from '../lib/pdf'

interface PDFViewerProps {
  file?: File
  className?: string
  showControls?: boolean
  onPageChange?: (page: number) => void
  onZoomChange?: (zoom: number) => void
}

export const PDFViewer: React.FC<PDFViewerProps> = ({
  file,
  className = '',
  showControls = true,
  onPageChange,
  onZoomChange
}) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const canvasContainerRef = useRef<HTMLDivElement>(null)
  const [viewportWidth, setViewportWidth] = useState(0)
  const [loaded, setLoaded] = useState<{ file: File; document: PDFDocumentProxy } | null>(null)
  const [rotation, setRotation] = useState(0)
  const [failedFile, setFailedFile] = useState<File | null>(null)
  const [renderError, setRenderError] = useState(false)
  const pdfDoc = loaded?.file === file ? loaded?.document : undefined
  const totalPages = pdfDoc?.numPages ?? 0
  const { viewerZoom, viewerPage, setViewerZoom, setViewerPage } = useAppStore()

  useEffect(() => {
    if (!file) return
    let cancelled = false
    let document: PDFDocumentProxy | undefined

    const openFile = async () => {
      setLoaded(null)
      setFailedFile(null)
      setRotation(0)
      try {
        const data = new Uint8Array(await file.arrayBuffer())
        if (cancelled) return
        document = await loadPDFDocument(data)
        if (cancelled) {
          await document.destroy()
          return
        }
        if (useAppStore.getState().viewerPage > document.numPages) {
          setViewerPage(1)
        }
        setLoaded({ file, document })
      } catch (error) {
        if (cancelled) return
        console.error('Error loading PDF:', error)
        setFailedFile(file)
      }
    }

    void openFile()
    return () => {
      cancelled = true
      if (document) void document.destroy().catch(console.error)
    }
  }, [file, setViewerPage])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!pdfDoc || !viewport) return
    const measure = () => setViewportWidth(viewport.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [pdfDoc])

  useEffect(() => {
    const container = canvasContainerRef.current
    if (!pdfDoc || !container || viewportWidth <= 32) return
    let cancelled = false
    let task: RenderTask | undefined
    container.replaceChildren()
    setRenderError(false)

    const renderPage = async () => {
      try {
        const page = await pdfDoc.getPage(viewerPage)
        if (cancelled) return
        const pageRotation = (page.rotate + rotation) % 360
        const naturalWidth = page.getViewport({ scale: 1, rotation: pageRotation }).width
        const fitScale = Math.min(1, (viewportWidth - 32) / naturalWidth)
        const viewport = page.getViewport({ scale: fitScale * viewerZoom, rotation: pageRotation })
        const canvas = document.createElement('canvas')
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Canvas rendering is unavailable.')
        canvas.height = viewport.height
        canvas.width = viewport.width
        canvas.className = 'block max-w-none bg-white shadow-md ring-1 ring-black/10'
        canvas.setAttribute('role', 'img')
        canvas.setAttribute('aria-label', `PDF page ${viewerPage} of ${totalPages}`)
        task = page.render({ canvasContext: context, viewport, canvas })
        await task.promise
        if (!cancelled) container.replaceChildren(canvas)
      } catch (error) {
        if (cancelled) return
        console.error('Error rendering PDF page:', error)
        setRenderError(true)
      }
    }

    void renderPage()
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [pdfDoc, rotation, totalPages, viewerPage, viewerZoom, viewportWidth])

  const handleZoomIn = () => {
    const newScale = Math.min(viewerZoom * 1.25, 3)
    setViewerZoom(newScale)
    onZoomChange?.(newScale)
  }

  const handleZoomOut = () => {
    const newScale = Math.max(viewerZoom / 1.25, 0.25)
    setViewerZoom(newScale)
    onZoomChange?.(newScale)
  }

  const handleRotate = () => {
    setRotation((rotation + 90) % 360)
  }

  const handlePrevPage = () => {
    const newPage = Math.max(1, viewerPage - 1)
    setViewerPage(newPage)
    onPageChange?.(newPage)
  }

  const handleNextPage = () => {
    const newPage = Math.min(totalPages, viewerPage + 1)
    setViewerPage(newPage)
    onPageChange?.(newPage)
  }

  const handlePageInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const page = parseInt(e.target.value)
    if (page >= 1 && page <= totalPages) {
      setViewerPage(page)
      onPageChange?.(page)
    }
  }

  const handleDownload = () => {
    if (file) {
      const url = URL.createObjectURL(file)
      const a = document.createElement('a')
      a.href = url
      a.download = file.name
      a.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
  }

  const handleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    else void containerRef.current?.requestFullscreen?.().catch(() => undefined)
  }

  if (!file || !pdfDoc) {
    const hasError = !!file && failedFile === file
    return (
      <div className={`flex min-h-56 items-center justify-center bg-[color:var(--bg-strong)] px-5 py-8 text-center ${className}`}>
        <div role={hasError ? 'alert' : 'status'}>
          {file && !hasError ? (
            <div className="mx-auto mb-3 size-7 animate-spin rounded-full border-2 border-[color:var(--line)] border-t-[color:var(--accent)]" aria-hidden="true" />
          ) : (
            <FileText className="mx-auto mb-3 size-7 text-[color:var(--accent)]" aria-hidden="true" />
          )}
          <p className="text-sm font-semibold text-[color:var(--ink)]">
            {hasError ? 'Could not open this PDF' : file ? 'Loading PDF...' : 'No PDF loaded'}
          </p>
          {(!file || hasError) && (
            <p className="mt-1 text-sm text-[color:var(--ink-muted)]">
              {hasError ? 'Try a readable, unlocked copy.' : 'Upload a PDF file to view it here.'}
            </p>
          )}
        </div>
      </div>
    )
  }

  const iconButton = 'btn btn-ghost size-11 shrink-0 p-0'

  return (
    <div ref={containerRef} className={`flex min-h-0 min-w-0 flex-col bg-[color:var(--bg-strong)] ${className}`}>
      {showControls && (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1 border-b bg-[color:var(--bg-elevated)] px-2 py-2 xl:flex xl:justify-between xl:gap-2 xl:px-4">
          <div role="group" aria-label="Page navigation" className="flex min-w-0 items-center gap-1">
            <button type="button" onClick={handlePrevPage} disabled={viewerPage <= 1} className={iconButton} title="Previous page" aria-label="Previous page">
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>
            <input
              type="number"
              aria-label="Page number"
              value={viewerPage}
              onChange={handlePageInput}
              min={1}
              max={totalPages}
              className="h-11 w-11 rounded-lg border bg-[color:var(--bg-strong)] text-center text-base tabular-nums text-[color:var(--ink)] [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
            />
            <span className="whitespace-nowrap text-xs tabular-nums text-[color:var(--ink-muted)]">of {totalPages}</span>
            <button type="button" onClick={handleNextPage} disabled={viewerPage >= totalPages} className={iconButton} title="Next page" aria-label="Next page">
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          </div>

          <button type="button" onClick={handleDownload} className="btn btn-primary min-h-11 px-3 xl:order-last" title="Download" aria-label="Download">
            <Download className="size-4" aria-hidden="true" />
            <span className="hidden min-[360px]:inline">Download</span>
          </button>

          <div role="group" aria-label="View controls" className="col-span-2 flex flex-wrap items-center gap-1">
            <button type="button" onClick={handleZoomOut} className={iconButton} title="Zoom out" aria-label="Zoom out">
              <ZoomOut className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => { setViewerZoom(1); onZoomChange?.(1) }}
              className="btn btn-ghost min-h-11 min-w-12 p-0 text-xs tabular-nums"
              title="Reset zoom"
              aria-label="Reset zoom"
            >
              {Math.round(viewerZoom * 100)}%
            </button>
            <button type="button" onClick={handleZoomIn} className={iconButton} title="Zoom in" aria-label="Zoom in">
              <ZoomIn className="size-4" aria-hidden="true" />
            </button>
            <span className="mx-1 h-5 border-l" aria-hidden="true" />
            <button type="button" onClick={handleRotate} className={iconButton} title="Rotate preview" aria-label="Rotate preview">
              <RotateCw className="size-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={handleFullscreen} className={iconButton} title="Fullscreen" aria-label="Fullscreen">
              <Maximize2 className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <div ref={viewportRef} className="min-h-0 min-w-0 flex-1 overflow-auto">
        {renderError && (
          <p role="alert" className="p-4 text-center text-sm text-red-700 dark:text-red-300">
            This page could not be displayed. Try another page or reopen the file.
          </p>
        )}
        <div ref={canvasContainerRef} className="flex w-max min-w-full items-start justify-center px-4 py-6" />
      </div>
    </div>
  )
}

export default PDFViewer
