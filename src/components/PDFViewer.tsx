import React, { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { ZoomIn, ZoomOut, RotateCw, ChevronLeft, ChevronRight, Download, Maximize2 } from 'lucide-react'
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
  const canvasContainerRef = useRef<HTMLDivElement>(null)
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
    const container = canvasContainerRef.current
    if (!pdfDoc || !container) return
    let cancelled = false
    let task: RenderTask | undefined
    container.replaceChildren()
    setRenderError(false)

    const renderPage = async () => {
      try {
        const page = await pdfDoc.getPage(viewerPage)
        if (cancelled) return
        const viewport = page.getViewport({ scale: viewerZoom, rotation: (page.rotate + rotation) % 360 })
        const canvas = document.createElement('canvas')
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Canvas rendering is unavailable.')
        canvas.height = viewport.height
        canvas.width = viewport.width
        canvas.className = 'border border-gray-200 dark:border-gray-700 shadow-lg mx-auto block'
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
  }, [pdfDoc, rotation, viewerPage, viewerZoom])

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
    if (containerRef.current) {
      if (document.fullscreenElement) {
        document.exitFullscreen()
      } else {
        containerRef.current.requestFullscreen()
      }
    }
  }

  if (!file) {
    return (
      <div className={`flex items-center justify-center h-full bg-gray-50 dark:bg-gray-900 ${className}`}>
        <div className="text-center">
          <div className="text-gray-400 text-lg mb-2">No PDF loaded</div>
          <div className="text-gray-500 text-sm">Upload a PDF file to view it here</div>
        </div>
      </div>
    )
  }

  if (!pdfDoc && failedFile !== file) {
    return (
      <div className={`flex items-center justify-center h-full bg-gray-50 dark:bg-gray-900 ${className}`}>
        <div role="status" className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto mb-2"></div>
          <div className="text-gray-600 dark:text-gray-300">Loading PDF...</div>
        </div>
      </div>
    )
  }

  if (failedFile === file) {
    return (
      <div className={`flex items-center justify-center h-full bg-gray-50 dark:bg-gray-900 ${className}`}>
        <div role="alert" className="text-center">
          <div className="text-red-500 text-lg mb-2">Error</div>
          <div className="text-gray-600 dark:text-gray-300">Could not open this PDF. Try a readable, unlocked copy.</div>
        </div>
      </div>
    )
  }

  return (
    <div ref={containerRef} className={`flex flex-col h-full bg-gray-50 dark:bg-gray-900 ${className}`}>
      {showControls && (
        <div className="flex items-center justify-between p-3 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
          {/* Navigation Controls */}
          <div className="flex items-center space-x-2">
            <button
              onClick={handlePrevPage}
              disabled={viewerPage <= 1}
              className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
              title="Previous page"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex items-center space-x-1">
              <input
                type="number"
                aria-label="Page number"
                value={viewerPage}
                onChange={handlePageInput}
                min={1}
                max={totalPages}
                className="w-12 px-1 py-1 text-sm text-center border border-gray-300 dark:border-gray-600 rounded dark:bg-gray-700 dark:text-white"
              />
              <span className="text-sm text-gray-600 dark:text-gray-300">
                of {totalPages}
              </span>
            </div>

            <button
              onClick={handleNextPage}
              disabled={viewerPage >= totalPages}
              className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
              title="Next page"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Zoom Controls */}
          <div className="flex items-center space-x-2">
            <button
              onClick={handleZoomOut}
              className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700"
              title="Zoom out"
            >
              <ZoomOut className="w-4 h-4" />
            </button>

            <span className="text-sm text-gray-600 dark:text-gray-300 min-w-12 text-center">
              {Math.round(viewerZoom * 100)}%
            </span>

            <button
              onClick={handleZoomIn}
              className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700"
              title="Zoom in"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>

          {/* Additional Controls */}
          <div className="flex items-center space-x-2">
            <button
              onClick={handleRotate}
              className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700"
              title="Rotate"
            >
              <RotateCw className="w-4 h-4" />
            </button>

            <button
              onClick={handleFullscreen}
              className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700"
              title="Fullscreen"
            >
              <Maximize2 className="w-4 h-4" />
            </button>

            <button
              onClick={handleDownload}
              className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700"
              title="Download"
            >
              <Download className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* PDF Content */}
      <div className="flex-1 overflow-auto p-4">
        {renderError && (
          <p role="alert" className="text-center text-sm text-red-700 dark:text-red-300">
            This page could not be displayed. Try another page or reopen the file.
          </p>
        )}
        <div
          ref={canvasContainerRef}
          className="min-h-full flex flex-col items-center space-y-4"
        />
      </div>
    </div>
  )
}

export default PDFViewer
