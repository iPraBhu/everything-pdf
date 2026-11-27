import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { chromium, devices, webkit } from 'playwright-core'
import { PDFDocument, PDFName, PDFString } from 'pdf-lib'

const host = '127.0.0.1'
const preferredPort = Number(process.env.TOOL_TEST_PORT || 4173)
const shouldBuild = process.argv.includes('--build')
const distShellPath = 'dist/tool-test-shell.html'

function getNpmInvocation(args) {
  if (process.platform === 'win32') {
    return {
      command: 'cmd.exe',
      args: ['/d', '/s', '/c', ['npm', ...args].join(' ')]
    }
  }

  return {
    command: 'npm',
    args
  }
}

function getBrowserPath() {
  if (process.env.TOOL_TEST_BROWSER_PATH) {
    return process.env.TOOL_TEST_BROWSER_PATH
  }

  if (process.platform === 'win32') {
    return 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  }

  return undefined
}

function getBaseUrl(port) {
  return `http://${host}:${port}`
}

function getShellUrl(port) {
  return `${getBaseUrl(port)}/tests/tool-test-shell.html`
}

function runCommand(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: process.cwd(),
      env: {
        ...process.env,
        TOOL_TEST_MODE: '1'
      },
      stdio: 'inherit',
      shell: false
    })

    child.on('exit', (code) => {
      if (code === 0) {
        resolve()
        return
      }

      reject(new Error(`${command} ${args.join(' ')} exited with code ${code}`))
    })
  })
}

async function waitForServer(url, timeoutMs = 60_000) {
  const startedAt = Date.now()

  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await fetch(url, { redirect: 'manual' })
      if (response.ok) {
        return
      }
    } catch {}

    await new Promise((resolve) => setTimeout(resolve, 500))
  }

  throw new Error(`Timed out waiting for dev server at ${url}`)
}

function isPortAvailable(port) {
  return new Promise((resolve) => {
    const server = createServer()

    server.once('error', () => resolve(false))
    server.once('listening', () => {
      server.close(() => resolve(true))
    })

    server.listen(port, host)
  })
}

async function choosePort(startPort) {
  let port = startPort

  while (!(await isPortAvailable(port))) {
    port += 1
  }

  return port
}

function startViteServer(port) {
  const viteCliPath = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url))
  const child = spawn(process.execPath, [viteCliPath, 'preview', '--host', host, '--port', String(port), '--strictPort'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      TOOL_TEST_MODE: '1'
    },
    stdio: 'inherit',
    shell: false
  })

  return child
}

function printSummary(summary) {
  console.log('')
  console.log(`Tool tests: ${summary.passed}/${summary.total} passed, ${summary.failed} failed`)

  for (const result of summary.results) {
    const prefix = result.status === 'passed' ? 'PASS' : 'FAIL'
    console.log(`${prefix} ${result.id} (${result.durationMs}ms) - ${result.details}`)
  }
}

