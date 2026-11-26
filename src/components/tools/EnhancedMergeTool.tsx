import React, { useState, useRef } from 'react'
import { Upload, Merge, RefreshCw, AlertCircle, X, ArrowUp, ArrowDown, Zap, FileText } from 'lucide-react'
import { useAppStore } from '../../state/store'
import { useJobsStore } from '../../state/jobs'
import { workerManager } from '../../lib/workerManager'
import { globalBatchProcessor } from '../../lib/batchProcessor'
import type { PDFFile } from '../../state/store'
import { downloadFile, formatFileSize, isValidPDFFile } from '../../lib/fileUtils'

interface FileWithPreview {
  file: File
  preview: string | null
  pageCount: number
  size: number
  metadata?: {
    title?: string
    author?: string
    subject?: string
  }
}

const EnhancedMergeTool: React.FC = () => {
  const [selectedFiles, setSelectedFiles] = useState<FileWithPreview[]>([])
  const [isDragOver, setIsDragOver] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [isLoadingFiles, setIsLoadingFiles] = useState(false)
  const [error, setError] = useState('')
  const [mergedResult, setMergedResult] = useState<PDFFile | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const { addFile } = useAppStore()
  const { addJob, updateJob } = useJobsStore()

  const handleFileSelect = async (files: FileList) => {
    if (isLoadingFiles || isProcessing) return
    setError('')
    setIsLoadingFiles(true)
    const candidates = Array.from(files)
    const accepted: FileWithPreview[] = []
    const rejected: string[] = []

    try {
      const { loadPDFDocument, getPageThumbnail, getPDFInfo } = await import('../../lib/pdf')
      for (const file of candidates) {
        if (!isValidPDFFile(file)) {
          rejected.push(file.name)
          continue
        }

        try {
          const doc = await loadPDFDocument(new Uint8Array(await file.arrayBuffer()))
          try {
            const info = await getPDFInfo(doc)
            if (!info.pageCount || info.permissions) throw new Error('PDF is empty or locked.')
            const thumbnail = await getPageThumbnail(await doc.getPage(1), 150).catch(() => null)
            accepted.push({ file, preview: thumbnail, pageCount: info.pageCount, size: file.size, metadata: info })
          } finally {
            await doc.destroy()
          }
        } catch {
          rejected.push(file.name)
        }
      }
      setSelectedFiles(previous => [...previous, ...accepted])
      if (rejected.length) setError(`Could not add ${rejected.join(', ')}. Choose readable, unlocked PDF files.`)
    } catch {
      setError('Could not open the selected files. Try again.')
    } finally {
      setIsLoadingFiles(false)
    }
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(false)
    
    const droppedFiles = e.dataTransfer.files
    handleFileSelect(droppedFiles)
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
    if (e.target.files) {
      void handleFileSelect(e.target.files)
      e.target.value = ''
    }
  }

  const removeFile = (index: number) => {
    setSelectedFiles(prev => prev.filter((_, i) => i !== index))
  }

  const moveFile = (index: number, direction: 'up' | 'down') => {
    if ((direction === 'up' && index === 0) || (direction === 'down' && index === selectedFiles.length - 1)) {
      return
    }
    
    const newIndex = direction === 'up' ? index - 1 : index + 1
    
    setSelectedFiles(prev => {
      const newFiles = [...prev]
      const temp = newFiles[index]
      newFiles[index] = newFiles[newIndex]
      newFiles[newIndex] = temp
      return newFiles
    })
  }

  const saveMergeResult = async (data: Uint8Array, jobId: string) => {
    const pageCount = await workerManager.getPageCount(data)
    const result: PDFFile = {
      id: `${jobId}-output`, name: 'merged.pdf', data, size: data.byteLength, pageCount, lastModified: Date.now()
    }
    addFile(result)
    setMergedResult(result)
    updateJob(jobId, {
      status: 'completed', progress: { current: 100, total: 100, message: 'Completed' }, endTime: Date.now()
    })
    return result
  }

  const handleMerge = async (batch: boolean) => {
    if (selectedFiles.length < 2 || isProcessing || isLoadingFiles) return
    setError('')
    const files = selectedFiles.map(entry => entry.file)
    const jobId = `merge-${Date.now()}`
    addJob({
      id: jobId, type: 'merge', name: 'Merge PDFs', status: 'running',
      fileIds: files.map(file => file.name), cancellable: false,
      progress: { current: 0, total: 100, message: batch ? 'Queued for merge' : 'Merging PDFs' }, startTime: Date.now()
    })

    const failMerge = (error: unknown) => {
      const message = error instanceof Error ? error.message : 'Could not merge the selected PDFs.'
      setError(message)
      updateJob(jobId, { status: 'failed', endTime: Date.now(), error: message })
    }

    if (batch) {
      globalBatchProcessor.addOperation({
        type: 'merge', files, priority: 5, options: {},
        onComplete: data => { void saveMergeResult(data, jobId).catch(failMerge) },
        onError: failMerge
      })
      setSelectedFiles([])
      return
    }

    setIsProcessing(true)
    try {
      const inputs = await Promise.all(files.map(async file => new Uint8Array(await file.arrayBuffer())))
      const data = await workerManager.mergePDFs(inputs)
      const result = await saveMergeResult(data, jobId)
      downloadFile(result.data, result.name, 'application/pdf')
      setSelectedFiles([])
    } catch (error) {
      failMerge(error)
    } finally {
      setIsProcessing(false)
    }
  }

  return (
    <div className="p-6">
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Merge PDFs</h2>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
          Combine the pages from two or more PDF files in the order shown.
        </p>
      </div>
      {error && <p role="alert" className="mb-4 text-sm text-red-700 dark:text-red-300">{error}</p>}
      {isLoadingFiles && <p role="status" className="mb-4 text-sm text-gray-600 dark:text-gray-400">Reading selected PDFs...</p>}

      {/* File Drop Zone */}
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
          Add PDF files to merge
        </h3>
        <p className="text-gray-500 dark:text-gray-400 mb-4">
          Drag and drop PDF files here, or click to browse
        </p>
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={isLoadingFiles || isProcessing}
          className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2 rounded-lg transition-colors"
        >
          Select Files
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf"
          onChange={handleFileInput}
          className="hidden"
        />
      </div>

      {/* Selected Files */}
      {selectedFiles.length > 0 && (
        <div className="mb-6">
          <h3 className="text-lg font-medium mb-3 text-gray-900 dark:text-gray-100">
            Selected Files ({selectedFiles.length})
          </h3>
          <div className="space-y-3">
            {selectedFiles.map((file, index) => (
              <div
                key={index}
                className="flex items-center p-4 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg"
              >
                {file.preview && (
                  <img
                    src={file.preview}
                    alt=""
                    className="w-16 h-20 object-cover border border-gray-200 dark:border-gray-600 rounded"
                  />
                )}
                
                <div className="flex-1 ml-4">
                  <h3 className="font-medium text-gray-900 dark:text-gray-100">{file.file.name}</h3>
                  <div className="text-sm text-gray-500 dark:text-gray-400 space-y-1">
                    <p>
                      {file.pageCount} pages - {formatFileSize(file.size)}
                    </p>
                    {file.metadata?.author && (
                      <p className="flex items-center gap-1">
                        <FileText className="w-3 h-3" />
                        Author: {file.metadata.author}
                      </p>
                    )}
                    {file.metadata?.subject && (
                      <p className="text-xs">{file.metadata.subject}</p>
                    )}
                  </div>
                </div>
                
                <div className="flex items-center gap-2">
                  <button
                    aria-label={`Move ${file.file.name} up`}
                    onClick={() => moveFile(index, 'up')}
                    disabled={isProcessing || index === 0}
                    className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 disabled:opacity-50"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    aria-label={`Move ${file.file.name} down`}
                    onClick={() => moveFile(index, 'down')}
                    disabled={isProcessing || index === selectedFiles.length - 1}
                    className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 disabled:opacity-50"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    aria-label={`Remove ${file.file.name}`}
                    onClick={() => removeFile(index)}
                    disabled={isProcessing}
                    className="p-2 text-red-500 hover:text-red-700"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Action Buttons */}
      {selectedFiles.length >= 2 && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <button
              onClick={() => handleMerge(false)}
              disabled={isLoadingFiles || isProcessing}
              className="bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed text-white font-medium py-3 px-6 rounded-lg transition-colors flex items-center justify-center gap-2"
            >
              {isProcessing ? (
                <RefreshCw className="w-5 h-5 animate-spin" />
              ) : (
                <Merge className="w-5 h-5" />
              )}
              {isProcessing ? 'Merging...' : 'Merge & Download'}
            </button>
            
            <button
              onClick={() => handleMerge(true)}
              disabled={isLoadingFiles || isProcessing}
              className="bg-purple-600 hover:bg-purple-700 disabled:bg-gray-300 disabled:cursor-not-allowed text-white font-medium py-3 px-6 rounded-lg transition-colors flex items-center justify-center gap-2"
            >
              <Zap className="w-5 h-5" />
              Add to Batch Queue
            </button>
          </div>

        </>
      )}

      {mergedResult && (
        <div className="mt-4 p-4 bg-green-50 dark:bg-green-900 rounded-lg border border-green-200 dark:border-green-700">
          <p role="status" className="text-green-800 dark:text-green-200">
            Saved {mergedResult.name} ({mergedResult.pageCount} pages, {formatFileSize(mergedResult.size)}).
          </p>
          <button
            type="button"
            onClick={() => downloadFile(mergedResult.data, mergedResult.name, 'application/pdf')}
            className="mt-2 text-sm underline text-green-800 dark:text-green-200"
          >
            Download merged PDF
          </button>
        </div>
      )}

      {selectedFiles.length > 0 && selectedFiles.length < 2 && (
        <div className="p-4 bg-yellow-50 dark:bg-yellow-900 border border-yellow-200 dark:border-yellow-700 rounded-lg">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-yellow-600" />
            <span className="text-yellow-800 dark:text-yellow-200">
              Add at least 2 PDF files to merge them together.
            </span>
          </div>
        </div>
      )}
    </div>
  )
}

export default EnhancedMergeTool
