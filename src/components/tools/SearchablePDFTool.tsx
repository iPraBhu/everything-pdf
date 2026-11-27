import { useToolFile } from '../ToolFilesContext'
import React, { useState, useRef, useEffect } from 'react'
import { Upload, Download, RefreshCw, Search, FileText, Settings, Layers, Eye, EyeOff, Copy, CheckCircle2, AlertCircle } from 'lucide-react'
import { usePublishToolResult } from '../ToolResultsContext'
import { useJobsStore } from '../../state/jobs'
import { workerManager } from '../../lib/workerManager'

interface SearchableOptions {
  ocrLanguage: string[]
  ocrQuality: 'fast' | 'balanced' | 'best'

}

interface SearchableResult {
  pageNumber: number
  hasExistingText: boolean
  ocrConfidence: number
  textAdded: boolean
  searchableWords: number
  errors?: string[]
}

interface SearchInfo {
  totalWords: number
  searchableWords: number
  coverage: number
  avgConfidence: number
}

const SearchablePDFTool: React.FC = () => {
  const [selectedFile, setSelectedFile] = useState<any>(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const [exportMessage, setExportMessage] = useState('')
  const [exportError, setExportError] = useState('')
  const [isProcessing, setIsProcessing] = useState(false)
  const [results, setResults] = useState<SearchableResult[]>([])
  const [pageTextIndex, setPageTextIndex] = useState<Array<{ pageNumber: number; text: string }>>([])
  const [searchInfo, setSearchInfo] = useState<SearchInfo | null>(null)
  const [activeTab, setActiveTab] = useState<'settings' | 'preview' | 'progress' | 'results'>('settings')
  const [testQuery, setTestQuery] = useState('')
  const [previewPage, setPreviewPage] = useState(1)
  const [showTextLayer, setShowTextLayer] = useState(true)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const publishResult = usePublishToolResult()
  const { addJob, updateJob } = useJobsStore()

  const [options, setOptions] = useState<SearchableOptions>({
    ocrLanguage: ['eng'],
    ocrQuality: 'balanced'

  })

  const supportedLanguages = [
    { code: 'eng', name: 'English', popular: true },
    { code: 'spa', name: 'Spanish', popular: true },
    { code: 'fra', name: 'French', popular: true },
    { code: 'deu', name: 'German', popular: true },
    { code: 'ita', name: 'Italian', popular: true },
    { code: 'por', name: 'Portuguese', popular: true },
    { code: 'nld', name: 'Dutch', popular: false },
    { code: 'swe', name: 'Swedish', popular: false }
  ]

  const loadFile = async (file: File) => {
    if (file.type !== 'application/pdf') {
      alert('Please select a PDF file.')
      return
    }

    try {
      const arrayBuffer = await file.arrayBuffer()
      const uint8Array = new Uint8Array(arrayBuffer)
      
      // Get page count
      const pageCount = await workerManager.getPageCount(uint8Array)
      
      const fileData = {
        id: `upload-${Date.now()}`,
        name: file.name,
        size: file.size,
        type: file.type,
        lastModified: file.lastModified,
        file,
        pageCount,
        data: uint8Array
      }
      
      setSelectedFile(fileData)
      setResults([])
      setPageTextIndex([])
      setSearchInfo(null)
      console.log('PDF loaded:', fileData.name, `${pageCount} pages`)
    } catch (error) {
      console.error('Error loading PDF:', error)
      alert('Error loading PDF file. Please try again.')
    }
  }

  const handleFileSelect = useToolFile(loadFile)

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(true)
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(false)
    const files = e.dataTransfer.files
    if (files.length > 0) {
      handleFileSelect(files[0])
    }
  }

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      handleFileSelect(e.target.files[0])
    }
  }

  const handleLanguageToggle = (languageCode: string) => {
    setOptions(prev => ({
      ...prev,
      ocrLanguage: prev.ocrLanguage.includes(languageCode)
        ? prev.ocrLanguage.filter(l => l !== languageCode)
        : [...prev.ocrLanguage, languageCode]
    }))
  }

  const createSearchablePDF = async () => {
    if (!selectedFile) return

    setExportMessage('')
    setExportError('')
    setIsProcessing(true)
    setActiveTab('progress')
    const jobId = `searchable-pdf-${Date.now()}`
    
    try {
      addJob({
        id: jobId,
        type: 'searchable-pdf',
        name: `Create searchable PDF: ${selectedFile.name}`,
        status: 'processing',
        fileIds: [selectedFile.id],
        progress: 0,
        startTime: Date.now(),
        cancellable: true
      })

      const pageResults: SearchableResult[] = []
      let totalWords = 0
      let searchableWords = 0
      let totalConfidence = 0
      let processedPages = 0
      const indexedText: Array<{ pageNumber: number; text: string }> = []
      const { loadPDFDocument, extractPageText } = await import('../../lib/pdf')
      const pdfDocument = await loadPDFDocument(selectedFile.data)
      const pageCount = pdfDocument.numPages
      const scale = { fast: 1.5, balanced: 2, best: 3 }[options.ocrQuality]
      const pagesOcrData: any[] = new Array(pageCount).fill(null)

      try {
        // Process each page
        for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
          const pageNumber = pageIndex + 1
          updateJob(jobId, { progress: (pageNumber / pageCount) * 80 })

          try {
            const sourcePage = await pdfDocument.getPage(pageNumber)
            const existingText = await extractPageText(sourcePage)

            const hasExistingText = existingText.trim().length > 0
            let ocrConfidence = 100
            let indexedPageText = existingText
            let pageSearchableWords = 0
            if (hasExistingText) {
              pageSearchableWords = (existingText.match(/\b\w+\b/g) || []).length
            } else {
              const imageData = await workerManager.renderPageAsImage(selectedFile.data, pageIndex, { scale })
              const ocrResult = await workerManager.performOCR(imageData, {
                language: options.ocrLanguage.join('+')
              })
              pagesOcrData[pageIndex] = ocrResult
              ocrConfidence = ocrResult.confidence
              indexedPageText = ocrResult.text
              pageSearchableWords = (ocrResult.words || []).filter((word: any) => word.bbox).length
            }

            updateJob(jobId, { progress: (pageNumber / pageCount) * 85 })
            const pageWords = (indexedPageText.match(/\b\w+\b/g) || []).length
            indexedText.push({ pageNumber, text: indexedPageText })

            const result: SearchableResult = {
              pageNumber,
              hasExistingText,
              ocrConfidence: hasExistingText ? 100 : ocrConfidence,
              textAdded: !hasExistingText && pageSearchableWords > 0,
              searchableWords: hasExistingText ? pageWords : pageSearchableWords,
              errors: !hasExistingText && ocrConfidence < 70 ? [`Low confidence on page ${pageNumber}`] : undefined
            }

            pageResults.push(result)
            totalWords += pageWords
            searchableWords += result.searchableWords
            totalConfidence += result.ocrConfidence
            processedPages++
            
          } catch (ocrError) {
            console.error(`OCR error on page ${pageNumber}:`, ocrError)
            
            // Add error result
            const errorResult: SearchableResult = {
              pageNumber,
              hasExistingText: false,
              ocrConfidence: 0,
              textAdded: false,
              searchableWords: 0,
              errors: [`OCR failed: ${ocrError instanceof Error ? ocrError.message : 'Unknown error'}`]
            }
            
            pageResults.push(errorResult)
            processedPages++
          }

          // Small delay to prevent overwhelming the system
          await new Promise(resolve => setTimeout(resolve, 100))
        }
      } finally {
        await pdfDocument.destroy()
      }

      const failedPage = pageResults.find(result => result.errors?.some(error => error.startsWith('OCR failed:')))
      if (failedPage) {
        throw new Error(failedPage.errors?.[0] || `OCR failed on page ${failedPage.pageNumber}.`)
      }

      setResults(pageResults)
      setPageTextIndex(indexedText)

      // Calculate final statistics
      const finalSearchInfo: SearchInfo = {
        totalWords,
        searchableWords,
        coverage: totalWords > 0 ? (searchableWords / totalWords) * 100 : 0,
        avgConfidence: processedPages > 0 ? totalConfidence / processedPages : 0
      }

      setSearchInfo(finalSearchInfo)

      updateJob(jobId, { progress: 90 })

      if (!pageResults.some(result => result.textAdded)) {
        setExportMessage('No new text was added. The pages already have text or OCR found no text to add.')
        updateJob(jobId, { status: 'completed', progress: 100, endTime: Date.now() })
        setActiveTab('results')
        return
      }

      const searchablePdfData = await workerManager.addInvisibleText(selectedFile.data, pagesOcrData, scale)
      
      const outputFileName = selectedFile.name.replace(/\.pdf$/i, '_searchable.pdf')
      const searchablePdfBuffer = searchablePdfData.buffer.slice(
        searchablePdfData.byteOffset,
        searchablePdfData.byteOffset + searchablePdfData.byteLength
      ) as ArrayBuffer
      
      const searchablePdf = {
        id: `searchable-${Date.now()}`,
        name: outputFileName,
        size: searchablePdfData.byteLength,
        type: 'application/pdf',
        lastModified: Date.now(),
        file: new File([searchablePdfBuffer], outputFileName, { type: 'application/pdf' }),
        pageCount,
        data: searchablePdfData
      } as any
      
      publishResult(searchablePdf)

      updateJob(jobId, {
        status: 'completed',
        progress: 100,
        endTime: Date.now()
      })

      setActiveTab('results')
      console.log('Searchable PDF creation completed', { 
        pages: pageResults.length,
        searchInfo: finalSearchInfo,
        options 
      })

    } catch (error) {
      console.error('Error creating searchable PDF:', error)
      setSearchInfo(null)
      setExportError(error instanceof Error ? error.message : 'Unable to create a searchable PDF.')
      updateJob(jobId, {
        status: 'failed',
        error: error instanceof Error ? error.message : 'Unknown error',
        endTime: Date.now()
      })
    } finally {
      setIsProcessing(false)
    }
  }

  const testSearch = () => {
    if (!testQuery.trim() || pageTextIndex.length === 0) return
    
    const normalizedQuery = testQuery.trim().toLowerCase()
    const matchingPages = pageTextIndex.filter(page =>
      page.text.toLowerCase().includes(normalizedQuery)
    )
    
    if (matchingPages.length > 0) {
      alert(`Found "${testQuery}" on ${matchingPages.length} page(s): ${matchingPages.map(r => r.pageNumber).join(', ')}`)
    } else {
      alert(`No results found for "${testQuery}"`)
    }
  }

  const getStatusColor = (result: SearchableResult): string => {
    if (result.errors && result.errors.length > 0) return 'text-red-600 dark:text-red-400'
    if (result.ocrConfidence >= 90) return 'text-green-600 dark:text-green-400'
    if (result.ocrConfidence >= 75) return 'text-yellow-600 dark:text-yellow-400'
    return 'text-red-600 dark:text-red-400'
  }

  const getStatusBg = (result: SearchableResult): string => {
    if (result.errors && result.errors.length > 0) return 'bg-red-100 dark:bg-red-900/30'
    if (result.ocrConfidence >= 90) return 'bg-green-100 dark:bg-green-900/30'
    if (result.ocrConfidence >= 75) return 'bg-yellow-100 dark:bg-yellow-900/30'
    return 'bg-red-100 dark:bg-red-900/30'
  }

  const popularLanguages = supportedLanguages.filter(lang => lang.popular)
  const otherLanguages = supportedLanguages.filter(lang => !lang.popular)

  return (
    <div className="h-full flex flex-col">
      {exportError && <p role="alert" className="p-4 text-sm text-red-700 dark:text-red-300">{exportError}</p>}
      {exportMessage && <p role="status" className="p-4 text-sm">{exportMessage}</p>}
      {/* Header */}
      <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900 rounded-lg flex items-center justify-center">
              <Search className="w-6 h-6 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-gray-900 dark:text-gray-100">Make PDF Searchable</h1>
              <p className="text-sm text-gray-500 dark:text-gray-400">Add OCR text layer to enable search and accessibility</p>
            </div>
          </div>
          {selectedFile && (
            <button
              onClick={createSearchablePDF}
              disabled={isProcessing || options.ocrLanguage.length === 0}
              className="flex items-center px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {isProcessing ? (
                <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Layers className="w-4 h-4 mr-2" />
              )}
              {isProcessing ? 'Processing...' : 'Create Searchable PDF'}
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        {!selectedFile ? (
          /* File Upload */
          <div className="flex-1 p-6">
            <div
              className={`h-full border-2 border-dashed rounded-lg flex flex-col items-center justify-center transition-colors ${
                isDragOver
                  ? 'border-blue-400 bg-blue-50 dark:bg-blue-900/20'
                  : 'border-gray-300 dark:border-gray-600 hover:border-gray-400 dark:hover:border-gray-500'
              }`}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
            >
              <Upload className="w-16 h-16 text-gray-400 mb-4" />
              <div className="text-center">
                <label htmlFor="file-upload" className="cursor-pointer">
                  <span className="text-lg font-medium text-gray-900 dark:text-gray-100">
                    Drop your PDF here to make it searchable
                  </span>
                  <span className="block text-gray-500 dark:text-gray-400 mt-1">or click to browse</span>
                </label>
                <input
                  ref={fileInputRef}
                  id="file-upload"
                  name="file-upload"
                  type="file"
                  className="sr-only"
                  accept=".pdf,application/pdf"
                  onChange={handleFileInputChange}
                />
              </div>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-4">
                PDF files with scanned images or non-searchable text
              </p>
              <div className="mt-4 text-xs text-gray-400 text-center max-w-md">
                <p>This tool adds an invisible OCR text layer to your PDF, making it searchable while preserving the original appearance.</p>
                <p className="mt-2">Adds searchable text to scanned pages while preserving their visual content.</p>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Main Content */}
            <div className="flex-1 flex flex-col overflow-hidden">
              {/* Tabs */}
              <div className="border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
                <nav className="flex space-x-8 px-6">
                  {[
                    { id: 'settings', name: 'Settings', icon: Settings },
                    { id: 'preview', name: 'Preview', icon: Eye },
                    { id: 'progress', name: 'Progress', icon: RefreshCw, badge: isProcessing },
                    { id: 'results', name: 'Results', icon: CheckCircle2, badge: results.length > 0 }
                  ].map((tab) => {
                    const Icon = tab.icon
                    return (
                      <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id as any)}
                        aria-pressed={activeTab === tab.id}
                        className={`py-4 px-1 border-b-2 font-medium text-sm flex items-center ${
                          activeTab === tab.id
                            ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                            : 'border-transparent text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
                        }`}
                      >
                        <Icon className={`w-4 h-4 mr-2 ${tab.badge === true ? 'animate-spin' : ''}`} />
                        {tab.name}
                        {tab.badge === true && (
                          <span className="ml-2 w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
                        )}
                        {typeof tab.badge === 'boolean' && tab.badge === true && results.length > 0 && (
                          <span className="ml-2 px-2 py-1 text-xs bg-green-100 dark:bg-green-900 text-green-700 dark:text-green-300 rounded-full">
                            ✓
                          </span>
                        )}
                      </button>
                    )
                  })}
                </nav>
              </div>

              {/* Tab Content */}
              <div className="flex-1 overflow-auto p-6">
                {activeTab === 'settings' && (
                  <div className="max-w-4xl space-y-8">
                    {/* OCR Settings */}
                    <div>
                      <h3 className="text-lg font-medium text-gray-900 dark:text-gray-100 mb-4">
                        OCR Configuration
                      </h3>
                      
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div>
                          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            OCR Quality
                          </label>
                          <select
                            value={options.ocrQuality}
                            onChange={(e) => setOptions({ ...options, ocrQuality: e.target.value as any })}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700"
                          >
                            <option value="fast">Fast (Quick processing)</option>
                            <option value="balanced">Balanced (Good speed and accuracy)</option>
                            <option value="best">Higher resolution (slower)</option>
                          </select>
                        </div>

                      </div>
                    </div>

                    {/* Language Selection */}
                    <div>
                      <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
                        OCR Languages
                      </h4>
                      <p className="mb-3 text-sm text-gray-600 dark:text-gray-400">PDF text export supports the languages below. Use OCR Text Recognition for other scripts.</p>
                      <div className="space-y-4">
                        <div>
                          <h5 className="text-xs font-medium text-gray-600 dark:text-gray-400 mb-2">
                            Popular Languages
                          </h5>
                          <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                            {popularLanguages.map(language => (
                              <label
                                key={language.code}
                                className={`flex items-center p-2 border rounded cursor-pointer transition-colors ${
                                  options.ocrLanguage.includes(language.code)
                                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/30'
                                    : 'border-gray-300 dark:border-gray-600 hover:border-gray-400 dark:hover:border-gray-500'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={options.ocrLanguage.includes(language.code)}
                                  onChange={() => handleLanguageToggle(language.code)}
                                  className="mr-2"
                                />
                                <span className="text-xs">{language.name}</span>
                              </label>
                            ))}
                          </div>
                        </div>

                        <details className="group">
                          <summary className="text-xs font-medium text-gray-600 dark:text-gray-400 cursor-pointer group-open:mb-2">
                            Additional Languages ({otherLanguages.length})
                          </summary>
                          <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                            {otherLanguages.map(language => (
                              <label
                                key={language.code}
                                className={`flex items-center p-2 border rounded cursor-pointer transition-colors ${
                                  options.ocrLanguage.includes(language.code)
                                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/30'
                                    : 'border-gray-300 dark:border-gray-600 hover:border-gray-400 dark:hover:border-gray-500'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={options.ocrLanguage.includes(language.code)}
                                  onChange={() => handleLanguageToggle(language.code)}
                                  className="mr-2"
                                />
                                <span className="text-xs">{language.name}</span>
                              </label>
                            ))}
                          </div>
                        </details>
                      </div>
                    </div>

                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-100">
                      This version preserves the original page appearance and adds an invisible OCR text layer to scanned pages. Bookmark generation, PDF compression, and accessibility tagging are unavailable.
                    </div>
                  </div>
                )}

                {activeTab === 'preview' && (
                  <div className="space-y-4">
                    <div className="bg-blue-50 dark:bg-blue-900/20 rounded-lg p-4">
                      <h3 className="text-sm font-medium text-blue-900 dark:text-blue-100 mb-2">Preview Mode</h3>
                      <p className="text-sm text-blue-700 dark:text-blue-300">
                        Preview functionality will show how the searchable PDF will look and allow testing search functionality after processing.
                      </p>
                    </div>

                    <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
                      <h4 className="text-lg font-medium text-gray-900 dark:text-gray-100 mb-3">
                        Document Preview
                      </h4>
                      <div className="text-center py-8 text-gray-500 dark:text-gray-400">
                        <FileText className="w-12 h-12 mx-auto mb-3 opacity-50" />
                        <p>Preview will be available after OCR processing</p>
                        <p className="text-sm mt-1">The processed PDF will maintain original appearance with added searchability</p>
                      </div>
                    </div>

                    {/* Test Search */}
                    {results.length > 0 && (
                      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
                        <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
                          Test Search Functionality
                        </h4>
                        <div className="flex space-x-3">
                          <input
                            type="text"
                            value={testQuery}
                            onChange={(e) => setTestQuery(e.target.value)}
                            placeholder="Enter text to search..."
                            className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700"
                          />
                          <button
                            onClick={testSearch}
                            disabled={!testQuery.trim()}
                            className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <Search className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'progress' && (
                  <div className="space-y-4">
                    {!isProcessing && results.length === 0 ? (
                      <div className="text-center py-8 text-gray-500 dark:text-gray-400">
                        <RefreshCw className="w-12 h-12 mx-auto mb-3 opacity-50" />
                        <p>Processing will begin when you start the operation</p>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
                          <h3 className="text-lg font-medium text-gray-900 dark:text-gray-100 mb-3">
                            Processing Status
                          </h3>
                          {isProcessing ? (
                            <div className="space-y-3">
                              <div className="flex items-center space-x-3">
                                <RefreshCw className="w-5 h-5 animate-spin text-blue-600" />
                                <span className="text-sm text-gray-700 dark:text-gray-300">
                                  Processing pages...
                                </span>
                              </div>
                              <div className="text-xs text-gray-500 dark:text-gray-400">
                                This may take several minutes depending on document size and selected quality settings.
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center space-x-3">
                              <CheckCircle2 className="w-5 h-5 text-green-600" />
                              <span className="text-sm text-green-700 dark:text-green-300">
                                Processing completed successfully
                              </span>
                            </div>
                          )}
                        </div>

                        {results.length > 0 && (
                          <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
                            <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
                              Page Processing Results
                            </h4>
                            <div className="space-y-2 max-h-64 overflow-y-auto">
                              {results.map(result => (
                                <div
                                  key={result.pageNumber}
                                  className={`flex items-center justify-between p-2 rounded ${getStatusBg(result)}`}
                                >
                                  <div className="flex items-center space-x-3">
                                    <span className="text-sm font-medium">
                                      Page {result.pageNumber}
                                    </span>
                                    {result.errors ? (
                                      <AlertCircle className="w-4 h-4 text-red-500" />
                                    ) : (
                                      <CheckCircle2 className="w-4 h-4 text-green-500" />
                                    )}
                                  </div>
                                  <div className="text-xs text-gray-600 dark:text-gray-400">
                                    {result.hasExistingText ? 'Already searchable' : 'OCR applied'}
                                    {!result.hasExistingText && ` • ${result.ocrConfidence.toFixed(1)}% confidence`}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'results' && (
                  <div className="space-y-6">
                    {results.length === 0 ? (
                      <div className="text-center py-8 text-gray-500 dark:text-gray-400">
                        <CheckCircle2 className="w-12 h-12 mx-auto mb-3 opacity-50" />
                        <p>No results yet. Process a PDF to see results.</p>
                      </div>
                    ) : (
                      <>
                        {/* Results Summary */}
                        {searchInfo && (
                          <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
                            <h3 className="text-lg font-medium text-gray-900 dark:text-gray-100 mb-4">
                              Searchable PDF Summary
                            </h3>
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                              <div>
                                <div className="text-gray-500 dark:text-gray-400">Pages Processed</div>
                                <div className="text-xl font-semibold text-gray-900 dark:text-gray-100">
                                  {results.length}
                                </div>
                              </div>
                              <div>
                                <div className="text-gray-500 dark:text-gray-400">Search Coverage</div>
                                <div className="text-xl font-semibold text-green-600 dark:text-green-400">
                                  {searchInfo.coverage.toFixed(1)}%
                                </div>
                              </div>
                              <div>
                                <div className="text-gray-500 dark:text-gray-400">Searchable Words</div>
                                <div className="text-xl font-semibold text-gray-900 dark:text-gray-100">
                                  {searchInfo.searchableWords.toLocaleString()}
                                </div>
                              </div>
                              <div>
                                <div className="text-gray-500 dark:text-gray-400">Avg Confidence</div>
                                <div className={`text-xl font-semibold ${searchInfo.avgConfidence >= 90 ? 'text-green-600 dark:text-green-400' : searchInfo.avgConfidence >= 75 ? 'text-yellow-600 dark:text-yellow-400' : 'text-red-600 dark:text-red-400'}`}>
                                  {searchInfo.avgConfidence.toFixed(1)}%
                                </div>
                              </div>
                            </div>

                          </div>
                        )}

                        {/* Detailed Results */}
                        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
                          <div className="p-4 border-b border-gray-200 dark:border-gray-700">
                            <h4 className="font-medium text-gray-900 dark:text-gray-100">
                              Page-by-Page Results
                            </h4>
                          </div>
                          <div className="p-4">
                            <div className="space-y-3 max-h-96 overflow-y-auto">
                              {results.map(result => (
                                <div
                                  key={result.pageNumber}
                                  className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-700 rounded"
                                >
                                  <div className="flex items-center space-x-4">
                                    <div className="font-medium text-gray-900 dark:text-gray-100">
                                      Page {result.pageNumber}
                                    </div>
                                    <div className="flex items-center space-x-2">
                                      {result.hasExistingText ? (
                                        <span className="px-2 py-1 text-xs bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300 rounded">
                                          Already searchable
                                        </span>
                                      ) : (
                                        <span className="px-2 py-1 text-xs bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300 rounded">
                                          OCR applied
                                        </span>
                                      )}
                                      {result.errors && result.errors.length > 0 && (
                                        <span className="px-2 py-1 text-xs bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300 rounded">
                                          Issues detected
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  
                                  <div className="text-right text-sm">
                                    <div className={`font-medium ${getStatusColor(result)}`}>
                                      {result.ocrConfidence.toFixed(1)}% confidence
                                    </div>
                                    <div className="text-gray-500 dark:text-gray-400">
                                      {result.searchableWords} words
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* Test Search */}
                        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
                          <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
                            Test Search Functionality
                          </h4>
                          <div className="flex space-x-3">
                            <input
                              type="text"
                              value={testQuery}
                              onChange={(e) => setTestQuery(e.target.value)}
                              placeholder="Test search in the processed PDF..."
                              className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700"
                              onKeyPress={(e) => e.key === 'Enter' && testSearch()}
                            />
                            <button
                              onClick={testSearch}
                              disabled={!testQuery.trim()}
                              className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <Search className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Info Sidebar */}
            <div className="w-80 border-l border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 p-4 space-y-4">
              <div>
                <h3 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Document Info</h3>
                <div className="bg-white dark:bg-gray-800 rounded-lg p-3 text-sm">
                  <div className="space-y-1 text-gray-600 dark:text-gray-400">
                    <div><strong>File:</strong> {selectedFile.name}</div>
                    <div><strong>Size:</strong> {(selectedFile.size / 1024 / 1024).toFixed(1)} MB</div>
                    <div><strong>Pages:</strong> {selectedFile.pageCount}</div>
                    <div><strong>Languages:</strong> {options.ocrLanguage.join(', ') || 'None selected'}</div>
                  </div>
                </div>
              </div>

              {searchInfo && (
                <div>
                  <h3 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Processing Results</h3>
                  <div className="bg-white dark:bg-gray-800 rounded-lg p-3 text-sm">
                    <div className="space-y-1 text-gray-600 dark:text-gray-400">
                      <div><strong>Coverage:</strong> {searchInfo.coverage.toFixed(1)}%</div>
                      <div><strong>Words:</strong> {searchInfo.searchableWords.toLocaleString()}</div>
                      <div><strong>Quality:</strong> {searchInfo.avgConfidence.toFixed(1)}%</div>

                    </div>
                  </div>
                </div>
              )}

              <div>
                <h3 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Features</h3>
                <div className="bg-white dark:bg-gray-800 rounded-lg p-3 text-xs">
                  <ul className="space-y-1 text-gray-600 dark:text-gray-400">
                    <li>✓ OCR text layer overlay</li>
                    <li>✓ Original formatting preserved</li>
                    <li>✓ Multi-language support</li>
                    <li>✓ Accessibility improvements</li>
                    <li>✓ Search functionality</li>
                    <li>✓ Optional compression</li>
                  </ul>
                </div>
              </div>

              <div>
                <h3 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Quick Actions</h3>
                <div className="space-y-2">
                  <button
                    onClick={() => setActiveTab('settings')}
                    className="w-full flex items-center px-3 py-2 text-sm bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded hover:bg-gray-50 dark:hover:bg-gray-700"
                  >
                    <Settings className="w-4 h-4 mr-2" />
                    OCR Settings
                  </button>
                  {results.length > 0 && (
                    <button
                      onClick={() => setActiveTab('results')}
                      className="w-full flex items-center px-3 py-2 text-sm bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded hover:bg-gray-50 dark:hover:bg-gray-700"
                    >
                      <CheckCircle2 className="w-4 h-4 mr-2" />
                      View Results
                    </button>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export default SearchablePDFTool