async function checkSplitUploadAndDownload(browser, port) {
  const page = await browser.newPage()
  page.setDefaultTimeout(15_000)
  try {
    await page.goto(`${getBaseUrl(port)}/tools?tool=split`)
    const upload = page.locator('input[type="file"]')
    await upload.setInputFiles({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('invalid') })
    await page.getByRole('alert').filter({ hasText: 'Could not open this PDF' }).waitFor()
    await page.getByRole('button', { name: 'Remove selected PDF' }).click()

    const source = await PDFDocument.create()
    source.addPage([200, 300])
    source.addPage([300, 400])
    source.addPage([400, 500])
    await upload.setInputFiles({ name: 'source.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source.save()) })
    await page.getByText(/3 pages/).first().waitFor()
    await page.getByRole('radio', { name: /Custom Ranges/ }).check()
    const range = page.getByRole('textbox', { name: 'Page range 1' })
    const split = page.getByRole('button', { name: 'Split PDF', exact: true })
    await range.fill('3-1')
    await page.getByRole('alert').filter({ hasText: /Use pages 1 through 3/ }).waitFor()
    assert(await split.isDisabled(), 'Invalid page ranges must block export.')
    await range.fill('2-3')
    await page.getByText('File 1: Pages 2-3').waitFor()
    const [download] = await Promise.all([page.waitForEvent('download'), split.click()])
    const output = await PDFDocument.load(readFileSync(await download.path()))
    assert.deepEqual(output.getPages().map(pdfPage => pdfPage.getWidth()), [300, 400])
    console.log('PASS split UI - Recovered from an unreadable upload, rejected an invalid range, and downloaded pages 2-3.')
  } finally {
    await page.close()
  }
}

async function checkAdvancedExtractionPreview(browser, port) {
  const page = await browser.newPage()
  page.setDefaultTimeout(15_000)
  try {
    const source = await PDFDocument.create()
    const pages = Array.from({ length: 6 }, () => source.addPage())
    pages.forEach((pdfPage, index) => {
      if (index !== 3) pdfPage.drawText(index === 2 ? 'Chapter 2' : 'Body text', { x: 40, y: 600 })
    })
    const outlines = source.context.obj({ Type: 'Outlines', Count: 1 })
    const root = source.context.register(outlines)
    const bookmark = source.context.register(source.context.obj({
      Title: PDFString.of('Opening bookmark'), Parent: root, Dest: [pages[0].ref, 'Fit']
    }))
    outlines.set(PDFName.of('First'), bookmark)
    outlines.set(PDFName.of('Last'), bookmark)
    source.catalog.set(PDFName.of('Outlines'), root)

    await page.goto(`${getBaseUrl(port)}/tools?tool=advanced-extract`)
    await page.locator('input[type="file"]').setInputFiles({
      name: 'sections.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source.save())
    })
    await page.getByRole('checkbox', { name: 'Use blank pages as separators' }).check()
    await page.getByText('Extraction Preview (3 sections)').waitFor()
    const preview = page.getByRole('table').filter({ hasText: 'Opening bookmark' })
    await preview.getByText('Chapter 2', { exact: true }).waitFor()
    await preview.getByText('After blank page 4', { exact: true }).waitFor()
    console.log('PASS advanced extraction UI - Combined bookmark, chapter, and blank-page separators.')
  } finally {
    await page.close()
  }
}

async function checkEditorUploadAndPageEdits(browser, port) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(15_000)
  try {
    const source = await PDFDocument.create()
    source.addPage([200, 300])
    source.addPage([300, 400])
    source.addPage([400, 500])
    await page.goto(`${getBaseUrl(port)}/editor`, { waitUntil: 'domcontentloaded' })
    await page.locator('input[aria-label="Upload PDF files"]').setInputFiles([
      { name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('invalid') },
      { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a PDF') },
      { name: 'source.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source.save()) }
    ])
    await page.getByText('broken.pdf: This PDF could not be opened. Try a readable copy.').waitFor()
    await page.getByText('notes.txt: Choose a PDF file.').waitFor()
    await page.getByRole('button', { name: /source\.pdf.*3 pages/ }).waitFor()
    await page.locator('canvas[width="200"]').waitFor()

    await page.getByRole('button', { name: 'Pages', exact: true }).click()
    await page.getByRole('button', { name: 'Select page 2', exact: true }).click()
    await page.getByRole('button', { name: 'Move up', exact: true }).click()
    await page.locator('canvas[width="300"]').waitFor()
    await page.getByRole('button', { name: 'Select page 1', exact: true }).click()
    await page.getByRole('button', { name: 'Duplicate', exact: true }).click()
    await page.getByRole('button', { name: 'Select page 4', exact: true }).click()
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await page.getByRole('button', { name: 'Select page 4', exact: true }).waitFor({ state: 'detached' })
    await page.locator('canvas[width="300"]').waitFor()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download', exact: true }).click()
    ])
    const edited = await PDFDocument.load(readFileSync(await download.path()))
    assert.deepEqual(edited.getPages().map(pdfPage => pdfPage.getWidth()), [300, 300, 200])
    console.log('PASS editor UI - Reported rejected files, rendered the valid PDF, and downloaded reordered, duplicated, and deleted pages.')
  } finally {
    await page.close()
  }
}

async function checkGrayscaleRange(browser, port) {
  const page = await browser.newPage()
  page.setDefaultTimeout(15_000)
  try {
    const source = await PDFDocument.create()
    source.addPage().drawText('Converted page')
    source.addPage().drawText('Preserved page')
    await page.goto(`${getBaseUrl(port)}/tools?tool=grayscale`)
    await page.locator('input[type="file"]').setInputFiles({
      name: 'grayscale.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source.save())
    })
    await page.getByRole('button', { name: 'Pages', exact: true }).click()
    await page.getByRole('radio', { name: 'Odd pages only' }).check()
    await page.getByRole('button', { name: 'Convert to Grayscale', exact: true }).click()
    const [download] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('button', { name: 'Download PDF' }).click()
    ])
    const pdf = await PDFDocument.load(readFileSync(await download.path()))
    const [converted, preserved] = pdf.getPages()
    assert.equal(pdf.getPageCount(), 2)
    assert.equal(converted.node.Resources().has(PDFName.of('XObject')), true, 'Expected converted page to contain a grayscale image.')
    assert.ok(preserved.node.Resources().lookup(PDFName.of('Font')), 'Expected excluded page to still have font resources.')
    console.log('PASS grayscale UI - Downloaded a PDF that rasterized only the requested page.')
  } finally {
    await page.close()
  }
}

