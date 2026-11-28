import { useToolFile } from '../ToolFilesContext'
import { ZipDownloadButton } from '../ZipDownloadButton'
import React, { useState, useRef, useCallback } from 'react'
import { Upload, Image, RefreshCw, AlertCircle, Eye, Download, Trash2, FileImage } from 'lucide-react'
import { useJobsStore } from '../../state/jobs'
import { workerManager } from '../../lib/workerManager'

interface ConvertOptions {
  format: 'png' | 'jpeg' | 'webp'
  quality: number // for jpeg/webp
  dpi: number
  pageRange: {
    enabled: boolean
    start: number
    end: number
  }
  naming: {
    prefix: string
    includePageNumber: boolean
    zeroPrefix: boolean
  }
}

const ConvertFromPDFTool: React.FC = () => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [totalPages, setTotalPages] = useState(0)
  const [errorMessage, setErrorMessage] = useState('')
  const [outputs, setOutputs] = useState<File[]>([])
  const fileRequest = useRef(0)
  const [pagePreview, setPagePreview] = useState<string[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)

  const { addJob, updateJob } = useJobsStore()

  const [options, setOptions] = useState<ConvertOptions>({
    format: 'png',
    quality: 90,
    dpi: 300,
    pageRange: {
      enabled: false,
      start: 1,
      end: 1
    },
    naming: {
      prefix: 'page',
      includePageNumber: true,
      zeroPrefix: true
    }
  })

  const formatInfo = {
    png: { name: 'PNG', description: 'Lossless image export', lossy: false },
    jpeg: { name: 'JPEG', description: 'Smaller files, good for photos', lossy: true },
    webp: { name: 'WebP', description: 'Modern format, small size, high quality', lossy: true },
  }

  const dpiOptions = [
    { value: 72, name: '72 DPI', description: 'Web/Screen (small files)' },
    { value: 150, name: '150 DPI', description: 'Standard print quality' },
    { value: 300, name: '300 DPI', description: 'High print quality' },
    { value: 600, name: '600 DPI', description: 'Professional (large files)' }
  ]

  const loadFile = async (file: File) => {
    if (isProcessing) return
    const request = ++fileRequest.current
    setErrorMessage('')
    setSelectedFile(null)
    setTotalPages(0)
    setPagePreview([])
    setOutputs([])
    if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
      setErrorMessage('Choose a PDF file.')
      return
    }

    try {
      const { loadPDFDocument, getPageThumbnail } = await import('../../lib/pdf')
      const doc = await loadPDFDocument(new Uint8Array(await file.arrayBuffer()))
      try {
        if (request !== fileRequest.current) return
        if (!doc.numPages) throw new Error('This PDF has no pages.')
        setSelectedFile(file)
        setTotalPages(doc.numPages)
        setOptions(prev => ({
          ...prev,
          pageRange: { enabled: prev.pageRange.enabled, start: 1, end: doc.numPages }
        }))

        const previews: string[] = []
        for (let i = 1; i <= Math.min(doc.numPages, 6); i++) {
          if (request !== fileRequest.current) return
          previews.push(await getPageThumbnail(await doc.getPage(i), 120))
        }
        if (request === fileRequest.current) setPagePreview(previews)
      } finally {
        await doc.destroy()
      }
    } catch (error) {
      if (request === fileRequest.current) {
        setErrorMessage(error instanceof Error ? error.message : 'Could not open this PDF.')
      }
    }
  }

  const handleFileSelect = useToolFile(loadFile)

  const range = options.pageRange.enabled ? options.pageRange : { start: 1, end: totalPages }
  const validRange = Number.isInteger(range.start) && Number.isInteger(range.end) &&
    range.start >= 1 && range.end >= range.start && range.end <= totalPages
  const pageCount = validRange ? range.end - range.start + 1 : 0
  const numberOutput = pageCount > 1 || options.naming.includePageNumber

  const generateFileName = (pageNum: number): string => {
    const prefix = options.naming.prefix.trim().replace(/[<>:"/\\|?*]/g, '_') || 'page'
    const padding = options.naming.zeroPrefix ? String(range.end).length : 1
    const suffix = numberOutput ? '_' + String(pageNum).padStart(padding, '0') : ''
    return prefix + suffix + '.' + options.format
  }

  const downloadImage = (file: File) => {
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = file.name
    link.click()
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
  }, [isProcessing])

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      handleFileSelect(e.target.files[0])
    }
  }

  const handleConvertToImages = async () => {
    if (!selectedFile || !validRange || isProcessing) return

    setIsProcessing(true)
    setErrorMessage('')
    setOutputs([])
    const jobId = `convert-to-images-${Date.now()}`
    
    try {
      addJob({
        id: jobId,
        type: 'convert-to-images',
        name: `Convert ${selectedFile.name} to ${options.format.toUpperCase()}`,
        status: 'processing',
        fileIds: [selectedFile.name],
        progress: 0,
        startTime: Date.now(),
        cancellable: true
      })

      const arrayBuffer = await selectedFile.arrayBuffer()
      const uint8Array = new Uint8Array(arrayBuffer)

      updateJob(jobId, { progress: 20 })

      updateJob(jobId, { progress: 40 })
      const images: Uint8Array[] = []
      
      for (let pageNum = range.start; pageNum <= range.end; pageNum++) {
        updateJob(jobId, { 
          progress: 40 + ((pageNum - range.start) / pageCount) * 50
        })

        const imageResult = await workerManager.convertPDFPageToImage(
          uint8Array,
          pageNum - 1,
          options.format,
          { dpi: options.dpi, quality: options.quality }
        )
        images.push(imageResult)
      }

      updateJob(jobId, { progress: 95 })

      setOutputs(images.map((imageData, index) => new File(
        [new Uint8Array(imageData)], generateFileName(range.start + index), { type: 'image/' + options.format }
      )))

      updateJob(jobId, {
        status: 'completed',
        progress: 100,
        endTime: Date.now()
      })

      console.log(`Successfully converted ${pageCount} pages to ${options.format.toUpperCase()}`)

    } catch (error) {
      console.error('Error converting PDF to images:', error)
      setErrorMessage(error instanceof Error ? error.message : 'Could not convert this PDF.')
      updateJob(jobId, {
        status: 'failed',
        error: error instanceof Error ? error.message : 'Unknown error',
        endTime: Date.now()
      })
    } finally {
      setIsProcessing(false)
    }
  }

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 bg-pink-100 dark:bg-pink-900 rounded-lg flex items-center justify-center">
              <Image className="w-6 h-6 text-pink-600 dark:text-pink-400" />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-gray-900 dark:text-gray-100">PDF to Images</h1>
              <p className="text-sm text-gray-500 dark:text-gray-400">Convert PDF pages to image files</p>
            </div>
          </div>
          {selectedFile && (
            <button
              onClick={handleConvertToImages}
              disabled={isProcessing || !validRange}
              className="flex items-center px-4 py-2 bg-pink-600 text-white rounded-lg hover:bg-pink-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {isProcessing ? (
                <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <FileImage className="w-4 h-4 mr-2" />
              )}
              {isProcessing ? 'Converting...' : 'Convert to Images'}
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        {/* Main Content */}
        <div className="flex-1 overflow-auto p-6 space-y-6">
          {errorMessage && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{errorMessage}</p>}
          {outputs.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p role="status">{outputs.length} {outputs.length === 1 ? 'image is' : 'images are'} ready to download.</p>
                <ZipDownloadButton files={outputs} filename="pdf-images.zip" />
              </div>
              <ul className="space-y-2">
                {outputs.map(file => (
                  <li key={file.name}>
                    <button type="button" className="btn btn-secondary" onClick={() => downloadImage(file)}>
                      <Download className="h-4 w-4" aria-hidden="true" /> {file.name}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {/* File Upload */}
          <div
            className={`relative border-2 border-dashed rounded-lg p-6 transition-colors ${
              isDragOver
                ? 'border-pink-400 bg-pink-50 dark:bg-pink-900/20'
                : 'border-gray-300 dark:border-gray-600 hover:border-gray-400 dark:hover:border-gray-500'
            }`}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            <div className="text-center">
              <Upload className="mx-auto h-12 w-12 text-gray-400" />
              <div className="mt-4">
                <label htmlFor="file-upload" className="cursor-pointer">
                  <span className="text-base font-medium text-pink-600 hover:text-pink-500">
                    Upload a PDF file
                  </span>
                  <span className="text-gray-500 dark:text-gray-400"> or drag and drop</span>
                </label>
                <input
                  ref={fileInputRef}
                  id="file-upload"
                  name="file-upload"
                  type="file"
                  disabled={isProcessing}
                  className="sr-only"
                  accept=".pdf"
                  onChange={handleFileInputChange}
                />
              </div>

            </div>
          </div>

          {/* Selected File Info */}
          {selectedFile && (
            <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{selectedFile.name}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {(selectedFile.size / 1024 / 1024).toFixed(2)} MB
                    {totalPages > 0 && ` • ${totalPages} pages`}
                  </p>
                </div>
                <button
                  onClick={() => {
                    fileRequest.current++
                    setSelectedFile(null)
                    setErrorMessage('')
                    setOutputs([])
                    setPagePreview([])
                    setTotalPages(0)
                  }}
                  type="button"
                  aria-label="Remove PDF"
                  disabled={isProcessing}
                  className="text-red-500 hover:text-red-700"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Conversion Settings */}
          {selectedFile && totalPages > 0 && (
            <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
              <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-4">Conversion Settings</h3>
              
              <div className="space-y-6">
                {/* Image Format */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
                    Output Format
                  </label>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                    {Object.entries(formatInfo).map(([format, info]) => (
                      <button
                        key={format}
                        aria-pressed={options.format === format}
                        onClick={() => setOptions({ ...options, format: format as any })}
                        className={`p-4 text-left border rounded-lg transition-colors ${
                          options.format === format
                            ? 'border-pink-500 bg-pink-50 dark:bg-pink-900/20'
                            : 'border-gray-300 dark:border-gray-600 hover:border-gray-400'
                        }`}
                      >
                        <div className="font-medium text-sm text-gray-900 dark:text-gray-100">{info.name}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">{info.description}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Quality (for lossy formats) */}
                {(options.format === 'jpeg' || options.format === 'webp') && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Image Quality: {options.quality}%
                    </label>
                    <input
                      type="range"
                      min="10"
                      max="100"
                      value={options.quality}
                      onChange={(e) => setOptions({ ...options, quality: parseInt(e.target.value) })}
                      className="w-full"
                    />
                    <div className="flex justify-between text-xs text-gray-500 dark:text-gray-400 mt-1">
                      <span>Smaller files</span>
                      <span>Better quality</span>
                    </div>
                  </div>
                )}

                {/* DPI */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
                    Resolution (DPI)
                  </label>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                    {dpiOptions.map((dpi) => (
                      <button
                        key={dpi.value}
                        aria-pressed={options.dpi === dpi.value}
                        onClick={() => setOptions({ ...options, dpi: dpi.value })}
                        className={`p-3 text-left border rounded-lg transition-colors ${
                          options.dpi === dpi.value
                            ? 'border-pink-500 bg-pink-50 dark:bg-pink-900/20'
                            : 'border-gray-300 dark:border-gray-600 hover:border-gray-400'
                        }`}
                      >
                        <div className="font-medium text-sm text-gray-900 dark:text-gray-100">{dpi.name}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400">{dpi.description}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Page Range */}
                <div>
                  <label className="flex items-center mb-3">
                    <input
                      type="checkbox"
                      checked={options.pageRange.enabled}
                      onChange={(e) => setOptions({
                        ...options,
                        pageRange: { ...options.pageRange, enabled: e.target.checked }
                      })}
                      className="mr-2"
                    />
                    <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                      Convert specific page range
                    </span>
                  </label>
                  
                  {options.pageRange.enabled && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 ml-6">
                      <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                          Start Page
                        </label>
                        <input
                          type="number"
                          min="1"
                          max={totalPages}
                          aria-label="Start Page"
                          value={options.pageRange.start || ''}
                          onChange={(e) => setOptions({
                            ...options,
                            pageRange: { ...options.pageRange, start: Number(e.target.value) }
                          })}
                          className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                        />
                      </div>
                      
                      <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                          End Page
                        </label>
                        <input
                          type="number"
                          min="1"
                          max={totalPages}
                          aria-label="End Page"
                          value={options.pageRange.end || ''}
                          onChange={(e) => setOptions({
                            ...options,
                            pageRange: { ...options.pageRange, end: Number(e.target.value) }
                          })}
                          className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                        />
                      </div>
                    </div>
                  )}
                  {options.pageRange.enabled && !validRange && (
                    <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">
                      Enter start and end pages between 1 and {totalPages}, with the end at or after the start.
                    </p>
                  )}
                </div>

                {/* File Naming */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
                    File Naming
                  </label>
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm text-gray-600 dark:text-gray-400 mb-2">
                        File Name Prefix
                      </label>
                      <input
                        type="text"
                        value={options.naming.prefix}
                        onChange={(e) => setOptions({
                          ...options,
                          naming: { ...options.naming, prefix: e.target.value }
                        })}
                        placeholder="page"
                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                      />
                    </div>
                    
                    <div className="space-y-2">
                      <label className="flex items-center">
                        <input
                          type="checkbox"
                          checked={numberOutput}
                          disabled={pageCount > 1}
                          onChange={(e) => setOptions({
                            ...options,
                            naming: { ...options.naming, includePageNumber: e.target.checked }
                          })}
                          className="mr-2"
                        />
                        <span className="text-sm text-gray-700 dark:text-gray-300">Include page number</span>
                      </label>
                      
                      {pageCount > 1 && <p className="text-xs text-gray-600 dark:text-gray-400">Page numbers keep each filename unique when exporting multiple pages.</p>}
                      {numberOutput && (
                        <label className="flex items-center ml-6">
                          <input
                            type="checkbox"
                            checked={options.naming.zeroPrefix}
                            onChange={(e) => setOptions({
                              ...options,
                              naming: { ...options.naming, zeroPrefix: e.target.checked }
                            })}
                            className="mr-2"
                          />
                          <span className="text-sm text-gray-700 dark:text-gray-300">Zero-prefix numbers</span>
                        </label>
                      )}
                    </div>
                  </div>
                </div>

                {/* Preview Output */}
                {(() => {
                  const sampleFiles = [
                    generateFileName(range.start),
                    generateFileName(range.start + 1),
                    generateFileName(range.start + 2)
                  ].slice(0, Math.min(3, pageCount))

                  return (
                    <div className="bg-pink-50 dark:bg-pink-900/20 rounded-lg p-4">
                      <h4 className="font-medium text-pink-900 dark:text-pink-100 mb-3">Output Preview</h4>
                      <div className="space-y-2 text-sm text-pink-800 dark:text-pink-200">
                        <div>Format: {formatInfo[options.format].name}</div>
                        <div>Resolution: {options.dpi} DPI</div>
                        <div>Pages to convert: {pageCount}</div>
                        <div>Image sizes are reported after export.</div>
                      </div>
                      
                      <div className="mt-3">
                        <div className="text-xs text-pink-700 dark:text-pink-300 mb-2">Sample filenames:</div>
                        {sampleFiles.map((filename, index) => (
                          <div key={index} className="text-xs text-pink-600 dark:text-pink-400 font-mono">
                            {filename}
                          </div>
                        ))}
                        {pageCount > 3 && (
                          <div className="text-xs text-pink-500 dark:text-pink-400">
                            ... and {pageCount - 3} more files
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })()}
              </div>
            </div>
          )}
        </div>

        {/* Preview Panel */}
        {selectedFile && pagePreview.length > 0 && (
          <div className="w-80 border-l border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-4">
            <h3 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">Page Previews</h3>
            
            <div className="space-y-3">
              {pagePreview.map((thumbnail, index) => {
                const pageNum = index + 1
                const isSelected = validRange && pageNum >= range.start && pageNum <= range.end

                return (
                  <div
                    key={pageNum}
                    className={`p-3 rounded-lg border ${
                      isSelected 
                        ? 'border-pink-500 bg-pink-50 dark:bg-pink-900/20' 
                        : 'border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                        Page {pageNum}
                      </span>
                      {isSelected && (
                        <span className="text-xs text-pink-600 dark:text-pink-400">
                          → {options.format.toUpperCase()}
                        </span>
                      )}
                    </div>
                    <img
                      src={thumbnail}
                      alt={`Page ${pageNum}`}
                      className={`w-full h-auto rounded border ${
                        isSelected 
                          ? 'border-pink-300 dark:border-pink-600' 
                          : 'border-gray-200 dark:border-gray-600'
                      }`}
                    />
                  </div>
                )
              })}
              
              {totalPages > 6 && (
                <div className="text-center text-sm text-gray-500 dark:text-gray-400">
                  ... and {totalPages - 6} more pages
                </div>
              )}
            </div>

            {(() => {
              
              return (
                <div className="mt-4 p-3 bg-white dark:bg-gray-700 rounded-lg border border-gray-200 dark:border-gray-600">
                  <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Conversion Summary</h4>
                  <div className="space-y-1 text-xs text-gray-600 dark:text-gray-400">
                    <div>Pages: {pageCount}</div>
                    <div>Format: {formatInfo[options.format].name}</div>
                    <div>Quality: {formatInfo[options.format].lossy ? `${options.quality}%` : 'Lossless'}</div>
                    <div>DPI: {options.dpi}</div>
                    <div>Actual file size: available after export</div>
                  </div>
                </div>
              )
            })()}
          </div>
        )}
      </div>
    </div>
  )
}

export default ConvertFromPDFTool
