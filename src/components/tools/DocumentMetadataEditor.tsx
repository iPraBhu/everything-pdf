import React, { useState, useRef } from 'react'
import { FileText, RefreshCw, AlertCircle, Info, Calendar, Tag, Save, Plus, Trash2, BookOpen } from 'lucide-react'
import { useAppStore } from '../../state/store'
import { useJobsStore } from '../../state/jobs'
import { workerManager } from '../../lib/workerManager'
import { PDFDocument, PDFName, PDFString, PDFHexString } from 'pdf-lib'

interface DocumentMetadata {
  title: string
  author: string
  subject: string
  keywords: string[]
  creator: string
  producer: string
  creationDate: Date | null
  modificationDate: Date | null
  language: string
  pdfInfo: {
    version: string
    pageCount: number
    fileSize: number
  }
}

interface MetadataTemplate {
  name: string
  description: string
  metadata: Partial<DocumentMetadata>
}

const METADATA_TEMPLATES: MetadataTemplate[] = [
  {
    name: 'Business Document',
    description: 'Professional business document template',
    metadata: {
      creator: 'Business Suite',
      language: 'en-US'
    }
  },
  {
    name: 'Academic Paper',
    description: 'Academic research paper template',
    metadata: {
      creator: 'Academic Publisher',
      language: 'en-US'
    }
  },
  {
    name: 'Legal Document',
    description: 'Legal document template',
    metadata: {
      creator: 'Legal Office',
      language: 'en-US'
    }
  },
  {
    name: 'Marketing Material',
    description: 'Marketing and promotional content',
    metadata: {
      creator: 'Marketing Department',
      language: 'en-US'
    }
  }
]

const LANGUAGE_OPTIONS = [
  { code: 'en-US', name: 'English (US)' },
  { code: 'en-GB', name: 'English (UK)' },
  { code: 'es-ES', name: 'Spanish' },
  { code: 'fr-FR', name: 'French' },
  { code: 'de-DE', name: 'German' },
  { code: 'it-IT', name: 'Italian' },
  { code: 'pt-BR', name: 'Portuguese (Brazil)' },
  { code: 'zh-CN', name: 'Chinese (Simplified)' },
  { code: 'ja-JP', name: 'Japanese' },
  { code: 'ko-KR', name: 'Korean' },
  { code: 'ar-SA', name: 'Arabic' },
  { code: 'ru-RU', name: 'Russian' }
]

