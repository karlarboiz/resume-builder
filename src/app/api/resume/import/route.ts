import { NextResponse } from "next/server"
import { resumeContentFromExtractedText } from "@/lib/ai"
import { extractDocxText, extractPdfText, resumeFileKind } from "@/lib/extract-resume-file"
import { getCurrentUser } from "@/lib/session"
import { createImportedResume } from "@/lib/services"

export const runtime = "nodejs"

const MAX_BYTES = 8 * 1024 * 1024

export async function POST(request: Request) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 })

  const contentLength = Number(request.headers.get("content-length") || "0")
  if (Number.isFinite(contentLength) && contentLength > MAX_BYTES + 256 * 1024) {
    return NextResponse.json({ error: "That file is larger than 8 MB." }, { status: 400 })
  }

  const formData = await request.formData().catch(() => null)
  if (!formData) {
    return NextResponse.json({ error: "Upload a PDF or Word (.docx) file." }, { status: 400 })
  }

  const file = formData.get("file")
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Choose a PDF or Word (.docx) file to import." }, { status: 400 })
  }

  const kind = resumeFileKind(file.name)
  if (!kind) {
    return NextResponse.json({ error: "Upload a PDF or Word (.docx) file." }, { status: 400 })
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "That file is larger than 8 MB." }, { status: 400 })
  }
  if (file.size === 0) {
    return NextResponse.json({ error: "That file is empty." }, { status: 400 })
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  let text = ""
  try {
    text = kind === "pdf" ? await extractPdfText(bytes) : await extractDocxText(bytes)
  } catch {
    return NextResponse.json(
      { error: "Could not read text from that file. Export it again as PDF or .docx and try once more." },
      { status: 422 },
    )
  }

  if (!text.trim()) {
    return NextResponse.json(
      { error: "This file had no readable text. Scanned PDFs need a text layer before they can be imported." },
      { status: 422 },
    )
  }

  try {
    const content = await resumeContentFromExtractedText(text)
    const resume = await createImportedResume(user.id, content)
    return NextResponse.json({ id: resume.id })
  } catch {
    return NextResponse.json({ error: "The resume could not be imported." }, { status: 500 })
  }
}
