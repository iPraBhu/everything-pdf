import { useToolFile } from '../ToolFilesContext'
import React, { useState, useRef } from 'react'
import { Upload, Scissors, RefreshCw, AlertCircle, Eye, FileText, Zap, Brain, Search } from 'lucide-react'
import { usePublishToolResult } from '../ToolResultsContext'
import { useJobsStore } from '../../state/jobs'
import { workerManager } from '../../lib/workerManager'
import { globalBatchProcessor } from '../../lib/batchProcessor'
import { splitPdfByMaxSize, type SizeLimitedPdfPart } from '../../lib/splitBySize'

interface SplitMethod {
  id: string
  name: string
  description: string
  icon: React.ReactNode
}

interface SplitOptions {
  method: string
  pages?: {
    ranges: string
    customRanges: Array<{ start: number; end: number }>
  }
  size?: {
    maxFileSize: number // in MB
    overlap: number // number of pages to overlap
  }
  content?: {
    detectChapters: boolean
    detectSections: boolean
    blankPageThreshold: number
    textDensityThreshold: number
  }
  bookmarks?: {
    splitByBookmarks: boolean
    bookmarkLevel: number
  }
  naming?: {
    pattern: string
    includePageNumbers: boolean
    customPrefix: string
  }
}

const SPLIT_METHODS: SplitMethod[] = [
  {
    id: 'pages',
    name: 'Page Ranges',
    description: 'Split by specific page ranges or intervals',
    icon: <FileText className="w-5 h-5" />
  },
  {
    id: 'size',
    name: 'File Size',
    description: 'Split to maintain maximum file sizes',
    icon: <Search className="w-5 h-5" />
  },
  {
    id: 'content',
    name: 'Heading-Based Split',
    description: 'Find chapter and numbered section headings in searchable text',
    icon: <Brain className="w-5 h-5" />
  },
  {
    id: 'bookmarks',
    name: 'Bookmark Structure',
    description: 'Split at resolved destinations in the PDF outline',
    icon: <Eye className="w-5 h-5" />
  }
]

