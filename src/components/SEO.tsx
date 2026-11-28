import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { getTool } from '../routes/Tools'

const siteName = 'Free Everything PDF'
const siteUrl = 'https://free-everything-pdf.prabhu-tools.com'
const defaultImage = `${siteUrl}/og-image.png`
const homeDescription = 'Merge, split, compress, and convert PDFs or run OCR for free. Everything PDF processes your files locally in your browser.'

interface SeoConfig {
  title: string
  description: string
  canonical?: string
  robots: string
  schema?: Record<string, unknown> | Array<Record<string, unknown>>
}

function upsertMeta(attribute: 'name' | 'property', value: string, content: string | undefined) {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${value}"]`)
  if (content === undefined) {
    element?.remove()
    return
  }
  if (!element) {
    element = document.createElement('meta')
    element.setAttribute(attribute, value)
    document.head.appendChild(element)
  }
  element.setAttribute('content', content)
}

function upsertLink(rel: string, href: string | undefined) {
  let element = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)
  if (href === undefined) {
    element?.remove()
    return
  }
  if (!element) {
    element = document.createElement('link')
    element.setAttribute('rel', rel)
    document.head.appendChild(element)
  }
  element.setAttribute('href', href)
}

function getSeoConfig(pathname: string, search: string): SeoConfig {
  pathname = pathname.replace(/\/+$/, '') || '/'
  if (pathname === '/tools' || pathname === '/editor') {
    const params = new URLSearchParams(search)
    const toolId = pathname === '/editor' ? 'organize-pages' : params.get('tool')

    if (toolId) {
      const tool = getTool(toolId)
      if (!tool?.component || tool.comingSoon) {
        return {
          title: `Tool unavailable | ${siteName}`,
          description: 'Browse the PDF tools catalog for available tools.',
          robots: 'noindex,follow'
        }
      }

      const canonical = `${siteUrl}/tools?${new URLSearchParams({ tool: tool.id })}`
      const description = `${tool.description} Work locally in your browser without uploading files.`
      return {
        title: `${tool.name} | ${siteName}`,
        description,
        canonical,
        robots: 'index,follow',
        schema: {
          '@context': 'https://schema.org',
          '@type': 'SoftwareApplication',
          name: tool.name,
          description,
          applicationCategory: 'BusinessApplication',
          operatingSystem: 'Web',
          offers: {
            '@type': 'Offer',
            price: '0',
            priceCurrency: 'USD'
          },
          url: canonical
        }
      }
    }

    return {
      title: `Browse Free PDF Tools | ${siteName}`,
      description: `${siteName} includes browser-based tools for merging, splitting, OCR, conversion, cropping, layout work, metadata editing, and PDF review.`,
      canonical: `${siteUrl}/tools`,
      robots: 'index,follow',
      schema: {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: `${siteName} Tool Catalog`,
        url: `${siteUrl}/tools`,
        description: `${siteName} includes browser-based tools for merging, splitting, OCR, conversion, cropping, layout work, metadata editing, and PDF review.`
      }
    }
  }

  if (pathname === '/help') {
    return {
      title: `PDF Tool Help & Guides | ${siteName}`,
      description: `Learn how to use ${siteName} for PDF viewing, editing, OCR, conversion, and layout work while keeping files local to your browser.`,
      canonical: `${siteUrl}/help`,
      robots: 'index,follow',
      schema: {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: `${siteName} Help`,
        url: `${siteUrl}/help`,
        description: `Learn how to use ${siteName} for PDF viewing, editing, OCR, conversion, and layout work while keeping files local to your browser.`
      }
    }
  }

  if (pathname !== '/') {
    return {
      title: `Page not found | ${siteName}`,
      description: 'Browse the site for PDF tools and guides.',
      robots: 'noindex,follow'
    }
  }

  return {
    title: `${siteName} | Free Online PDF Tools`,
    description: homeDescription,
    canonical: `${siteUrl}/`,
    robots: 'index,follow',
    schema: [
      {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: siteName,
        url: siteUrl,
        description: homeDescription
      },
      {
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: siteName,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD'
        },
        url: siteUrl,
        image: defaultImage,
        description: homeDescription
      }
    ]
  }
}

export function SEO() {
  const location = useLocation()

  useEffect(() => {
    const config = getSeoConfig(location.pathname, location.search)
    document.title = config.title
    upsertLink('canonical', config.canonical)

    upsertMeta('name', 'description', config.description)
    upsertMeta('name', 'robots', config.robots)
    upsertMeta('name', 'application-name', siteName)
    upsertMeta('name', 'apple-mobile-web-app-title', siteName)
    upsertMeta('property', 'og:type', 'website')
    upsertMeta('property', 'og:site_name', siteName)
    upsertMeta('property', 'og:title', config.title)
    upsertMeta('property', 'og:description', config.description)
    upsertMeta('property', 'og:url', config.canonical)
    upsertMeta('property', 'og:image', defaultImage)
    upsertMeta('property', 'og:image:alt', `${siteName} logo and brand card`)
    upsertMeta('name', 'twitter:card', 'summary_large_image')
    upsertMeta('name', 'twitter:title', config.title)
    upsertMeta('name', 'twitter:description', config.description)
    upsertMeta('name', 'twitter:image', defaultImage)
    upsertMeta('name', 'twitter:url', config.canonical)

    const existing = document.getElementById('route-seo-schema')
    if (existing) {
      existing.remove()
    }

    if (config.schema) {
      const script = document.createElement('script')
      script.id = 'route-seo-schema'
      script.type = 'application/ld+json'
      script.text = JSON.stringify(config.schema)
      document.head.appendChild(script)
    }
  }, [location.pathname, location.search])

  return null
}