async function checkImageExportRange(browser, port) {
  const page = await browser.newPage()
  page.setDefaultTimeout(15_000)
  try {
    const source = await PDFDocument.create()
    source.addPage([200, 300]).drawText('One')
    source.addPage([200, 300]).drawText('Two')
    await page.goto(`${getBaseUrl(port)}/tools?tool=convert-from-pdf`, { waitUntil: 'domcontentloaded' })
    await page.locator('input[type="file"]').setInputFiles({
      name: 'images.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source.save())
    })
    await page.getByRole('checkbox', { name: 'Convert specific page range' }).check()
    const start = page.getByRole('spinbutton', { name: 'Start Page' })
    const end = page.getByRole('spinbutton', { name: 'End Page' })
    const convert = page.getByRole('button', { name: 'Convert to Images' })
    await start.fill('2')
    await end.fill('1')
    assert(await convert.isDisabled(), 'A reversed export range should disable conversion.')
    await start.fill('1')
    await end.fill('2')
    await convert.click()
    const images = page.getByRole('button', { name: /_[12]\.png$/i })
    await images.nth(1).waitFor()
    const downloadedNames = new Set()
    for (const image of await images.all()) {
      const [download] = await Promise.all([page.waitForEvent('download'), image.click()])
      downloadedNames.add(download.suggestedFilename())
      assert.equal(readFileSync(await download.path()).subarray(1, 4).toString('ascii'), 'PNG')
    }
    assert.equal(downloadedNames.size, 2, 'Expected a unique output name for each page.')
    console.log('PASS image export UI - Rejected a reversed range and verified both PNG downloads.')
  } finally {
    await page.close()
  }
}

async function checkHomeAndCatalog(browser, port) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(15_000)
  try {
    await page.goto(getBaseUrl(port))
    await page.getByRole('button', { name: 'Choose PDFs' }).waitFor()
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Home should fit the mobile viewport.')
    const upload = page.locator('input[type="file"]')
    await upload.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('text') })
    await page.getByRole('alert').filter({ hasText: 'notes.txt' }).waitFor()
    const source = await PDFDocument.create()
    source.addPage().drawText('Home upload')
    const bytes = Buffer.from(await source.save())
    await upload.setInputFiles({ name: 'sample.pdf', mimeType: 'application/pdf', buffer: bytes })
    await page.getByText('1 PDF added to your session.').waitFor()
    await page.getByRole('button', { name: /sample\.pdf/ }).waitFor()
    await page.getByRole('button', { name: 'Browse PDF tools' }).click()
    await page.getByRole('button', { name: 'OCR', exact: true }).click()
    await page.getByRole('button', { name: 'OCR', exact: true, pressed: true }).waitFor()
    await page.getByRole('searchbox', { name: 'Search tools' }).fill('no such pdf tool')
    await page.getByRole('heading', { name: 'No matching tools' }).waitFor()
    await page.getByRole('button', { name: 'Clear filters' }).click()
    await page.getByRole('button', { name: 'All Tools', exact: true, pressed: true }).waitFor()
    await page.getByText('31 available', { exact: true }).waitFor()
    await page.goto(`${getBaseUrl(port)}/tools?tool=unknown`)
    await page.getByRole('heading', { name: 'Tool not found' }).waitFor()
    console.log('PASS home and catalog UI - Verified mobile upload feedback, search, category state, and invalid links.')
  } finally {
    await page.close()
  }
}

