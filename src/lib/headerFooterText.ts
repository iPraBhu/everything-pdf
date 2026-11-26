import { format } from 'date-fns'

export type HeaderFooterMetadata = { author?: string; title?: string; subject?: string; creator?: string }

export function renderHeaderFooterText(template: string, context: HeaderFooterMetadata & {
  pageNumber: number
  totalPages: number
  filename: string
  dateFormat?: string
  timeFormat?: string
  now: Date
}) {
  const values: Record<string, string> = {
    page: String(context.pageNumber),
    pageNumber: String(context.pageNumber),
    total: String(context.totalPages),
    totalPages: String(context.totalPages),
    filename: context.filename,
    date: context.dateFormat ? format(context.now, context.dateFormat) : context.now.toLocaleDateString(),
    time: context.timeFormat ? format(context.now, context.timeFormat) : context.now.toLocaleTimeString(),
    author: context.author ?? '',
    title: context.title ?? '',
    subject: context.subject ?? '',
    creator: context.creator ?? ''
  }
  return template.replace(/\{(\w+)\}/g, (token, name: string) => Object.prototype.hasOwnProperty.call(values, name) ? values[name] : token)
}
