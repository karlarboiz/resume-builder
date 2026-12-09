import type { Browser } from "puppeteer"

const NO_SANDBOX_ARGS = ["--no-sandbox", "--disable-setuid-sandbox"]
const MAX_PENDING = 4

type PdfState = {
  browserPromise: Promise<Browser> | null
  browser: Browser | null
  useNoSandbox: boolean | null
  pending: number
  chain: Promise<unknown>
  exitHooked: boolean
}

const globalForPdf = globalThis as typeof globalThis & { __resumePdf?: PdfState }

function pdfState(): PdfState {
  if (!globalForPdf.__resumePdf) {
    globalForPdf.__resumePdf = {
      browserPromise: null,
      browser: null,
      useNoSandbox: null,
      pending: 0,
      chain: Promise.resolve(),
      exitHooked: false,
    }
  }
  return globalForPdf.__resumePdf
}

function safeError(error: unknown, fallback: string) {
  if (!(error instanceof Error)) return new Error(fallback)
  if (/token=|\/print\/|secret|password/i.test(error.message)) return new Error(fallback)
  return error
}

async function importPuppeteer() {
  try {
    return await import("puppeteer")
  } catch {
    throw new Error("Puppeteer is not installed, so PDF export is unavailable.")
  }
}

async function launchBrowser() {
  const puppeteer = await importPuppeteer()
  const slot = pdfState()
  if (slot.useNoSandbox === true) {
    return puppeteer.launch({ headless: true, args: NO_SANDBOX_ARGS })
  }
  if (slot.useNoSandbox === false) {
    return puppeteer.launch({ headless: true })
  }
  try {
    const browser = await puppeteer.launch({ headless: true })
    slot.useNoSandbox = false
    return browser
  } catch {
    const browser = await puppeteer.launch({ headless: true, args: NO_SANDBOX_ARGS })
    slot.useNoSandbox = true
    return browser
  }
}

function forgetBrowser(browser: Browser) {
  const slot = pdfState()
  if (slot.browser === browser) {
    slot.browser = null
    slot.browserPromise = null
  }
}

function bindBrowser(browser: Browser) {
  const slot = pdfState()
  slot.browser = browser
  browser.on("disconnected", () => {
    forgetBrowser(browser)
  })
  if (slot.exitHooked) return
  slot.exitHooked = true
  process.on("exit", () => {
    try {
      pdfState().browser?.process()?.kill()
    } catch {
      // The browser process has already exited.
    }
  })
}

async function getBrowser() {
  const slot = pdfState()
  if (slot.browserPromise) {
    const existing = await slot.browserPromise
    if (existing.connected) return existing
    forgetBrowser(existing)
  }
  const pending = launchBrowser()
  slot.browserPromise = pending
  try {
    const browser = await pending
    bindBrowser(browser)
    return browser
  } catch (error) {
    if (slot.browserPromise === pending) slot.browserPromise = null
    throw error
  }
}

async function renderOnce(url: string) {
  let lastError: Error = new Error("PDF export failed.")
  for (let attempt = 0; attempt < 2; attempt++) {
    let browser: Browser
    try {
      browser = await getBrowser()
    } catch (error) {
      throw safeError(error, "Could not start the PDF browser.")
    }
    let page: Awaited<ReturnType<Browser["newPage"]>> | null = null
    try {
      page = await browser.newPage()
      await page.goto(url, { waitUntil: "networkidle0", timeout: 60_000 })
      try {
        await page.waitForFunction(() => document.documentElement.dataset.pdfReady === "true", {
          timeout: 20_000,
        })
      } catch {
        throw new Error("PDF export timed out waiting for the print layout.")
      }
      const pdf = await page.pdf({
        format: "A4",
        printBackground: true,
        preferCSSPageSize: true,
      })
      return Buffer.from(pdf)
    } catch (error) {
      lastError = safeError(error, "PDF export failed.")
      if (!browser.connected && attempt === 0) {
        forgetBrowser(browser)
        continue
      }
      throw lastError
    } finally {
      if (page) await page.close().catch(() => {})
    }
  }
  throw lastError
}

export async function renderPdf(url: string) {
  const slot = pdfState()
  if (slot.pending >= MAX_PENDING) {
    throw new Error("PDF export is busy. Try again in a moment.")
  }
  slot.pending += 1
  const run = slot.chain.then(
    () => renderOnce(url),
    () => renderOnce(url),
  )
  slot.chain = run.then(
    () => undefined,
    () => undefined,
  )
  try {
    return await run
  } finally {
    slot.pending -= 1
  }
}