async function checkProjectSnapshots(browser, port) {
  const page = await browser.newPage()
  page.setDefaultTimeout(15_000)
  try {
    const source = await PDFDocument.create()
    source.addPage([200, 300])
    source.addPage([300, 400])
    const bytes = Buffer.from(await source.save())
    const original = { name: 'snapshot-source.pdf', lastModified: 42, pdf: bytes.toString('base64') }
    const snapshot = { format: 'everything-pdf-project', version: 1, files: [original] }
    await page.goto(`${getBaseUrl(port)}/tools?tool=project`, { waitUntil: 'domcontentloaded' })
    const downloadButton = page.getByRole('button', { name: 'Download snapshot' })
    const upload = page.getByLabel('Choose snapshot', { exact: true })
    const restore = value => upload.setInputFiles({
      name: 'project.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value))
    })
    assert(await downloadButton.isDisabled(), 'An empty session should not export a snapshot.')
    await restore(snapshot)
    await page.getByText('Restored 1 PDF to this session.').waitFor()
    const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()])
    const savedSnapshot = JSON.parse(readFileSync(await download.path(), 'utf8'))
    assert.deepEqual(savedSnapshot, snapshot, 'Snapshot export should preserve the original PDF bytes and name.')
    await restore({ ...snapshot, files: [original, { ...original, pdf: 'bm90IGEgcGRm' }] })
    await page.getByRole('alert').filter({ hasText: 'File 2 in this snapshot could not be opened as a PDF.' }).waitFor()
    await page.getByText('1 PDF ready to save.').waitFor()
    await restore(savedSnapshot)
    await page.getByText('2 PDFs ready to save.').waitFor()
    await page.getByRole('link', { name: 'Open editor' }).click()
    await page.getByRole('button', { name: /snapshot-source\.pdf.*2 pages/ }).waitFor()
    await page.getByRole('button', { name: /snapshot-source \(1\)\.pdf.*2 pages/ }).waitFor()
    console.log('PASS project snapshots UI - Round-tripped PDF bytes, rejected a partial restore, and preserved both session files.')
  } finally {
    await page.close()
  }
}

async function checkBatchOperations(browser, port) {
  const page = await browser.newPage()
  page.setDefaultTimeout(15_000)
  try {
    const source = await PDFDocument.create()
    source.addPage([200, 300]).drawText('Batch test')
    const bytes = Buffer.from(await source.save())
    await page.goto(`${getBaseUrl(port)}/tools?tool=batch`, { waitUntil: 'domcontentloaded' })
    await page.getByLabel('Add PDFs').setInputFiles([
      { name: 'first.pdf', mimeType: 'application/pdf', buffer: bytes },
      { name: 'bad.pdf', mimeType: 'application/pdf', buffer: Buffer.from('bad pdf') },
      { name: 'second.pdf', mimeType: 'application/pdf', buffer: bytes }
    ])
    await page.getByRole('button', { name: 'Add step' }).click()
    await page.getByRole('combobox', { name: 'Operation' }).selectOption('optimize')
    await page.getByRole('button', { name: 'Add step' }).click()
    await page.getByRole('button', { name: 'Run batch' }).click()
    await page.getByText('2 of 3 files completed.', { exact: true }).waitFor()
    for (const name of ['first_batch.pdf', 'second_batch.pdf']) {
      const [download] = await Promise.all([
        page.waitForEvent('download'), page.getByRole('button', { name: `Download ${name}` }).click()
      ])
      const pdf = await PDFDocument.load(readFileSync(await download.path()))
      assert.equal(pdf.getPageCount(), 1)
      assert.equal(pdf.getPage(0).getRotation().angle, 90)
    }
    console.log('PASS batch UI - Continued after an invalid PDF and downloaded both rotated results.')
  } finally {
    await page.close()
  }
}

