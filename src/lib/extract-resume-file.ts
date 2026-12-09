import mammoth from "mammoth"
import { extractText, getDocumentProxy } from "unpdf"

export function resumeFileKind(filename: string) {
  const extension = filename.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1]
  if (extension === "pdf") return "pdf" as const
  if (extension === "docx") return "docx" as const
  return null
}

export async function extractPdfText(bytes: Uint8Array) {
  const pdf = await getDocumentProxy(bytes, { maxImageSize: 16_777_216 })
  try {
    const { text } = await extractText(pdf, {
      mergePages: true,
      pages: Array.from({ length: 30 }, (_, index) => index + 1),
    })
    return text
  } finally {
    await pdf.loadingTask.destroy().catch(() => undefined)
  }
}

export async function extractDocxText(bytes: Uint8Array) {
  const result = await mammoth.extractRawText({ buffer: Buffer.from(bytes) })
  return result.value
}