const SmartSplitterTool: React.FC = () => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [previewData, setPreviewData] = useState<any>(null)
  const [splitOptions, setSplitOptions] = useState<SplitOptions>({
    method: 'pages',
    pages: {
      ranges: '',
      customRanges: []
    },
    size: {
      maxFileSize: 10,
      overlap: 0
    },
    content: {
      detectChapters: true,
      detectSections: false,
      blankPageThreshold: 90,
      textDensityThreshold: 5
    },
    bookmarks: {
      splitByBookmarks: true,
      bookmarkLevel: 1
    },
    naming: {
      pattern: '[filename]_part[number]',
      includePageNumbers: true,
      customPrefix: ''
    }
  })
  const [predictedSplits, setPredictedSplits] = useState<Array<{ start: number; end: number; reason: string }>>([])
  const [sizeSplitPlan, setSizeSplitPlan] = useState<{ file: File; maxBytes: number; parts: SizeLimitedPdfPart[] } | null>(null)
  const [isSizeAnalyzing, setIsSizeAnalyzing] = useState(false)
  const [sizeAnalysisError, setSizeAnalysisError] = useState('')
  
  const fileInputRef = useRef<HTMLInputElement>(null)
  const publishResult = usePublishToolResult()
  const { addJob, updateJob } = useJobsStore()

  const loadFile = async (file: File) => {
    if (file.type !== 'application/pdf') {
      alert('Please select a PDF file')
      return
    }

    setSelectedFile(file)
    
    try {
      // Analyze the PDF to get preview data
      const arrayBuffer = await file.arrayBuffer()
      const uint8Array = new Uint8Array(arrayBuffer)
      const { loadPDFDocument, getPDFInfo } = await import('../../lib/pdf')
      
      const doc = await loadPDFDocument(uint8Array)
      try {
      const info = await getPDFInfo(doc)
      const outlineBookmarks: Array<{ title: string; page: number; level: number }> = []

      const visitOutline = async (items: any[], level: number) => {
        for (const item of items) {
          if (item.dest) {
            const destination = typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest
            if (destination?.[0]) {
              const pageIndex = await doc.getPageIndex(destination[0])
              outlineBookmarks.push({ title: item.title || `Section ${outlineBookmarks.length + 1}`, page: pageIndex + 1, level })
            }
          }
          if (item.items?.length) await visitOutline(item.items, level + 1)
        }
      }

      try {
        const outline = await doc.getOutline()
        if (outline) await visitOutline(outline, 1)
      } catch (error) {
        console.warn('Unable to read PDF outline:', error)
      }

      const detectedChapters: Array<{ title: string; startPage: number }> = []
      const detectedSections: Array<{ title: string; startPage: number }> = []
      for (let pageNumber = 1; pageNumber <= info.pageCount; pageNumber++) {
        const page = await doc.getPage(pageNumber)
        const textContent = await page.getTextContent()
        const rows = new Map<number, string[]>()
        for (const item of textContent.items) {
          if (!('str' in item) || !item.str.trim()) continue
          const y = Math.round((item as any).transform?.[5] ?? 0)
          rows.set(y, [...(rows.get(y) || []), item.str.trim()])
        }
        const pageLines = [...rows.entries()]
          .sort((a, b) => b[0] - a[0])
          .map(([, values]) => values.join(' ').trim())
        const chapterLine = pageLines.find((line) => /^(chapter|part)\s+(\d+|[ivxlcdm]+)\b/i.test(line))
        if (chapterLine) detectedChapters.push({ title: chapterLine, startPage: pageNumber })
        const sectionLine = pageLines.find((line) => /^\d+(?:\.\d+)*\.?\s+\S/.test(line))
        if (sectionLine) detectedSections.push({ title: sectionLine, startPage: pageNumber })
      }

      const analysis = {
        textDensity: [],
        blankPages: [],
        bookmarks: outlineBookmarks,
        detectedChapters,
        detectedSections
      }
      
      setPreviewData({
        pageCount: info.pageCount,
        fileSize: file.size,
        hasBookmarks: analysis.bookmarks.length > 0,
        bookmarks: analysis.bookmarks || [],
        textDensity: analysis.textDensity || [],
        blankPages: analysis.blankPages || [],
        chapters: analysis.detectedChapters,
        detectedChapters: analysis.detectedChapters,
        detectedSections: analysis.detectedSections
      })

      // Generate smart split predictions
      generateSplitPredictions(analysis, info.pageCount)
      } finally {
        await doc.destroy()
      }
      
    } catch (error) {
      console.error('Error analyzing PDF:', error)
      setPreviewData({
        pageCount: 0,
        fileSize: file.size,
        hasBookmarks: false,
        bookmarks: [],
        textDensity: [],
        blankPages: [],
        chapters: [],
        detectedChapters: [],
        detectedSections: []
      })
    }
  }

  const handleFileSelect = useToolFile(loadFile)

  const generateSplitPredictions = (analysis: any, pageCount: number) => {
    const splits: Array<{ start: number; end: number; reason: string }> = []
    
    switch (splitOptions.method) {
      case 'content':
        const headings = [
          ...(splitOptions.content?.detectChapters ? analysis.detectedChapters || [] : []),
          ...(splitOptions.content?.detectSections ? analysis.detectedSections || [] : [])
        ].sort((a: any, b: any) => a.startPage - b.startPage)
        const uniqueHeadings = headings.filter((heading: any, index: number) =>
          index === 0 || heading.startPage !== headings[index - 1].startPage
        )
        if (uniqueHeadings.length > 0) {
          if (uniqueHeadings[0].startPage > 1) {
            splits.push({ start: 1, end: uniqueHeadings[0].startPage - 1, reason: 'Pages before the first heading' })
          }
          uniqueHeadings.forEach((heading: any, index: number) => {
            const nextHeading = uniqueHeadings[index + 1]
            splits.push({
              start: heading.startPage,
              end: nextHeading ? nextHeading.startPage - 1 : pageCount,
              reason: heading.title
            })
          })
        }
        break
        
      case 'bookmarks':
        const bookmarks = (analysis.bookmarks || [])
          .filter((bookmark: any) => bookmark.level === splitOptions.bookmarks?.bookmarkLevel)
          .sort((a: any, b: any) => a.page - b.page)
        const uniqueBookmarks = bookmarks.filter((bookmark: any, index: number) =>
          index === 0 || bookmark.page !== bookmarks[index - 1].page
        )
        if (uniqueBookmarks.length > 0) {
          if (uniqueBookmarks[0].page > 1) {
            splits.push({ start: 1, end: uniqueBookmarks[0].page - 1, reason: 'Pages before the first bookmark' })
          }
          uniqueBookmarks.forEach((bookmark: any, index: number) => {
            const nextBookmark = uniqueBookmarks[index + 1]
            splits.push({
              start: bookmark.page,
              end: nextBookmark ? nextBookmark.page - 1 : pageCount,
              reason: `Bookmark: ${bookmark.title}`
            })
          })
        }
        break
        
      case 'size':
        break
        
      case 'pages':
        // Parse custom ranges
        if (splitOptions.pages!.ranges) {
          const ranges = splitOptions.pages!.ranges.split(',').map(range => range.trim())
          ranges.forEach(range => {
            if (range.includes('-')) {
              const [start, end] = range.split('-').map(n => parseInt(n.trim()))
              if (start && end && start <= end && start >= 1 && end <= pageCount) {
                splits.push({
                  start,
                  end,
                  reason: `Custom range: ${range}`
                })
              }
            } else {
              const page = parseInt(range)
              if (page >= 1 && page <= pageCount) {
                splits.push({
                  start: page,
                  end: page,
                  reason: `Single page: ${page}`
                })
              }
            }
          })
        }
        break
    }
    
    setPredictedSplits(splits)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(false)
    
    const files = e.dataTransfer.files
    if (files.length > 0) {
      handleFileSelect(files[0])
    }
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
    if (e.target.files && e.target.files[0]) {
      handleFileSelect(e.target.files[0])
    }
  }

  const handleSplit = async () => {
    if (!selectedFile || predictedSplits.length === 0) return
    
    setIsProcessing(true)
    const jobId = Date.now().toString()
    
    try {
      addJob({
        id: jobId,
        type: 'split',
        name: 'Smart PDF Split',
        status: 'running' as const,
        fileIds: [selectedFile.name],
        progress: { current: 0, total: 100, message: 'Starting...' },
        startTime: Date.now(),
        cancellable: true
      })

      const arrayBuffer = await selectedFile.arrayBuffer()
      const uint8Array = new Uint8Array(arrayBuffer)
      
      let outputFiles: Uint8Array[]
      if (splitOptions.method === 'size') {
        const maxBytes = splitOptions.size!.maxFileSize * 1024 * 1024
        const plan = sizeSplitPlan?.file === selectedFile && sizeSplitPlan.maxBytes === maxBytes
          ? sizeSplitPlan.parts
          : await splitPdfByMaxSize(uint8Array, previewData.pageCount, maxBytes)
        outputFiles = plan.map((part) => part.data)
      } else {
        outputFiles = await Promise.all(predictedSplits.map((split) =>
          workerManager.extractPages(
            uint8Array,
            Array.from({ length: split.end - split.start + 1 }, (_, index) => split.start - 1 + index)
          )
        ))
      }

      for (let index = 0; index < outputFiles.length; index++) {
        const fileData = outputFiles[index]
        const split = predictedSplits[index]
        const fileName = generateFileName(selectedFile.name, index + 1, split)
        const pageCount = await workerManager.getPageCount(fileData)
        if (pageCount !== split.end - split.start + 1) {
          throw new Error(`Output ${index + 1} contains an unexpected number of pages.`)
        }
        publishResult({
          id: `smart-split-${jobId}-${index}`,
          name: fileName,
          size: fileData.byteLength,
          pageCount,
          data: fileData,
          lastModified: Date.now()
        })
        updateJob(jobId, { progress: { current: Math.round(((index + 1) / outputFiles.length) * 100), total: 100, message: 'Saving split files...' } })
      }
      
      updateJob(jobId, {
        status: 'completed',
        progress: { current: 100, total: 100, message: 'Completed' },
        endTime: Date.now(),
        result: {
          splitCount: outputFiles.length,
          totalSize: outputFiles.reduce((sum, file) => sum + file.byteLength, 0)
        }
      })
      
      setSelectedFile(null)
      setPreviewData(null)
      setPredictedSplits([])
      
    } catch (error) {
      console.error('Split failed:', error)
      updateJob(jobId, {
        status: 'failed',
        endTime: Date.now(),
        error: error instanceof Error ? error.message : 'Unknown error'
      })
    } finally {
      setIsProcessing(false)
    }
  }

  const addToBatch = () => {
    if (!selectedFile || predictedSplits.length === 0) return

    globalBatchProcessor.addOperation({
      type: 'split',
      files: [selectedFile],
      options: {
        splits: predictedSplits,
        namingPattern: splitOptions.naming
      },
      priority: 4,
      onComplete: async (result) => {
        for (let index = 0; index < result.files.length; index++) {
          const fileData: Uint8Array = result.files[index]
          const split = predictedSplits[index]
          const fileName = generateFileName(selectedFile.name, index + 1, split)
          const pageCount = await workerManager.getPageCount(fileData)
          publishResult({
            id: `smart-batch-${Date.now()}-${index}`,
            name: fileName,
            size: fileData.byteLength,
            pageCount,
            data: fileData,
            lastModified: Date.now()
          })
        }
      }
    })

    setSelectedFile(null)
    setPreviewData(null)
    setPredictedSplits([])
  }

  const generateFileName = (originalName: string, partNumber: number, split: any = null): string => {
    const baseName = originalName.replace('.pdf', '')
    const naming = splitOptions.naming || { pattern: '[filename]_part[number]', includePageNumbers: false, customPrefix: '' }
    let fileName = naming.pattern
      .replace('[filename]', baseName)
      .replace('[number]', partNumber.toString().padStart(2, '0'))
      .replace('[start]', split?.start?.toString() || '')
      .replace('[end]', split?.end?.toString() || '')
    
    if (naming.customPrefix) {
      fileName = naming.customPrefix + fileName
    }
    
    return fileName + '.pdf'
  }

  const formatFileSize = (bytes: number): string => {
    if (bytes === 0) return '0 B'
    const k = 1024
    const sizes = ['B', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i]
  }

  // Re-run predictions when options change
  React.useEffect(() => {
    if (!previewData || !selectedFile) {
      setPredictedSplits([])
      setSizeSplitPlan(null)
      setIsSizeAnalyzing(false)
      setSizeAnalysisError('')
      return
    }

    if (splitOptions.method === 'size') {
      let cancelled = false
      const maxBytes = splitOptions.size!.maxFileSize * 1024 * 1024
      setPredictedSplits([])
      setSizeSplitPlan(null)
      setIsSizeAnalyzing(true)
      setSizeAnalysisError('')

      void selectedFile.arrayBuffer()
        .then((buffer) => splitPdfByMaxSize(new Uint8Array(buffer), previewData.pageCount, maxBytes))
        .then((parts) => {
          if (cancelled) return
          setSizeSplitPlan({ file: selectedFile, maxBytes, parts })
          setPredictedSplits(parts.map((part) => ({
            start: part.startPage,
            end: part.endPage,
            reason: `Measured size: ${formatFileSize(part.data.byteLength)}`
          })))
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
    }

    setSizeSplitPlan(null)
    setIsSizeAnalyzing(false)
    setSizeAnalysisError('')
    generateSplitPredictions(previewData, previewData.pageCount)
  }, [splitOptions, previewData, selectedFile])

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Smart PDF Splitter</h2>
        {selectedFile && predictedSplits.length > 0 && (
          <button
            onClick={addToBatch}
            className="flex items-center gap-2 px-3 py-2 text-sm bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors"
          >
            <Zap className="w-4 h-4" />
            Add to Batch
          </button>
        )}
      </div>

      {/* File Upload */}
      <div
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        className={`mb-6 border-2 border-dashed rounded-lg p-8 text-center transition-colors ${
          isDragOver
            ? 'border-blue-400 bg-blue-50 dark:bg-blue-900'
            : 'border-gray-300 dark:border-gray-600'
        }`}
      >
        <Upload className="w-12 h-12 mx-auto mb-4 text-gray-400" />
        <h3 className="text-lg font-medium mb-2 text-gray-900 dark:text-gray-100">
          {selectedFile ? selectedFile.name : 'Select a PDF file to split'}
        </h3>
        <p className="text-gray-500 dark:text-gray-400 mb-4">
          {selectedFile 
            ? `${previewData?.pageCount || 0} pages • ${formatFileSize(selectedFile.size)}`
            : 'Drag and drop a PDF file here, or click to browse'
          }
        </p>
        <button
          onClick={() => fileInputRef.current?.click()}
          className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2 rounded-lg transition-colors"
        >
          {selectedFile ? 'Change File' : 'Select File'}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf"
          onChange={handleFileInput}
          className="hidden"
        />
      </div>

      {/* Split Method Selection */}
      {selectedFile && (
        <div className="mb-6">
          <h3 className="text-lg font-medium mb-4 text-gray-900 dark:text-gray-100">Split Method</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {SPLIT_METHODS.map((method) => (
              <button
                key={method.id}
                onClick={() => setSplitOptions(prev => ({ ...prev, method: method.id }))}
                className={`p-4 rounded-lg border-2 transition-colors text-left ${
                  splitOptions.method === method.id
                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-900'
                    : 'border-gray-200 dark:border-gray-600 hover:border-gray-300 dark:hover:border-gray-500'
                }`}
              >
                <div className="flex items-center gap-3 mb-2">
                  {method.icon}
                  <span className="font-medium text-gray-900 dark:text-gray-100">{method.name}</span>
                </div>
                <p className="text-sm text-gray-600 dark:text-gray-400">{method.description}</p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Split Options */}
      {selectedFile && (
        <div className="mb-6 p-4 bg-gray-50 dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
          <h3 className="text-lg font-semibold mb-4 text-gray-900 dark:text-gray-100">
            {SPLIT_METHODS.find(m => m.id === splitOptions.method)?.name} Options
          </h3>
          
          {splitOptions.method === 'pages' && (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Page Ranges (e.g., "1-5, 10-15, 20")
                </label>
                <input
                  type="text"
                  value={splitOptions.pages!.ranges}
                  onChange={(e) => setSplitOptions(prev => ({
                    ...prev,
                    pages: { ...prev.pages!, ranges: e.target.value }
                  }))}
                  placeholder="1-10, 15-25, 30"
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                />
              </div>
            </div>
          )}

          {splitOptions.method === 'size' && (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Maximum File Size (MB)
                </label>
                <input
                  type="number"
                  value={splitOptions.size!.maxFileSize}
                  onChange={(e) => setSplitOptions(prev => ({
                    ...prev,
                    size: { ...prev.size!, maxFileSize: parseFloat(e.target.value) }
                  }))}
                  min="1"
                  max="100"
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                />
              </div>
            </div>
          )}

          {splitOptions.method === 'content' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={splitOptions.content!.detectChapters}
                    onChange={(e) => setSplitOptions(prev => ({
                      ...prev,
                      content: { ...prev.content!, detectChapters: e.target.checked }
                    }))}
                    className="rounded"
                  />
                  <span className="text-sm text-gray-700 dark:text-gray-300">Detect chapters</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={splitOptions.content!.detectSections}
                    onChange={(e) => setSplitOptions(prev => ({
                      ...prev,
                      content: { ...prev.content!, detectSections: e.target.checked }
                    }))}
                    className="rounded"
                  />
                  <span className="text-sm text-gray-700 dark:text-gray-300">Detect sections</span>
                </label>
              </div>
            </div>
          )}

          {splitOptions.method === 'bookmarks' && (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Bookmark Level to Split On
                </label>
                <select
                  value={splitOptions.bookmarks!.bookmarkLevel}
                  onChange={(e) => setSplitOptions(prev => ({
                    ...prev,
                    bookmarks: { ...prev.bookmarks!, bookmarkLevel: parseInt(e.target.value) }
                  }))}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                >
                  <option value={1}>Level 1 (Main chapters)</option>
                  <option value={2}>Level 2 (Sub-sections)</option>
                  <option value={3}>Level 3 (Sub-sub-sections)</option>
                </select>
              </div>
              {previewData?.hasBookmarks && (
                <div className="p-3 bg-blue-50 dark:bg-blue-900 rounded">
                  <p className="text-sm text-blue-700 dark:text-blue-300">
                    ✓ This PDF has {previewData.bookmarks.length} bookmarks available
                  </p>
                </div>
              )}
              {!previewData?.hasBookmarks && (
                <div className="p-3 bg-yellow-50 dark:bg-yellow-900 rounded">
                  <p className="text-sm text-yellow-700 dark:text-yellow-300">
                    ⚠ This PDF doesn't have bookmarks. Consider using content analysis instead.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* File Naming Options */}
          <div className="mt-6 pt-4 border-t border-gray-200 dark:border-gray-600">
            <h4 className="font-medium text-gray-900 dark:text-gray-100 mb-3">File Naming</h4>
            <div className="space-y-3">
              <div>
                <label className="block text-sm text-gray-700 dark:text-gray-300 mb-1">
                  Naming Pattern
                </label>
                <input
                  type="text"
                  value={splitOptions.naming?.pattern || '[filename]_part[number]'}
                  onChange={(e) => setSplitOptions(prev => ({
                    ...prev,
                    naming: { 
                      pattern: e.target.value,
                      includePageNumbers: prev.naming?.includePageNumbers || false,
                      customPrefix: prev.naming?.customPrefix || ''
                    }
                  }))}
                  placeholder="[filename]_part[number]"
                  className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                />
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  Available: [filename], [number], [start], [end]
                </p>
              </div>
              <div>
                <label className="block text-sm text-gray-700 dark:text-gray-300 mb-1">
                  Custom Prefix
                </label>
                <input
                  type="text"
                  value={splitOptions.naming?.customPrefix || ''}
                  onChange={(e) => setSplitOptions(prev => ({
                    ...prev,
                    naming: { 
                      pattern: prev.naming?.pattern || '[filename]_part[number]',
                      includePageNumbers: prev.naming?.includePageNumbers || false,
                      customPrefix: e.target.value 
                    }
                  }))}
                  placeholder="Optional prefix"
                  className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Split Preview */}
      {selectedFile && isSizeAnalyzing && (
        <div role="status" className="mb-4 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800 dark:border-blue-800 dark:bg-blue-900/20 dark:text-blue-200">
          Measuring output files against the selected size limit...
        </div>
      )}

      {selectedFile && sizeAnalysisError && (
        <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-200">
          {sizeAnalysisError}
        </div>
      )}

      {selectedFile && predictedSplits.length > 0 && (
        <div className="mb-6">
          <h3 className="text-lg font-medium mb-4 text-gray-900 dark:text-gray-100">
            Split Preview ({predictedSplits.length} files)
          </h3>
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {predictedSplits.map((split, index) => (
              <div
                key={index}
                className="flex items-center justify-between p-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded"
              >
                <div>
                  <span className="font-medium text-gray-900 dark:text-gray-100">
                    {generateFileName(selectedFile.name, index + 1, split)}
                  </span>
                  <div className="text-sm text-gray-500 dark:text-gray-400">
                    Pages {split.start}-{split.end} • {split.reason}
                  </div>
                </div>
                <Eye className="w-4 h-4 text-gray-400" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Action Buttons */}
      {selectedFile && predictedSplits.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <button
            onClick={handleSplit}
            disabled={isProcessing || isSizeAnalyzing || !!sizeAnalysisError}
            className="bg-red-600 hover:bg-red-700 disabled:bg-gray-300 disabled:cursor-not-allowed text-white font-medium py-3 px-6 rounded-lg transition-colors flex items-center justify-center gap-2"
          >
            {isProcessing ? (
              <RefreshCw className="w-5 h-5 animate-spin" />
            ) : (
              <Scissors className="w-5 h-5" />
            )}
            {isProcessing ? 'Splitting...' : 'Split Now'}
          </button>
          
          <button
            onClick={addToBatch}
            disabled={isProcessing || isSizeAnalyzing || !!sizeAnalysisError}
            className="bg-purple-600 hover:bg-purple-700 disabled:bg-gray-300 disabled:cursor-not-allowed text-white font-medium py-3 px-6 rounded-lg transition-colors flex items-center justify-center gap-2"
          >
            <Zap className="w-5 h-5" />
            Add to Batch Queue
          </button>
        </div>
      )}

      {selectedFile && predictedSplits.length === 0 && !isSizeAnalyzing && !sizeAnalysisError && (
        <div className="p-4 bg-yellow-50 dark:bg-yellow-900 border border-yellow-200 dark:border-yellow-700 rounded-lg">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-yellow-600" />
            <span className="text-yellow-800 dark:text-yellow-200">
              No valid splits detected. Please check your options or try a different split method.
            </span>
          </div>
        </div>
      )}
    </div>
  )
}

export default SmartSplitterTool
