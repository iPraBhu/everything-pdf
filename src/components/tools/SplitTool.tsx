import React, { useEffect, useState, useRef } from 'react'
import { Upload, Scissors, Download, RefreshCw, AlertCircle, Eye, Settings, Plus, X } from 'lucide-react'
import { useAppStore } from '../../state/store'
import { useJobsStore } from '../../state/jobs'
import { workerManager } from '../../lib/workerManager'
import { splitPdfByMaxSize, type SizeLimitedPdfPart } from '../../lib/splitBySize'

interface SplitOptions {
  mode: 'pages' | 'size' | 'ranges'
  pagesPerFile: number
  maxFileSize: number // in MB
  customRanges: string[]
}

const SplitTool: React.FC = () => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [options, setOptions] = useState<SplitOptions>({
    mode: 'pages',
    pagesPerFile: 1,
    maxFileSize: 10,
    customRanges: ['1']
  })
  const [fileError, setFileError] = useState('')
  const [preview, setPreview] = useState<string | null>(null)
  const [totalPages, setTotalPages] = useState<number>(0)
  const [sizeSplitPlan, setSizeSplitPlan] = useState<{ file: File; maxBytes: number; parts: SizeLimitedPdfPart[] } | null>(null)
  const [isSizeAnalyzing, setIsSizeAnalyzing] = useState(false)
  const [sizeAnalysisError, setSizeAnalysisError] = useState('')
  
  const fileInputRef = useRef<HTMLInputElement>(null)
  const { addFile } = useAppStore()
  const { addJob, updateJob } = useJobsStore()

  useEffect(() => {
    if (options.mode !== 'size' || !selectedFile || !totalPages) {
      setSizeSplitPlan(null)
      setIsSizeAnalyzing(false)
      setSizeAnalysisError('')
      return
    }

    let cancelled = false
    const maxBytes = options.maxFileSize * 1024 * 1024
    setSizeSplitPlan(null)
    setIsSizeAnalyzing(true)
    setSizeAnalysisError('')

    void selectedFile.arrayBuffer()
      .then((buffer) => splitPdfByMaxSize(new Uint8Array(buffer), totalPages, maxBytes))
      .then((parts) => {
        if (!cancelled) setSizeSplitPlan({ file: selectedFile, maxBytes, parts })
      })
      .catch((error) => {
        if (!cancelled) setSizeAnalysisError(error instanceof Error ? error.message : 'Unable to calculate size-limited splits.')
      })
      .finally(() => {
        if (!cancelled) setIsSizeAnalyzing(false)
      })

    return () => {
      cancelled = true
    }
  }, [options.mode, options.maxFileSize, selectedFile, totalPages])

  useEffect(() => {
    if (!selectedFile) return

    let cancelled = false
    const loadFile = async () => {
      try {
        const { loadPDFDocument, getPageThumbnail } = await import('../../lib/pdf')
        const doc = await loadPDFDocument(new Uint8Array(await selectedFile.arrayBuffer()))
        try {
          if (cancelled) return
          if (doc.numPages < 1) throw new Error('PDF has no pages.')
          setTotalPages(doc.numPages)
          try {
            const thumbnail = await getPageThumbnail(await doc.getPage(1), 150)
            if (!cancelled) setPreview(thumbnail)
          } catch (error) {
            console.error('Error generating preview:', error)
          }
        } finally {
          await doc.destroy()
        }
      } catch (error) {
        if (cancelled) return
        setTotalPages(0)
        setFileError('Could not open this PDF. Choose a readable, unlocked PDF.')
        console.error('Error opening PDF:', error)
      }
    }
    void loadFile()
    return () => { cancelled = true }
  }, [selectedFile])

  const handleFileSelect = (file: File) => {
    if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
      setFileError('Choose a PDF file.')
      return
    }
    if (file.size > 100 * 1024 * 1024) {
      setFileError('Choose a PDF no larger than 100 MB.')
      return
    }
    setFileError('')
    setPreview(null)
    setTotalPages(0)
    setSelectedFile(file)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(false)
    
    const file = e.dataTransfer.files[0]
    if (file) handleFileSelect(file)
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(true)
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(false)
  }

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      handleFileSelect(file)
    }
  }

  const addCustomRange = () => {
    setOptions(prev => ({
      ...prev,
      customRanges: [...prev.customRanges, `${totalPages}`]
    }))
  }

  const updateCustomRange = (index: number, value: string) => {
    setOptions(prev => ({
      ...prev,
      customRanges: prev.customRanges.map((range, i) => i === index ? value : range)
    }))
  }

  const removeCustomRange = (index: number) => {
    setOptions(prev => ({
      ...prev,
      customRanges: prev.customRanges.filter((_, i) => i !== index)
    }))
  }

  const customRanges = options.customRanges.map((range) => {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(range.trim())
    if (!match) return null
    const startPage = Number(match[1])
    const endPage = Number(match[2] ?? match[1])
    if (startPage < 1 || endPage < startPage || endPage > totalPages) return null
    return { startPage, endPage }
  })
  const validCustomRanges = customRanges.filter(range => range !== null)
  const invalidRanges = validCustomRanges.length === 0 || validCustomRanges.length !== customRanges.length
  const invalidPageCount = options.pagesPerFile < 1 || options.pagesPerFile > totalPages
  const invalidSplit = !totalPages || (options.mode === 'ranges' && invalidRanges) ||
    (options.mode === 'pages' && invalidPageCount)

  const calculateSplitInfo = () => {
    if (!totalPages) return { files: 0, ranges: [] }

    switch (options.mode) {
      case 'pages':
        if (invalidPageCount) return { files: 0, ranges: [] }
        return {
          files: Math.ceil(totalPages / options.pagesPerFile),
          ranges: Array.from({ length: Math.ceil(totalPages / options.pagesPerFile) }, (_, i) => {
            const start = i * options.pagesPerFile + 1
            const end = Math.min((i + 1) * options.pagesPerFile, totalPages)
            return `${start}-${end}`
          })
        }
      case 'size':
        if (!sizeSplitPlan || sizeSplitPlan.file !== selectedFile || sizeSplitPlan.maxBytes !== options.maxFileSize * 1024 * 1024) {
          return { files: 0, ranges: [] }
        }
        return {
          files: sizeSplitPlan.parts.length,
          ranges: sizeSplitPlan.parts.map((part) => `${part.startPage}-${part.endPage}`)
        }
      case 'ranges':
        return {
          files: invalidRanges ? 0 : validCustomRanges.length,
          ranges: invalidRanges ? [] : validCustomRanges.map(({ startPage, endPage }) =>
            startPage === endPage ? String(startPage) : `${startPage}-${endPage}`
          )
        }
      default:
        return { files: 0, ranges: [] }
    }
  }

  const handleSplit = async () => {
    if (!selectedFile || invalidSplit) return

    setIsProcessing(true)
    const jobId = `split-${Date.now()}`

    addJob({
      id: jobId,
      type: 'split',
      name: 'Split PDF',
      status: 'running',
      progress: { current: 0, total: 100, message: 'Splitting PDF...' },
      startTime: Date.now(),
      cancellable: true,
      fileIds: [selectedFile.name]
    })
    
    try {
      const arrayBuffer = await selectedFile.arrayBuffer()
      const uint8Array = new Uint8Array(arrayBuffer)

      let outputs: SizeLimitedPdfPart[]
      if (options.mode === 'size') {
        const maxBytes = options.maxFileSize * 1024 * 1024
        const plan = sizeSplitPlan?.file === selectedFile && sizeSplitPlan.maxBytes === maxBytes
          ? sizeSplitPlan.parts
          : await splitPdfByMaxSize(uint8Array, totalPages, maxBytes)
        outputs = plan
      } else {
        const ranges = options.mode === 'pages'
          ? Array.from({ length: Math.ceil(totalPages / options.pagesPerFile) }, (_, index) => ({
              startPage: index * options.pagesPerFile + 1,
              endPage: Math.min((index + 1) * options.pagesPerFile, totalPages)
            }))
          : validCustomRanges

        if (ranges.length === 0) throw new Error('Add at least one valid page range.')
        outputs = await Promise.all(ranges.map(async (range) => ({
          ...range,
          data: await workerManager.extractPages(
            uint8Array,
            Array.from({ length: range.endPage - range.startPage + 1 }, (_, index) => range.startPage - 1 + index)
          )
        })))
      }

      for (let i = 0; i < outputs.length; i++) {
        const output = outputs[i]
        const rangeLabel = `${output.startPage}-${output.endPage}`
        const fileName = selectedFile.name.replace(/\.pdf$/i, `_part_${i + 1}_${rangeLabel}.pdf`)
        const blob = new Blob([new Uint8Array(output.data)], { type: 'application/pdf' })
        const outputPageCount = await workerManager.getPageCount(output.data)
        if (outputPageCount !== output.endPage - output.startPage + 1) {
          throw new Error(`Output ${i + 1} contains an unexpected number of pages.`)
        }

        addFile({
          id: `${jobId}-${i}`,
          name: fileName,
          size: blob.size,
          pageCount: outputPageCount,
          data: output.data,
          lastModified: Date.now()
        })

        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = fileName
        a.click()
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
      
      // Update job status
      updateJob(jobId, {
        status: 'completed',
        progress: { current: 100, total: 100, message: 'Split completed' },
        endTime: Date.now()
      })

    } catch (error) {
      console.error('Error splitting PDF:', error)
      updateJob(jobId, {
        status: 'failed',
        progress: { current: 0, total: 100, message: 'Split failed' },
        endTime: Date.now(),
        error: error instanceof Error ? error.message : 'Unknown error'
      })
    } finally {
      setIsProcessing(false)
    }
  }

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 bg-green-100 dark:bg-green-900 rounded-lg flex items-center justify-center">
            <Scissors className="w-5 h-5 text-green-600 dark:text-green-400" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Split PDF</h1>
            <p className="text-sm text-gray-600 dark:text-gray-400">Split PDF into multiple files</p>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-auto">
        <div className="max-w-6xl mx-auto p-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {/* File Upload & Options */}
            <div className="space-y-6">
              {/* File Upload */}
              <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
                <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-4">Select PDF File</h3>
                
                {!selectedFile ? (
                  <div
                    className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors ${
                      isDragOver
                        ? 'border-blue-400 bg-blue-50 dark:bg-blue-900/20'
                        : 'border-gray-300 dark:border-gray-600'
                    }`}
                    onDrop={handleDrop}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                  >
                    <Upload className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                    <p className="text-gray-600 dark:text-gray-400 mb-2">
                      Drop your PDF file here or{' '}
                      <button
                        onClick={() => fileInputRef.current?.click()}
                        className="text-blue-600 hover:text-blue-700 dark:text-blue-400"
                      >
                        browse
                      </button>
                    </p>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      Supports PDF files up to 100MB
                    </p>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf"
                      onChange={handleFileInput}
                      className="hidden"
                    />
                  </div>
                ) : (
                  <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4">
                    <div className="flex items-center space-x-3">
                      <div className="w-10 h-10 bg-red-100 dark:bg-red-900 rounded-lg flex items-center justify-center">
                        <Scissors className="w-5 h-5 text-red-600 dark:text-red-400" />
                      </div>
                      <div className="flex-1">
                        <p className="font-medium text-gray-900 dark:text-white">{selectedFile.name}</p>
                        <p className="text-sm text-gray-600 dark:text-gray-400">
                          {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB • {totalPages} pages
                        </p>
                      </div>
                      <button
                        aria-label="Remove selected PDF"
                        onClick={() => { setSelectedFile(null); setFileError(''); setTotalPages(0); setPreview(null) }}
                        className="text-gray-400 hover:text-red-600"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                )}
                {fileError && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{fileError}</p>}
              </div>

              {/* Split Options */}
              <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
                <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-4 flex items-center">
                  <Settings className="w-5 h-5 mr-2" />
                  Split Options
                </h3>
                
                <div className="space-y-6">
                  {/* Split Mode */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
                      Split Mode
                    </label>
                    <div className="space-y-3">
                      <label className="flex items-center">
                        <input
                          type="radio"
                          name="splitMode"
                          value="pages"
                          checked={options.mode === 'pages'}
                          onChange={(e) => setOptions({ ...options, mode: e.target.value as any })}
                          className="mr-3"
                        />
                        <div>
                          <span className="font-medium text-gray-900 dark:text-white">By Pages</span>
                          <p className="text-sm text-gray-500 dark:text-gray-400">Split every N pages into separate files</p>
                        </div>
                      </label>
                      
                      <label className="flex items-center">
                        <input
                          type="radio"
                          name="splitMode"
                          value="size"
                          checked={options.mode === 'size'}
                          onChange={(e) => setOptions({ ...options, mode: e.target.value as any })}
                          className="mr-3"
                        />
                        <div>
                          <span className="font-medium text-gray-900 dark:text-white">By File Size</span>
                          <p className="text-sm text-gray-500 dark:text-gray-400">Split to keep files under a maximum size</p>
                        </div>
                      </label>
                      
                      <label className="flex items-center">
                        <input
                          type="radio"
                          name="splitMode"
                          value="ranges"
                          checked={options.mode === 'ranges'}
                          onChange={(e) => setOptions({ ...options, mode: e.target.value as any })}
                          className="mr-3"
                        />
                        <div>
                          <span className="font-medium text-gray-900 dark:text-white">Custom Ranges</span>
                          <p className="text-sm text-gray-500 dark:text-gray-400">Define specific page ranges</p>
                        </div>
                      </label>
                    </div>
                  </div>

                  {/* Mode-specific options */}
                  {options.mode === 'pages' && (
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                        Pages per file
                      </label>
                      <input
                        type="number"
                        min="1"
                        max={totalPages || 100}
                        aria-label="Pages per file"
                        aria-invalid={!!totalPages && invalidPageCount}
                        value={options.pagesPerFile}
                        onChange={(e) => setOptions({ ...options, pagesPerFile: parseInt(e.target.value) || 1 })}
                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-green-500"
                      />
                      {!!totalPages && invalidPageCount && (
                        <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">Enter 1 to {totalPages} pages per file.</p>
                      )}
                    </div>
                  )}

                  {options.mode === 'size' && (
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                        Max file size (MB)
                      </label>
                      <input
                        type="number"
                        aria-label="Max file size (MB)"
                        min="1"
                        max="100"
                        value={options.maxFileSize}
                        onChange={(e) => setOptions({ ...options, maxFileSize: parseInt(e.target.value) || 10 })}
                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-green-500"
                      />
                    </div>
                  )}

                  {options.mode === 'ranges' && (
                    <div>
                      <div className="flex justify-between items-center mb-3">
                        <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
                          Page Ranges
                        </label>
                        <button
                          onClick={addCustomRange}
                          className="text-sm text-green-600 hover:text-green-700 flex items-center"
                        >
                          <Plus className="w-4 h-4 mr-1" />
                          Add Range
                        </button>
                      </div>
                      <div className="space-y-2">
                        {options.customRanges.map((range, index) => (
                          <div key={index} className="flex items-center space-x-2">
                            <input
                              type="text"
                              aria-label={`Page range ${index + 1}`}
                              aria-invalid={!!totalPages && customRanges[index] === null}
                              value={range}
                              onChange={(e) => updateCustomRange(index, e.target.value)}
                              placeholder="e.g., 1-5 or 10"
                              className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-green-500"
                            />
                            <button
                              aria-label={`Remove page range ${index + 1}`}
                              onClick={() => removeCustomRange(index)}
                              className="p-2 text-gray-400 hover:text-red-600"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
                        Enter a single page (1) or a range (1-3). Each entry creates one file.
                      </p>
                      {!!totalPages && invalidRanges && (
                        <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">
                          {customRanges.length ? `Use pages 1 through ${totalPages}, with the start before or equal to the end.` : 'Add at least one page range.'}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Preview & Actions */}
            <div className="space-y-6">
              {/* Preview */}
              <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
                <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-4 flex items-center">
                  <Eye className="w-5 h-5 mr-2" />
                  Split Preview
                </h3>
                
                <div className="space-y-4">
                  {/* Original Page Preview */}
                  {preview && (
                    <div>
                      <p className="text-sm text-gray-600 dark:text-gray-400 mb-2">Original file preview:</p>
                      <div className="flex justify-center">
                        <img 
                          src={preview} 
                          alt="PDF Preview" 
                          className="max-w-32 border border-gray-200 dark:border-gray-600 rounded"
                        />
                      </div>
                    </div>
                  )}

                  {/* Split Information */}
                  {totalPages > 0 && (
                    <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
                      <h4 className="font-medium text-gray-900 dark:text-white mb-2">Split Results</h4>
                      {(() => {
                        const splitInfo = calculateSplitInfo()
                        return (
                          <div>
                            <ul className="text-sm text-gray-600 dark:text-gray-400 space-y-1 mb-3">
                              <li>• Input pages: {totalPages}</li>
                              <li>• Output files: {isSizeAnalyzing ? 'Calculating...' : splitInfo.files}</li>
                              <li>• Split mode: {options.mode}</li>
                            </ul>
                            {sizeAnalysisError && options.mode === 'size' && (
                              <p role="alert" className="text-sm text-red-700 dark:text-red-300 mb-3">{sizeAnalysisError}</p>
                            )}
                            <div>
                              <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">File ranges:</p>
                              <div className="text-xs text-gray-500 dark:text-gray-400 space-y-1">
                                {splitInfo.ranges.map((range, index) => (
                                  <div key={index}>
                                    File {index + 1}: Pages {range}
                                    {options.mode === 'size' && sizeSplitPlan?.parts[index] && ` - ${(sizeSplitPlan.parts[index].data.byteLength / (1024 * 1024)).toFixed(2)} MB`}
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        )
                      })()}
                    </div>
                  )}
                </div>
              </div>

              {/* Process Button */}
              <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
                <button
                  onClick={handleSplit}
                  disabled={!selectedFile || invalidSplit || isProcessing || isSizeAnalyzing || (options.mode === 'size' && (!sizeSplitPlan || !!sizeAnalysisError))}
                  className="w-full bg-green-600 hover:bg-green-700 disabled:bg-gray-400 text-white font-medium py-3 px-4 rounded-md transition-colors flex items-center justify-center"
                >
                  {isProcessing ? (
                    <>
                      <RefreshCw className="w-5 h-5 mr-2 animate-spin" />
                      Splitting...
                    </>
                  ) : (
                    <>
                      <Download className="w-5 h-5 mr-2" />
                      Split PDF
                    </>
                  )}
                </button>

                {!selectedFile && (
                  <div className="mt-4 p-4 bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-700 rounded-md">
                    <div className="flex">
                      <AlertCircle className="w-5 h-5 text-yellow-400 mr-2 flex-shrink-0" />
                      <p className="text-sm text-yellow-700 dark:text-yellow-300">
                        Please select a PDF file to split.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default SplitTool