async function checkSecurityDownloads(browser, port) {
  const page = await browser.newPage()
  page.setDefaultTimeout(20_000)
  try {
    const pdf = await PDFDocument.create()
    pdf.addPage([210, 300]).drawText('Protected PDF')
    const openTool = async (tool, bytes) => {
      await page.goto(`${getBaseUrl(port)}/tools?tool=${tool}`, { waitUntil: 'domcontentloaded' })
      await page.getByLabel('PDF file').setInputFiles({ name: 'sample.pdf', mimeType: 'application/pdf', buffer: Buffer.from(bytes) })
    }
    const submit = async name => page.getByRole('button', { name, exact: true }).click()
    const downloadPdf = async () => {
      const [download] = await Promise.all([
        page.waitForEvent('download'), page.getByRole('button', { name: 'Download PDF', exact: true }).click()
      ])
      return readFileSync(await download.path())
    }
    await openTool('encrypt', await pdf.save())
    await page.getByLabel('Open password', { exact: true }).fill('reader pass 1')
    await page.getByLabel('Owner password', { exact: true }).fill('owner pass 1')
    await submit('Encrypt PDF')
    const encrypted = await downloadPdf()
    assert.equal((await PDFDocument.load(encrypted, { ignoreEncryption: true })).isEncrypted, true)

    await openTool('security', encrypted)
    const current = page.getByLabel('Current owner password')
    await current.fill('reader pass 1')
    await page.getByLabel('New open password').fill('reader pass 2')
    await page.getByLabel('New owner password').fill('owner pass 2')
    await page.getByLabel('Printing').selectOption('none')
    await submit('Update permissions')
    await page.getByRole('alert').filter({ hasText: 'current owner password' }).waitFor()
    await current.fill('owner pass 1')
    await submit('Update permissions')
    const updated = await downloadPdf()

    await openTool('decrypt', updated)
    await page.getByLabel('PDF password').fill('reader pass 1')
    await submit('Decrypt PDF')
    await page.getByRole('alert').filter({ hasText: /check the password/i }).waitFor()
    await page.getByLabel('PDF password').fill('reader pass 2')
    await submit('Decrypt PDF')
    const decrypted = await PDFDocument.load(await downloadPdf())
    assert.equal(decrypted.isEncrypted, false)
    assert.equal(decrypted.getPage(0).getWidth(), 210)
    console.log('PASS security UI - Encrypted, changed permissions with the owner password, and downloaded a decrypted copy.')
  } finally {
    await page.close()
  }
}