const DocumentMetadataEditor: React.FC = () => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [currentMetadata, setCurrentMetadata] = useState<DocumentMetadata | null>(null)
  const [editedMetadata, setEditedMetadata] = useState<DocumentMetadata | null>(null)
  const [newKeyword, setNewKeyword] = useState('')
  const [selectedTemplate, setSelectedTemplate] = useState<string>('')
  const [updateModificationDate, setUpdateModificationDate] = useState(false)
  const [error, setError] = useState('')
  const [savedFileName, setSavedFileName] = useState('')
  const uploadRequest = useRef(0)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const { addFile } = useAppStore()
  const { addJob, updateJob } = useJobsStore()

  const handleFileSelect = async (file: File) => {
    if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
      setError('Choose a PDF file.')
      return
    }

    const request = ++uploadRequest.current
    setSelectedFile(file)
    setCurrentMetadata(null)
    setEditedMetadata(null)
    setSelectedTemplate('')
    setUpdateModificationDate(false)
    setSavedFileName('')
    setError('')
    setIsAnalyzing(true)

    try {
      const doc = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false })
      const language = doc.catalog.lookup(PDFName.of('Lang'))
      const catalogVersion = doc.catalog.lookup(PDFName.of('Version'))
      const version = catalogVersion instanceof PDFName
        ? catalogVersion.decodeText()
        : doc.context.header.toString().match(/^%PDF-([\d.]+)/)?.[1]
      const documentMetadata: DocumentMetadata = {
        title: doc.getTitle() ?? '',
        author: doc.getAuthor() ?? '',
        subject: doc.getSubject() ?? '',
        keywords: doc.getKeywords()?.split(',').map(keyword => keyword.trim()).filter(Boolean) ?? [],
        creator: doc.getCreator() ?? '',
        producer: doc.getProducer() ?? '',
        creationDate: doc.getCreationDate() ?? null,
        modificationDate: doc.getModificationDate() ?? null,
        language: language instanceof PDFString || language instanceof PDFHexString ? language.decodeText() : '',
        pdfInfo: {
          version: version ? `PDF ${version}` : 'Unknown',
          pageCount: doc.getPageCount(),
          fileSize: file.size
        }
      }
      if (request !== uploadRequest.current) return
      setCurrentMetadata(documentMetadata)
      setEditedMetadata(documentMetadata)
    } catch (error) {
      if (request !== uploadRequest.current) return
      console.error('Metadata analysis failed:', error)
      setError('Could not read document metadata. Choose a readable, unlocked PDF.')
    } finally {
      if (request === uploadRequest.current) setIsAnalyzing(false)
    }
  }

  const applyTemplate = (templateId: string) => {
    const template = METADATA_TEMPLATES.find(t => t.name === templateId)
    if (!template || !editedMetadata) return
    
    setEditedMetadata(prev => ({ ...prev!, ...template.metadata }))
    setSelectedTemplate(templateId)
  }

  const addKeyword = () => {
    if (!newKeyword.trim() || !editedMetadata) return
    
    const keyword = newKeyword.trim()
    if (!editedMetadata.keywords.includes(keyword)) {
      setEditedMetadata(prev => ({
        ...prev!,
        keywords: [...prev!.keywords, keyword]
      }))
    }
    setNewKeyword('')
  }

  const removeKeyword = (keyword: string) => {
    if (!editedMetadata) return
    
    setEditedMetadata(prev => ({
      ...prev!,
      keywords: prev!.keywords.filter(k => k !== keyword)
    }))
  }

  const handleSaveMetadata = async () => {
    if (!selectedFile || !currentMetadata || !editedMetadata) return
    
    setIsProcessing(true)
    setError('')
    setSavedFileName('')
    const jobId = Date.now().toString()
    
    try {
      addJob({
        id: jobId,
        type: 'metadata',
        name: 'Edit metadata for ' + selectedFile.name,
        status: 'processing',
        fileIds: [selectedFile.name],
        progress: 0,
        startTime: Date.now(),
        cancellable: true
      })

      const arrayBuffer = await selectedFile.arrayBuffer()
      const uint8Array = new Uint8Array(arrayBuffer)
      
      const changes: Record<string, string | string[] | Date> = {}
      for (const field of ['title', 'author', 'subject', 'creator', 'producer', 'language'] as const) {
        if (editedMetadata[field] !== currentMetadata[field]) changes[field] = editedMetadata[field]
      }
      if (JSON.stringify(currentMetadata.keywords) !== JSON.stringify(editedMetadata.keywords)) {
        changes.keywords = editedMetadata.keywords
      }
      if (updateModificationDate) changes.modificationDate = new Date()

      const result = await workerManager.submitJob({ type: 'metadata', file: uint8Array, metadata: changes })

      const outputFileName = generateMetadataFileName()
      const outputFile = new File([result], outputFileName, { type: 'application/pdf' })
      const pdfFile = {
        id: Date.now().toString(),
        name: outputFile.name,
        size: outputFile.size,
        type: outputFile.type,
        lastModified: outputFile.lastModified,
        file: outputFile,
        pageCount: currentMetadata.pdfInfo.pageCount,
        data: new Uint8Array(await outputFile.arrayBuffer())
      } as any
      addFile(pdfFile)
      const url = URL.createObjectURL(outputFile)
      const link = document.createElement('a')
      link.href = url
      link.download = outputFileName
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setSavedFileName(outputFileName)

      updateJob(jobId, { status: 'completed', progress: 100, endTime: Date.now() })
      
    } catch (error) {
      console.error('Metadata update failed:', error)
      setError(error instanceof Error ? error.message : 'Could not save document metadata.')
      updateJob(jobId, {
        status: 'failed',
        error: error instanceof Error ? error.message : 'Unknown error',
        endTime: Date.now()
      })
    } finally {
      setIsProcessing(false)
    }
  }

  const generateMetadataFileName = () => {
    const baseName = selectedFile?.name.replace(/\.pdf$/i, '') || 'document'
    return `${baseName}_metadata_updated.pdf`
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

  const formatDate = (date: Date | null): string => {
    if (!date) return 'Not set'
    return date.toLocaleDateString() + ' ' + date.toLocaleTimeString()
  }

  const formatFileSize = (bytes: number): string => {
    if (bytes === 0) return '0 B'
    const k = 1024
    const sizes = ['B', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i]
  }

  const hasChanges = updateModificationDate || JSON.stringify(currentMetadata) !== JSON.stringify(editedMetadata)

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Document Metadata Editor</h2>
      </div>

      {error && <p role="alert" className="mb-4 text-sm text-red-700 dark:text-red-300">{error}</p>}
      {savedFileName && <p role="status" className="mb-4 text-sm text-green-700 dark:text-green-300">Saved {savedFileName}</p>}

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
        <Info className="w-12 h-12 mx-auto mb-4 text-gray-400" />
        <h3 className="text-lg font-medium mb-2 text-gray-900 dark:text-gray-100">
          {selectedFile ? selectedFile.name : 'Select a PDF file to edit metadata'}
        </h3>
        <p className="text-gray-500 dark:text-gray-400 mb-4">
          {currentMetadata 
            ? `${currentMetadata.pdfInfo.pageCount} pages • ${formatFileSize(currentMetadata.pdfInfo.fileSize)}`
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

      {/* Current Metadata Overview */}
      {currentMetadata && (
        <div className="mb-6 p-4 bg-gradient-to-r from-blue-50 to-green-50 dark:from-blue-900 dark:to-green-900 rounded-lg border border-blue-200 dark:border-blue-700">
          <h3 className="text-lg font-medium mb-4 text-gray-900 dark:text-gray-100">Current Document Information</h3>
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="text-center p-3 bg-white dark:bg-gray-800 rounded">
              <div className="text-lg font-bold text-blue-600 dark:text-blue-400">
                {currentMetadata.pdfInfo.version}
              </div>
              <div className="text-sm text-gray-600 dark:text-gray-400">PDF Version</div>
            </div>
            
            <div className="text-center p-3 bg-white dark:bg-gray-800 rounded">
              <div className="text-lg font-bold text-green-600 dark:text-green-400">
                {currentMetadata.pdfInfo.pageCount}
              </div>
              <div className="text-sm text-gray-600 dark:text-gray-400">Pages</div>
            </div>
            
            <div className="text-center p-3 bg-white dark:bg-gray-800 rounded">
              <div className="text-lg font-bold text-yellow-600 dark:text-yellow-400">
                {currentMetadata.keywords.length}
              </div>
              <div className="text-sm text-gray-600 dark:text-gray-400">Keywords</div>
            </div>
          </div>
        </div>
      )}

      {editedMetadata && (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 mb-6">
          {/* Main Metadata Fields */}
          <div className="lg:col-span-2 space-y-6">
            {/* Basic Information */}
            <div className="p-4 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
              <h4 className="text-lg font-medium mb-4 text-gray-900 dark:text-gray-100 flex items-center gap-2">
                <BookOpen className="w-5 h-5" />
                Basic Information
              </h4>
              
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Title
                  </label>
                  <input
                    type="text"
                    aria-label="Title"
                    value={editedMetadata.title}
                    onChange={(e) => setEditedMetadata(prev => ({ ...prev!, title: e.target.value }))}
                    placeholder="Document title"
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                  />
                </div>
                
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Author
                  </label>
                  <input
                    type="text"
                    aria-label="Author"
                    value={editedMetadata.author}
                    onChange={(e) => setEditedMetadata(prev => ({ ...prev!, author: e.target.value }))}
                    placeholder="Document author"
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                  />
                </div>
                
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Subject
                  </label>
                  <textarea
                    aria-label="Subject"
                    value={editedMetadata.subject}
                    onChange={(e) => setEditedMetadata(prev => ({ ...prev!, subject: e.target.value }))}
                    placeholder="Document subject or description"
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                  />
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Creator
                    </label>
                    <input
                      type="text"
                      aria-label="Creator"
                      value={editedMetadata.creator}
                      onChange={(e) => setEditedMetadata(prev => ({ ...prev!, creator: e.target.value }))}
                      placeholder="Creating application"
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                    />
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Language
                    </label>
                    <select
                      aria-label="Language"
                      value={editedMetadata.language}
                      onChange={(e) => setEditedMetadata(prev => ({ ...prev!, language: e.target.value }))}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                    >
                      <option value="">Not set</option>
                      {editedMetadata.language && !LANGUAGE_OPTIONS.some(lang => lang.code === editedMetadata.language) && (
                        <option value={editedMetadata.language}>{editedMetadata.language}</option>
                      )}
                      {LANGUAGE_OPTIONS.map(lang => (
                        <option key={lang.code} value={lang.code}>{lang.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label htmlFor="metadata-producer" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Producer
                  </label>
                  <input
                    id="metadata-producer"
                    type="text"
                    value={editedMetadata.producer}
                    onChange={(e) => setEditedMetadata(prev => ({ ...prev!, producer: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                  />
                </div>
              </div>
            </div>

            {/* Keywords */}
            <div className="p-4 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
              <h4 className="text-lg font-medium mb-4 text-gray-900 dark:text-gray-100 flex items-center gap-2">
                <Tag className="w-5 h-5" />
                Keywords
              </h4>
              
              <div className="space-y-3">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newKeyword}
                    onChange={(e) => setNewKeyword(e.target.value)}
                    placeholder="Add keyword"
                    className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                    onKeyPress={(e) => e.key === 'Enter' && addKeyword()}
                  />
                  <button
                    onClick={addKeyword}
                    className="px-4 py-2 bg-green-600 text-white rounded hover:bg-green-700 transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
                
                <div className="flex flex-wrap gap-2">
                  {editedMetadata.keywords.map((keyword, index) => (
                    <span
                      key={index}
                      className="flex items-center gap-1 px-3 py-1 bg-blue-100 dark:bg-blue-800 text-blue-800 dark:text-blue-200 rounded-full text-sm"
                    >
                      {keyword}
                      <button
                        onClick={() => removeKeyword(keyword)}
                        className="text-blue-600 hover:text-blue-800 dark:text-blue-300 dark:hover:text-blue-100"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Dates */}
            <div className="p-4 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
              <h4 className="text-lg font-medium mb-4 text-gray-900 dark:text-gray-100 flex items-center gap-2">
                <Calendar className="w-5 h-5" />
                Document Dates
              </h4>
              
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                      Creation Date
                    </label>
                    <div className="text-sm text-gray-600 dark:text-gray-400 p-2 bg-gray-50 dark:bg-gray-700 rounded">
                      {formatDate(editedMetadata.creationDate)}
                    </div>
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                      Modification Date
                    </label>
                    <div className="text-sm text-gray-600 dark:text-gray-400 p-2 bg-gray-50 dark:bg-gray-700 rounded">
                      {formatDate(editedMetadata.modificationDate)}
                    </div>
                  </div>
                </div>
                
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={updateModificationDate}
                    onChange={(e) => setUpdateModificationDate(e.target.checked)}
                    className="rounded"
                  />
                  <span className="text-sm text-gray-700 dark:text-gray-300">
                    Update modification date when saving
                  </span>
                </label>
              </div>
            </div>
          </div>

          {/* Templates */}
          <div className="lg:col-span-2 space-y-6">
            {/* Templates */}
            <div className="p-4 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
              <h4 className="text-lg font-medium mb-4 text-gray-900 dark:text-gray-100 flex items-center gap-2">
                <FileText className="w-5 h-5" />
                Metadata Templates
              </h4>
              
              <div className="space-y-3">
                <select
                  value={selectedTemplate}
                  onChange={(e) => applyTemplate(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                >
                  <option value="">Select a template...</option>
                  {METADATA_TEMPLATES.map(template => (
                    <option key={template.name} value={template.name}>
                      {template.name}
                    </option>
                  ))}
                </select>
                
                {selectedTemplate && (
                  <div className="text-sm text-gray-600 dark:text-gray-400 p-3 bg-gray-50 dark:bg-gray-700 rounded">
                    {METADATA_TEMPLATES.find(t => t.name === selectedTemplate)?.description}
                  </div>
                )}
              </div>
            </div>

            <p className="text-sm text-gray-600 dark:text-gray-400">This editor changes standard document properties. Custom fields and embedded XMP metadata are not edited here.</p>
          </div>
        </div>
      )}

      {/* Action Buttons */}
      {editedMetadata && (
        <div>
          <button
            onClick={handleSaveMetadata}
            disabled={isProcessing || !hasChanges}
            className="bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed text-white font-medium py-3 px-6 rounded-lg transition-colors flex items-center justify-center gap-2"
          >
            {isProcessing ? (
              <RefreshCw className="w-5 h-5 animate-spin" />
            ) : (
              <Save className="w-5 h-5" />
            )}
            {isProcessing ? 'Saving...' : hasChanges ? 'Save & Download PDF' : 'No Changes'}
          </button>
          

        </div>
      )}

      {/* Change Indicator */}
      {hasChanges && !savedFileName && (
        <div className="mt-4 p-3 bg-yellow-50 dark:bg-yellow-900 border border-yellow-200 dark:border-yellow-700 rounded-lg">
          <div className="flex items-center gap-2 text-yellow-800 dark:text-yellow-200">
            <AlertCircle className="w-5 h-5" />
            <span className="font-medium">Unsaved changes detected</span>
            <span className="text-sm">•</span>
            <span className="text-sm">Save and download the PDF to apply changes</span>
          </div>
        </div>
      )}

      {/* Loading State */}
      {isAnalyzing && (
        <div className="p-4 bg-blue-50 dark:bg-blue-900 border border-blue-200 dark:border-blue-700 rounded-lg">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-5 h-5 animate-spin text-blue-600" />
            <span className="text-blue-800 dark:text-blue-200">
              Analyzing document metadata...
            </span>
          </div>
        </div>
      )}

      {!selectedFile && (
        <div className="p-4 bg-yellow-50 dark:bg-yellow-900 border border-yellow-200 dark:border-yellow-700 rounded-lg">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-yellow-600" />
            <span className="text-yellow-800 dark:text-yellow-200">
              Select a PDF file to view and edit its metadata properties.
            </span>
          </div>
        </div>
      )}
    </div>
  )
}

export default DocumentMetadataEditor
