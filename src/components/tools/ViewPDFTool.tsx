import { useToolFile } from '../ToolFilesContext'
import React, { useState, useRef, useCallback, useEffect } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { Upload, Eye, ZoomIn, ZoomOut, RotateCw, Download, ChevronLeft, ChevronRight, Search, FileText, Info, Layers, AlertCircle } from 'lucide-react'
import { loadPDFDocument, getPageThumbnail } from '../../lib/pdf'
import { renderPdfPreview } from '../../lib/pdfPreview'

interface ViewerState {
  currentPage: number
  totalPages: number
  zoom: number
  rotation: number
  fitMode: 'width' | 'height' | 'page' | 'auto'
  showThumbnails: boolean
  showBookmarks: boolean
  showInfo: boolean
}

const ViewPDFTool: React.FC = () => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState<{ file: File; document: PDFDocumentProxy } | null>(null)
  const pdfDocument = loaded?.file === selectedFile ? loaded?.document : undefined
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<any[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const canvasContainerRef = useRef<HTMLDivElement>(null)
  const [viewportWidth, setViewportWidth] = useState(0)
  const [thumbnails, setThumbnails] = useState<string[]>([])

  const [viewerState, setViewerState] = useState<ViewerState>({
    currentPage: 1,
    totalPages: 0,
    zoom: 100,
    rotation: 0,
    fitMode: 'width',
    showThumbnails: false,
    showBookmarks: false,
    showInfo: false
  })

  const loadFile = (file: File) => {
    if (file.type !== 'application/pdf') {
      setError('Please select a PDF file')
      return
    }

    if (file === selectedFile) return
    setSelectedFile(file)
    setError(null)
    setIsLoading(true)
    setThumbnails([])
    setViewerState(prev => ({ ...prev, totalPages: 0, currentPage: 1, rotation: 0 }))
  }

  const handleFileSelect = useToolFile(loadFile)

  useEffect(() => {
    if (!selectedFile) return
    let cancelled = false
    let doc: PDFDocumentProxy | undefined

    const openFile = async () => {
      try {
        const data = new Uint8Array(await selectedFile.arrayBuffer())
        if (cancelled) return
        doc = await loadPDFDocument(data)
        if (cancelled) {
          await doc.destroy()
          return
        }
        const totalPages = doc.numPages
        setLoaded({ file: selectedFile, document: doc })
        setViewerState(prev => ({ ...prev, totalPages }))
      } catch (error) {
        if (cancelled) return
        console.error('Error loading PDF:', error)
        setError('Failed to load PDF. The file might be corrupted or encrypted.')
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    void openFile()
    return () => {
      cancelled = true
      if (doc) void doc.destroy().catch(console.error)
    }
  }, [selectedFile])

  useEffect(() => {
    if (!pdfDocument || !viewerState.showThumbnails || thumbnails.length) return
    let cancelled = false

    const generateThumbnails = async () => {
      const thumbs: string[] = []
      for (let page = 1; page <= Math.min(pdfDocument.numPages, 20); page++) {
        try {
          thumbs.push(await getPageThumbnail(await pdfDocument.getPage(page), 150))
        } catch (error) {
          if (cancelled) return
          console.error(`Error generating thumbnail for page ${page}:`, error)
          thumbs.push('')
        }
        if (cancelled) return
      }
      setThumbnails(thumbs)
    }

    void generateThumbnails()
    return () => { cancelled = true }
  }, [pdfDocument, thumbnails.length, viewerState.showThumbnails])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!pdfDocument || !viewport) return
    const observer = new ResizeObserver(([entry]) => setViewportWidth(entry.contentRect.width))
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [pdfDocument])

  const { currentPage, fitMode, rotation, zoom } = viewerState
  useEffect(() => {
    const container = canvasContainerRef.current
    if (!pdfDocument || !container || viewportWidth <= 0) return
    let cancelled = false
    let rendering: ReturnType<typeof renderPdfPreview> | undefined
    setError(null)
    container.replaceChildren()

    const renderPage = async () => {
      try {
        const page = await pdfDocument.getPage(currentPage)
        if (cancelled) return
        const pageRotation = (page.rotate + rotation) % 360
        const natural = page.getViewport({ scale: 1, rotation: pageRotation })
        const widthScale = viewportWidth / natural.width
        const availableHeight = (viewportRef.current?.clientHeight ?? 32) - 32
        const heightScale = (availableHeight > 0 ? availableHeight : 600) / natural.height
        let scale = zoom / 100
        if (fitMode === 'width') scale = widthScale
        if (fitMode === 'height') scale = heightScale
        if (fitMode === 'page') scale = Math.min(widthScale, heightScale)

        const viewport = page.getViewport({ scale, rotation: pageRotation })
        rendering = renderPdfPreview(page, viewport, `PDF page ${currentPage} of ${pdfDocument.numPages}`)
        await rendering.ready
        if (!cancelled) container.replaceChildren(rendering.preview)
      } catch (error) {
        if (cancelled) return
        console.error('Error rendering page:', error)
        setError(`Failed to render page ${currentPage}`)
      }
    }

    void renderPage()
    return () => {
      cancelled = true
      rendering?.cancel()
    }
  }, [pdfDocument, currentPage, fitMode, rotation, zoom, viewportWidth])

  const handlePageChange = (newPage: number) => {
    if (!pdfDocument || newPage < 1 || newPage > viewerState.totalPages) return
    setViewerState(prev => ({ ...prev, currentPage: newPage }))
  }

  const handleZoomChange = (newZoom: number) => {
    const clampedZoom = Math.max(25, Math.min(500, newZoom))
    setViewerState(prev => ({ ...prev, zoom: clampedZoom, fitMode: 'auto' }))
  }

  const handleRotation = () => {
    setViewerState(prev => ({ ...prev, rotation: (prev.rotation + 90) % 360 }))
  }

  const handleFitModeChange = (newFitMode: ViewerState['fitMode']) => {
    setViewerState(prev => ({ ...prev, fitMode: newFitMode }))
  }

  const handleSearch = async () => {
    if (!pdfDocument || !searchQuery) return

    try {
      const { searchPageText } = await import('../../lib/pdf')
      const results: Array<{ pageNumber: number; matches: number }> = []

      for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber++) {
        const page = await pdfDocument.getPage(pageNumber)
        const matches = await searchPageText(page, searchQuery)

        if (matches.length > 0) {
          results.push({ pageNumber, matches: matches.length })
        }
      }

      setSearchResults(results)

      if (results.length > 0) {
        setError(null)
        handlePageChange(results[0].pageNumber)
      } else {
        setError(`No matches found for "${searchQuery}"`)
      }
    } catch (error) {
      console.error('Error searching PDF:', error)
    }
  }

  const handleDownload = () => {
    if (!selectedFile) return

    const url = URL.createObjectURL(selectedFile)
    const a = document.createElement('a')
    a.href = url
    a.download = selectedFile.name
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(true)
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(false)
  }, [])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(false)
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelect(e.dataTransfer.files[0])
    }
  }, [])

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      handleFileSelect(e.target.files[0])
    }
  }

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!pdfDocument) return

      switch (e.key) {
        case 'ArrowLeft':
          if (e.ctrlKey || e.metaKey) {
            handlePageChange(viewerState.currentPage - 1)
          }
          break
        case 'ArrowRight':
          if (e.ctrlKey || e.metaKey) {
            handlePageChange(viewerState.currentPage + 1)
          }
          break
        case 'Home':
          handlePageChange(1)
          break
        case 'End':
          handlePageChange(viewerState.totalPages)
          break
        case '+':
        case '=':
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault()
            handleZoomChange(viewerState.zoom + 25)
          }
          break
        case '-':
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault()
            handleZoomChange(viewerState.zoom - 25)
          }
          break
        case '0':
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault()
            handleFitModeChange('width')
          }
          break
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [pdfDocument, viewerState])

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900 rounded-lg flex items-center justify-center">
              <Eye className="w-6 h-6 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-gray-900 dark:text-gray-100">PDF Viewer</h1>
              <p className="text-sm text-gray-500 dark:text-gray-400">Open and view PDF documents with navigation and zoom</p>
            </div>
          </div>

          {selectedFile && (
            <div className="flex items-center space-x-2">
              <button
                onClick={() => setViewerState(prev => ({ ...prev, showThumbnails: !prev.showThumbnails }))}
                className={`p-2 rounded-lg transition-colors ${viewerState.showThumbnails
                    ? 'bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300'
                    : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400'
                  }`}
                title="Toggle thumbnails"
              >
                <Layers className="w-4 h-4" />
              </button>

              <button
                onClick={() => setViewerState(prev => ({ ...prev, showInfo: !prev.showInfo }))}
                className={`p-2 rounded-lg transition-colors ${viewerState.showInfo
                    ? 'bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300'
                    : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400'
                  }`}
                title="Document info"
              >
                <Info className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={handleDownload}
                className="flex items-center px-3 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
              >
                <Download className="w-4 h-4 mr-2" aria-hidden="true" />
                Download original
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        {/* Thumbnail Panel */}
        {selectedFile && viewerState.showThumbnails && (
          <div className="w-60 border-r border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-4 overflow-y-auto">
            <h3 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">Pages</h3>
            <div className="space-y-2">
              {thumbnails.map((thumbnail, index) => (
                <button
                  key={index}
                  onClick={() => handlePageChange(index + 1)}
                  className={`w-full p-2 border rounded-lg transition-colors ${viewerState.currentPage === index + 1
                      ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20'
                      : 'border-gray-200 dark:border-gray-600 hover:border-gray-300 dark:hover:border-gray-500'
                    }`}
                >
                  {thumbnail ? (
                    <img
                      src={thumbnail}
                      alt={`Page ${index + 1}`}
                      className="w-full h-auto rounded"
                    />
                  ) : (
                    <div className="w-full h-24 bg-gray-200 dark:bg-gray-600 rounded flex items-center justify-center">
                      <FileText className="w-6 h-6 text-gray-400" />
                    </div>
                  )}
                  <div className="text-xs text-gray-600 dark:text-gray-400 mt-1">
                    Page {index + 1}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Main Content */}
        <div className="min-w-0 flex-1 flex flex-col">
          {!selectedFile ? (
            /* File Upload */
            <div className="flex-1 flex items-center justify-center p-8">
              <div
                className={`w-full max-w-md border-2 border-dashed rounded-lg p-8 text-center transition-colors ${isDragOver
                    ? 'border-blue-400 bg-blue-50 dark:bg-blue-900/20'
                    : 'border-gray-300 dark:border-gray-600'
                  }`}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
              >
                <Upload className="mx-auto h-12 w-12 text-gray-400 mb-4" />
                <div>
                  <label htmlFor="file-upload" className="cursor-pointer">
                    <span className="text-base font-medium text-blue-600 hover:text-blue-500">
                      Choose a PDF file
                    </span>
                    <span className="text-gray-500 dark:text-gray-400"> or drag and drop</span>
                  </label>
                  <input
                    ref={fileInputRef}
                    id="file-upload"
                    name="file-upload"
                    type="file"
                    className="sr-only"
                    accept=".pdf"
                    onChange={handleFileInputChange}
                  />
                </div>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-2">
                  PDF files up to 10MB
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Toolbar */}
              <div className="flex items-center justify-between px-4 py-2 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
                {/* Navigation */}
                <div className="flex items-center space-x-2">
                  <button
                    onClick={() => handlePageChange(viewerState.currentPage - 1)}
                    disabled={viewerState.currentPage <= 1}
                    className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <div className="flex items-center space-x-2">
                    <input
                      type="number"
                      value={viewerState.currentPage}
                      onChange={(e) => handlePageChange(parseInt(e.target.value) || 1)}
                      className="w-16 px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-center"
                      min="1"
                      max={viewerState.totalPages}
                    />
                    <span className="text-sm text-gray-600 dark:text-gray-400">
                      of {viewerState.totalPages}
                    </span>
                  </div>

                  <button
                    onClick={() => handlePageChange(viewerState.currentPage + 1)}
                    disabled={viewerState.currentPage >= viewerState.totalPages}
                    className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                {/* Zoom Controls */}
                <div className="flex items-center space-x-2">
                  <button
                    onClick={() => handleZoomChange(viewerState.zoom - 25)}
                    className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>

                  <select
                    value={viewerState.fitMode}
                    onChange={(e) => handleFitModeChange(e.target.value as ViewerState['fitMode'])}
                    className="px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700"
                  >
                    <option value="auto">{viewerState.zoom}%</option>
                    <option value="width">Fit Width</option>
                    <option value="height">Fit Height</option>
                    <option value="page">Fit Page</option>
                  </select>

                  <button
                    onClick={() => handleZoomChange(viewerState.zoom + 25)}
                    className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={handleRotation}
                    className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700"
                    title="Rotate preview"
                    aria-label="Rotate preview"
                  >
                    <RotateCw className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                {/* Search */}
                <div className="flex items-center space-x-2">
                  <div className="relative">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search..."
                      className="w-40 px-3 py-1 pl-8 text-sm border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700"
                      onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
                    />
                    <Search className="absolute left-2 top-1.5 w-3 h-3 text-gray-400" />
                  </div>
                  <button
                    onClick={handleSearch}
                    disabled={!searchQuery}
                    className="px-3 py-1 text-sm bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Find
                  </button>
                </div>
              </div>

              {/* PDF Canvas */}
              <div ref={viewportRef} className="min-h-0 flex-1 overflow-auto bg-gray-100 dark:bg-gray-900 p-4">
                <div className="w-max min-w-full">
                  {isLoading ? (
                    <div role="status" className="flex items-center justify-center h-64">
                      <div className="text-center">
                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto mb-4"></div>
                        <p className="text-gray-600 dark:text-gray-400">Loading PDF...</p>
                      </div>
                    </div>
                  ) : error ? (
                    <div role="alert" className={`flex items-center justify-center ${pdfDocument ? 'py-4' : 'h-64'}`}>
                      <div className="text-center">
                        <div className="w-12 h-12 bg-red-100 dark:bg-red-900 rounded-full flex items-center justify-center mx-auto mb-4">
                          <AlertCircle className="w-6 h-6 text-red-600 dark:text-red-400" />
                        </div>
                        <p className="text-red-600 dark:text-red-400">{error}</p>
                      </div>
                    </div>
                  ) : null}
                  <div ref={canvasContainerRef} className={isLoading || !pdfDocument ? 'hidden' : 'flex justify-center'} />
                </div>
              </div>
            </>
          )}
        </div>

        {/* Info Panel */}
        {selectedFile && viewerState.showInfo && (
          <div className="w-80 border-l border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-4">
            <h3 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">Document Information</h3>

            <div className="space-y-4">
              <div className="bg-white dark:bg-gray-700 rounded-lg p-3">
                <h4 className="text-sm font-medium text-gray-900 dark:text-white mb-2">File Details</h4>
                <div className="space-y-1 text-xs text-gray-600 dark:text-gray-400">
                  <div><span className="font-medium">Name:</span> {selectedFile.name}</div>
                  <div><span className="font-medium">Size:</span> {(selectedFile.size / 1024 / 1024).toFixed(2)} MB</div>
                  <div><span className="font-medium">Pages:</span> {viewerState.totalPages}</div>
                  <div><span className="font-medium">Type:</span> PDF Document</div>
                </div>
              </div>

              <div className="bg-white dark:bg-gray-700 rounded-lg p-3">
                <h4 className="text-sm font-medium text-gray-900 dark:text-white mb-2">View Settings</h4>
                <div className="space-y-1 text-xs text-gray-600 dark:text-gray-400">
                  <div><span className="font-medium">Current Page:</span> {viewerState.currentPage}</div>
                  <div><span className="font-medium">Zoom:</span> {viewerState.zoom}%</div>
                  <div><span className="font-medium">Preview rotation:</span> {viewerState.rotation}°</div>
                  <div><span className="font-medium">Fit Mode:</span> {viewerState.fitMode}</div>
                </div>
              </div>

              <div className="bg-white dark:bg-gray-700 rounded-lg p-3">
                <h4 className="text-sm font-medium text-gray-900 dark:text-white mb-2">Keyboard Shortcuts</h4>
                <div className="space-y-1 text-xs text-gray-600 dark:text-gray-400">
                  <div><span className="font-medium">Ctrl + ←/→:</span> Previous/Next page</div>
                  <div><span className="font-medium">Ctrl + +/-:</span> Zoom in/out</div>
                  <div><span className="font-medium">Ctrl + 0:</span> Fit to width</div>
                  <div><span className="font-medium">Home/End:</span> First/Last page</div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default ViewPDFTool