async function checkResponsiveWorkspaces(browser, port) {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true })
  page.setDefaultTimeout(15_000)
  const fitsViewport = async locator => {
    const box = await locator.boundingBox()
    assert(box && box.x >= -1 && box.x + box.width <= page.viewportSize().width + 1, 'Expected the controls to fit the viewport.')
  }
  try {
    await page.goto(getBaseUrl(port), { waitUntil: 'domcontentloaded' })
    const nav = page.getByRole('navigation', { name: 'Main navigation' })
    await fitsViewport(nav)
    for (const link of await nav.getByRole('link').all()) {
      assert((await link.boundingBox()).height >= 44, 'Navigation targets must be at least 44 pixels tall.')
    }
    await fitsViewport(page.getByRole('button', { name: 'Choose PDFs' }))
    await nav.getByRole('link', { name: 'Tools' }).click()
    const search = page.getByRole('searchbox', { name: 'Search tools' })
    await search.waitFor()
    await fitsViewport(search)
    const categories = page.getByRole('group', { name: 'Tool categories' })
    assert(await categories.evaluate(node => node.scrollWidth > node.clientWidth), 'Mobile category overflow should stay inside the filter row.')
    await search.fill('crop')
    await page.getByRole('button', { name: /Crop Pages/ }).click()
    const input = page.locator('.tool-workbench input[type="file"]')
    const source = await PDFDocument.create()
    source.addPage([240, 350]).drawText('Crop preview')
    await input.setInputFiles({ name: 'mobile-crop.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source.save()) })
    const preview = page.getByAltText('PDF Preview')
    await preview.waitFor()
    await fitsViewport(preview)
    await fitsViewport(page.getByRole('button', { name: 'Crop PDF' }))
    await preview.scrollIntoViewIfNeeded()
    const crop = await preview.boundingBox()
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: crop.x + 12, y: crop.y + 12 }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: crop.x + 94, y: crop.y + 130 }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.getByText(/^Size: (?!100\.0%|0\.0%)\d/).waitFor()

    await nav.getByRole('link', { name: 'Editor' }).click()
    await page.getByLabel('Upload PDF files').setInputFiles({ name: 'mobile-editor.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source.save()) })
    await page.getByRole('status').filter({ hasText: 'Opened 1 PDF.' }).waitFor()
    const editorTabs = page.getByRole('group', { name: 'Editor view' })
    await editorTabs.getByRole('button', { name: 'Files' }).click()
    await page.getByRole('button', { name: /mobile-editor\.pdf/ }).waitFor()
    await editorTabs.getByRole('button', { name: 'Pages' }).click()
    await page.getByRole('complementary', { name: 'Files and pages' }).waitFor()
    await editorTabs.getByRole('button', { name: 'Preview' }).click()
    await fitsViewport(page.getByRole('region', { name: 'Document preview' }))

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${getBaseUrl(port)}/tools`, { waitUntil: 'domcontentloaded' })
    await search.waitFor()
    await fitsViewport(search)
    assert(await categories.evaluate(node => node.scrollWidth <= node.clientWidth), 'The desktop category column should fit without scrolling sideways.')
    console.log('PASS responsive UI - Verified touch navigation, mobile filters, crop gesture, editor views, and desktop catalog.')
  } finally {
    await page.close()
  }
}

async function checkMobileBrowser(browser, port, device, label) {
  const page = await browser.newPage(device)
  page.setDefaultTimeout(25_000)
  try {
    const pdf = await PDFDocument.create()
    pdf.addPage([200, 300]).drawText('First page')
    pdf.addPage([240, 300]).drawText('Second page')
    await page.goto(getBaseUrl(port), { waitUntil: 'domcontentloaded' })
    await page.getByLabel('PDF files').setInputFiles({
      name: 'mobile.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save())
    })
    await page.getByRole('status').filter({ hasText: '1 PDF added to your session.' }).waitFor()
    await page.getByRole('button', { name: 'Open in editor' }).click()
    const preview = page.getByRole('region', { name: 'Document preview' })
    await preview.locator('canvas').waitFor()
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Editor content should fit the phone viewport.')
    const views = page.getByRole('group', { name: 'Editor view' })
    await views.getByRole('button', { name: 'Pages', exact: true }).click()
    await page.getByRole('button', { name: 'Select page 2', exact: true }).click()
    await page.getByRole('button', { name: 'Move up', exact: true }).click()
    await page.getByRole('button', { name: 'Select page 2', exact: true, pressed: false }).waitFor()
    await views.getByRole('button', { name: 'Preview', exact: true }).click()
    await preview.locator('canvas[width="240"]').waitFor()
    const [download] = await Promise.all([
      page.waitForEvent('download'), preview.getByRole('button', { name: 'Download', exact: true }).click()
    ])
    const result = await PDFDocument.load(readFileSync(await download.path()))
    assert.deepEqual(result.getPages().map(pdfPage => pdfPage.getWidth()), [240, 200])
    console.log(`PASS ${label} - Opened, previewed, reordered, and downloaded a PDF.`)
  } finally {
    await page.close()
  }
}

async function checkMobileBrowsers(port) {
  for (const { launch, device, label } of [
    { launch: () => chromium.launch({ channel: 'chrome' }), device: devices['Pixel 7'], label: 'Chrome with Pixel 7 emulation' },
    { launch: () => webkit.launch(), device: devices['iPhone 13'], label: 'WebKit with iPhone 13 emulation' }
  ]) {
    let browser
    try {
      browser = await launch()
      await checkMobileBrowser(browser, port, device, label)
    } catch (error) {
      console.error(`FAIL ${label} - ${error instanceof Error ? error.message : error}`)
      process.exitCode = 1
    } finally {
      await browser?.close()
    }
  }
}

async function checkDocxConversion(browser, port) {
  const { Document, Packer, Paragraph } = await import('docx')
  const input = new Document({ sections: [{ children: [new Paragraph('DOCX conversion smoke test')] }] })
  const page = await browser.newPage()
  page.setDefaultTimeout(20_000)
  try {
    await page.goto(`${getBaseUrl(port)}/tools?tool=convert-to-pdf`, { waitUntil: 'domcontentloaded' })
    await page.locator('input[type="file"]').setInputFiles({
      name: 'fixture.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: await Packer.toBuffer(input)
    })
    await page.getByRole('button', { name: 'Convert to PDF', exact: true }).click()
    const [download] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('button', { name: 'Download PDF', exact: true }).click()
    ])
    const bytes = readFileSync(await download.path())
    assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1)
    console.log('PASS DOCX conversion UI - Converted a Word document and downloaded a valid one-page PDF.')
  } finally {
    await page.close()
  }
}

async function main() {
  const port = await choosePort(preferredPort)
  const shellUrl = `${getBaseUrl(port)}/tool-test-shell.html`

  if (shouldBuild || !existsSync(distShellPath)) {
    const invocation = getNpmInvocation(['run', 'build'])
    await runCommand(invocation.command, invocation.args)
  }

  const server = startViteServer(port)
  const browserPath = getBrowserPath()
  let browser

  const shutdown = () => {
    if (!server.killed) {
      server.kill()
    }
  }

  process.on('exit', shutdown)
  process.on('SIGINT', () => {
    shutdown()
    process.exit(130)
  })

  try {
    await waitForServer(shellUrl)

    if (process.argv.includes('--mobile')) {
      await checkMobileBrowsers(port)
      return
    }

    browser = await chromium.launch({
      executablePath: browserPath,
      headless: true
    })

    const page = await browser.newPage()
    const renderingWarnings = []
    page.setDefaultTimeout(600_000)
    page.on('console', (message) => {
      console.log(`[browser:${message.type()}] ${message.text()}`)
      if (/Setting up fake worker|Unable to load font data|Failed to fetch.*standard_fonts\//.test(message.text())) {
        renderingWarnings.push(message.text())
      }
    })
    page.on('pageerror', (error) => {
      console.error(`[browser:error] ${error.message}`)
    })

    await page.goto(shellUrl, { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(1500)
    await page.waitForFunction(() => window.__toolTestStatus?.state === 'done' || window.__toolTestStatus?.state === 'failed')

    const status = await page.evaluate(() => window.__toolTestStatus)
    if (!status) {
      throw new Error('Tool harness did not publish a status object.')
    }

    if (status.state === 'failed') {
      throw new Error(status.error || 'Tool harness failed before producing a summary.')
    }

    const summary = status.summary
    printSummary(summary)
    if (renderingWarnings.length > 0) {
      throw new Error(`PDF rendering setup emitted ${renderingWarnings.length} worker/font warnings.`)
    }

    if (summary.failed > 0) {
      process.exitCode = 1
    }
    await checkSplitUploadAndDownload(browser, port)
    await checkAdvancedExtractionPreview(browser, port)
    await checkEditorUploadAndPageEdits(browser, port)
    await checkHomeAndCatalog(browser, port)
    await checkGrayscaleRange(browser, port)
    await checkImageExportRange(browser, port)
    await checkProjectSnapshots(browser, port)
    await checkBatchOperations(browser, port)
    await checkSecurityDownloads(browser, port)
    await checkResponsiveWorkspaces(browser, port)
    await checkDocxConversion(browser, port)
  } finally {
    if (browser) {
      await browser.close()
    }
    shutdown()
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
