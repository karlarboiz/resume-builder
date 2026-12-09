import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => {
    const map: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }
    return map[char] ?? char
  })
}

function singleLine(value: string) {
  return value.replace(/[\r\n]+/g, " ").trim()
}

const inquiryMailPath = path.join(process.cwd(), "data", "inquiry-mail.json")

export type InquiryNoticeInput = {
  ownerEmail: string | null | undefined
  resumeTitle: string
  senderName: string
  senderEmail: string
  message: string
}

export type InquiryEmail = {
  to: string
  subject: string
  text: string
  html: string
}

type DevInquiryNotice = InquiryEmail & {
  createdAt: string
}

export function buildInquiryEmail(input: InquiryNoticeInput): InquiryEmail | null {
  const to = input.ownerEmail ? singleLine(input.ownerEmail) : ""
  if (!to) return null

  const title = input.resumeTitle.trim() || "your resume"
  const subject = singleLine(`New message about ${title}`)
  const text = [
    `${input.senderName} (${input.senderEmail}) sent a message about ${title}.`,
    "",
    input.message,
    "",
    "/dashboard",
  ].join("\n")
  const html = [
    `<p><strong>${escapeHtml(input.senderName)}</strong> (${escapeHtml(input.senderEmail)}) sent a message about ${escapeHtml(title)}.</p>`,
    `<p style="white-space:pre-wrap">${escapeHtml(input.message)}</p>`,
    `<p><a href="/dashboard">/dashboard</a></p>`,
  ].join("")

  return { to, subject, text, html }
}

export async function notifyInquiryOwner(input: InquiryNoticeInput) {
  const email = buildInquiryEmail(input)
  if (!email) return

  try {
    if (process.env.EMAIL_SERVER) {
      const nodemailer = await import("nodemailer")
      const from = singleLine(process.env.EMAIL_FROM || "Resume Builder <login@localhost>")
      const transport = nodemailer.createTransport(process.env.EMAIL_SERVER)
      await transport.sendMail({
        to: email.to,
        from,
        subject: email.subject,
        text: email.text,
        html: email.html,
      })
      return
    }

    if (process.env.NODE_ENV === "production") {
      console.error("Inquiry saved, but EMAIL_SERVER is not set so the owner was not emailed.")
      return
    }

    await appendDevInquiryNotice(email)
    console.log(`Inquiry notice for ${email.to}: ${email.subject}`)
  } catch (error) {
    console.error("Inquiry saved, but emailing the owner failed.", error)
  }
}

async function appendDevInquiryNotice(email: InquiryEmail) {
  await mkdir(path.dirname(inquiryMailPath), { recursive: true })
  let existing: DevInquiryNotice[] = []
  try {
    const raw = await readFile(inquiryMailPath, "utf8")
    const parsed = JSON.parse(raw) as unknown
    if (Array.isArray(parsed)) existing = parsed as DevInquiryNotice[]
  } catch {
    existing = []
  }
  existing.push({ ...email, createdAt: new Date().toISOString() })
  await writeFile(inquiryMailPath, JSON.stringify(existing, null, 2))
}
