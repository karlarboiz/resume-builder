import {
  bucketFor,
  resumeContentSchema,
  SKILL_BUCKETS,
  type EducationItem,
  type ExperienceItem,
  type ProjectItem,
  type ResumeContent,
  type ResumeSection,
  type SkillBucket,
  type SkillItem,
} from "@/lib/resume"
import { newId } from "@/lib/utils"

const SECTION_HEADERS = new Set([
  "summary",
  "professional summary",
  "profile",
  "objective",
  "about",
  "about me",
  "experience",
  "work experience",
  "professional experience",
  "employment",
  "work history",
  "education",
  "skills",
  "technical skills",
  "core skills",
  "projects",
  "certifications",
  "awards",
  "contact",
  "references",
])

const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i
const LINKEDIN_PATTERN = /\b(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+\/?/i
const URL_PATTERN = /\bhttps?:\/\/[^\s<>")]+/i
const PHONE_PATTERN = /(?:\+\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/
const BULLET_PATTERN = /^(?:[-*•●▪‣]|\d+[.)])\s+(.*)$/

export function boundResumeText(text: string) {
  return text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim()
    .slice(0, 40_000)
}

function clip(value: unknown, max: number) {
  if (typeof value !== "string") return ""
  return value.replace(/\s+/g, " ").trim().slice(0, max)
}

function clipBlock(value: unknown, max: number) {
  if (typeof value !== "string") return ""
  return value.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim().slice(0, max)
}

function asRecord(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function asId(value: unknown) {
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (trimmed.length >= 1 && trimmed.length <= 80) return trimmed
  }
  return newId()
}

function clampInt(value: unknown, min: number, max: number, fallback: number) {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.round(number)))
}

function findPhone(line: string) {
  const match = line.match(new RegExp(`(?:^|[\\s|(])(${PHONE_PATTERN.source})\\b`))
  if (!match?.[1]) return ""
  const digits = match[1].replace(/\D/g, "")
  if (digits.length < 10 || digits.length > 15) return ""
  return match[1]
}

function looksLikeSectionHeader(line: string) {
  const key = line.toLowerCase().replace(/[:\s]+$/g, "").trim()
  return SECTION_HEADERS.has(key)
}

function looksLikeName(line: string) {
  if (looksLikeSectionHeader(line) || line.length > 60) return false
  if (/[0-9@|/:]/.test(line)) return false
  const words = line.split(/\s+/)
  if (words.length < 2 || words.length > 4) return false
  return words.every((word) => /^[A-Z][A-Za-z.'’-]*$/.test(word))
}

function looksLikeHeadline(line: string) {
  if (looksLikeSectionHeader(line) || line.length > 80) return false
  if (/[@|]/.test(line) || /https?:/i.test(line) || EMAIL_PATTERN.test(line)) return false
  const words = line.split(/\s+/)
  return words.length > 0 && words.length <= 10
}

function looksLikeLocation(line: string) {
  if (/^remote$/i.test(line)) return true
  return /^[A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,2},\s*[A-Z]{2}(?:\s+\d{5}(?:-\d{4})?)?$/.test(line)
}

function lineIsOnlyContact(line: string) {
  const stripped = line
    .replace(new RegExp(EMAIL_PATTERN.source, "gi"), "")
    .replace(new RegExp(LINKEDIN_PATTERN.source, "gi"), "")
    .replace(new RegExp(URL_PATTERN.source, "gi"), "")
    .replace(new RegExp(PHONE_PATTERN.source, "g"), "")
    .replace(/[\s|•,;/()-]+/g, "")
  return stripped.length === 0
}

function skillCategory(value: unknown, name: string): SkillBucket {
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase()
    const match = SKILL_BUCKETS.find((bucket) => bucket.toLowerCase() === normalized)
    if (match) return match
    if (normalized === "soft") return "Soft"
    if (normalized === "domain") return "Domain"
  }
  return bucketFor(name, "Technical")
}

function coerceBullets(value: unknown, max: number) {
  const source = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/\n+/)
      : []
  const items: string[] = []
  for (const entry of source) {
    if (typeof entry !== "string") continue
    const text = clip(entry.replace(/^(?:[-*•●▪‣]|\d+[.)])\s+/, ""), 400)
    if (!text) continue
    items.push(text)
    if (items.length === max) break
  }
  return items
}

function coerceExperience(value: unknown): ExperienceItem | null {
  const record = asRecord(value)
  if (!record) return null
  const bullets = coerceBullets(record.bullets, 12)
  const endRaw = clip(record.end, 40)
  const current = record.current === true || /^(present|current|now)$/i.test(endRaw)
  const item: ExperienceItem = {
    id: asId(record.id),
    role: clip(record.role ?? record.title, 120),
    company: clip(record.company ?? record.employer, 120),
    location: clip(record.location, 120),
    start: clip(record.start, 40),
    end: current ? "" : endRaw,
    current,
    bullets,
  }
  if (!item.role && !item.company && !item.location && !item.start && !item.end && item.bullets.length === 0) {
    return null
  }
  return item
}

function coerceEducation(value: unknown): EducationItem | null {
  const record = asRecord(value)
  if (!record) return null
  const item: EducationItem = {
    id: asId(record.id),
    school: clip(record.school ?? record.institution, 160),
    degree: clip(record.degree, 160),
    location: clip(record.location, 120),
    start: clip(record.start, 40),
    end: clip(record.end, 40),
    details: clip(record.details, 400),
  }
  if (!item.school && !item.degree && !item.location && !item.start && !item.end && !item.details) return null
  return item
}

function coerceProject(value: unknown): ProjectItem | null {
  const record = asRecord(value)
  if (!record) return null
  const item: ProjectItem = {
    id: asId(record.id),
    name: clip(record.name ?? record.title, 120),
    url: clip(record.url, 300),
    bullets: coerceBullets(record.bullets, 8),
  }
  if (!item.name && !item.url && item.bullets.length === 0) return null
  return item
}

function coerceSkill(value: unknown): SkillItem | null {
  if (typeof value === "string") {
    const name = clip(value, 80)
    if (!name) return null
    return {
      id: newId(),
      name,
      category: bucketFor(name, "Technical"),
      showProficiency: false,
      indicator: "bars",
      level: 3,
      years: 1,
    }
  }
  const record = asRecord(value)
  if (!record) return null
  const name = clip(record.name, 80)
  if (!name) return null
  const indicator = record.indicator === "dots" || record.indicator === "years" || record.indicator === "bars"
    ? record.indicator
    : "bars"
  return {
    id: asId(record.id),
    name,
    category: skillCategory(record.category, name),
    showProficiency: record.showProficiency === true,
    indicator,
    level: clampInt(record.level, 1, 5, 3),
    years: clampInt(record.years, 0, 60, 1),
  }
}

function coerceSection(value: unknown): ResumeSection | null {
  const record = asRecord(value)
  if (!record || typeof record.type !== "string") return null
  const id = asId(record.id)
  if (record.type === "summary") {
    return { id, type: "summary", text: clipBlock(record.text, 4000) }
  }
  if (record.type === "experience") {
    const items = (Array.isArray(record.items) ? record.items : [])
      .map(coerceExperience)
      .filter((item): item is ExperienceItem => item !== null)
      .slice(0, 20)
    if (!items.length) return null
    return { id, type: "experience", items }
  }
  if (record.type === "education") {
    const items = (Array.isArray(record.items) ? record.items : [])
      .map(coerceEducation)
      .filter((item): item is EducationItem => item !== null)
      .slice(0, 12)
    if (!items.length) return null
    return { id, type: "education", items }
  }
  if (record.type === "projects") {
    const items = (Array.isArray(record.items) ? record.items : [])
      .map(coerceProject)
      .filter((item): item is ProjectItem => item !== null)
      .slice(0, 16)
    if (!items.length) return null
    return { id, type: "projects", items }
  }
  if (record.type === "skills") {
    const items = (Array.isArray(record.items) ? record.items : [])
      .map(coerceSkill)
      .filter((item): item is SkillItem => item !== null)
      .slice(0, 80)
    if (!items.length) return null
    return { id, type: "skills", items }
  }
  if (record.type === "custom") {
    const items = coerceBullets(record.items, 16)
    const title = clip(record.title, 80) || "Additional"
    if (!items.length) return null
    return { id, type: "custom", title, items }
  }
  return null
}

export function coerceImportedContent(value: unknown): ResumeContent | null {
  const record = asRecord(value)
  if (!record) return null
  const source = record.basics || record.sections
    ? record
    : asRecord(record.content) ?? asRecord(record.resume) ?? asRecord(record.data)
  if (!source) return null
  const basicsRecord = asRecord(source.basics) ?? {}
  const sections = (Array.isArray(source.sections) ? source.sections : [])
    .map(coerceSection)
    .filter((section): section is ResumeSection => section !== null)
    .slice(0, 12)
  if (!sections.length) return null
  const parsed = resumeContentSchema.safeParse({
    basics: {
      fullName: clip(basicsRecord.fullName ?? basicsRecord.name, 120),
      headline: clip(basicsRecord.headline ?? basicsRecord.title, 160),
      email: clip(basicsRecord.email, 160),
      phone: clip(basicsRecord.phone, 40),
      location: clip(basicsRecord.location, 120),
      portfolioUrl: clip(basicsRecord.portfolioUrl ?? basicsRecord.website, 300),
      linkedinUrl: clip(basicsRecord.linkedinUrl ?? basicsRecord.linkedin, 300),
      showContact: basicsRecord.showContact !== false,
    },
    sections,
  })
  return parsed.success ? parsed.data : null
}

export function importedContentHasSubstance(content: ResumeContent) {
  const { basics } = content
  if (basics.fullName || basics.email || basics.phone || basics.headline) return true
  return content.sections.some((section) => {
    if (section.type === "summary") return section.text.trim().length > 0
    if (section.type === "custom") return section.items.some((item) => item.trim().length > 0)
    return section.items.length > 0
  })
}

export function contentFromPlainText(raw: string): ResumeContent {
  const lines = boundResumeText(raw).split("\n").map((line) => line.trim()).filter(Boolean)
  const consumed = new Set<number>()
  let email = ""
  let phone = ""
  let linkedinUrl = ""
  let portfolioUrl = ""
  let location = ""

  lines.forEach((line, index) => {
    if (!email) {
      const found = line.match(EMAIL_PATTERN)
      if (found) email = found[0].slice(0, 160)
    }
    if (!phone) {
      const found = findPhone(line)
      if (found) phone = found.slice(0, 40)
    }
    if (!linkedinUrl) {
      const found = line.match(LINKEDIN_PATTERN)
      if (found) {
        const href = /^https?:\/\//i.test(found[0]) ? found[0] : `https://${found[0]}`
        linkedinUrl = href.slice(0, 300)
      }
    }
    if (!portfolioUrl) {
      const found = line.match(URL_PATTERN)
      if (found && !/linkedin\.com/i.test(found[0])) {
        portfolioUrl = found[0].replace(/[.,;]+$/, "").slice(0, 300)
      }
    }
    if (lineIsOnlyContact(line)) consumed.add(index)
  })

  for (let index = 0; index < Math.min(lines.length, 12); index += 1) {
    if (consumed.has(index) || !looksLikeLocation(lines[index])) continue
    location = lines[index].slice(0, 120)
    consumed.add(index)
    break
  }

  let fullName = ""
  let headline = ""
  for (let index = 0; index < Math.min(lines.length, 8); index += 1) {
    if (consumed.has(index)) continue
    if (!fullName && looksLikeName(lines[index])) {
      fullName = lines[index].slice(0, 120)
      consumed.add(index)
      continue
    }
    if (fullName && !headline && looksLikeHeadline(lines[index])) {
      headline = lines[index].slice(0, 160)
      consumed.add(index)
    }
    break
  }

  const prose: string[] = []
  const bullets: string[] = []
  for (const line of lines.filter((_, index) => !consumed.has(index))) {
    const marker = line.match(BULLET_PATTERN)
    if (marker?.[1]) {
      const item = marker[1].trim().slice(0, 400)
      if (item) bullets.push(item)
    } else {
      prose.push(line)
    }
  }

  let summary = ""
  const overflow: string[] = []
  for (const line of prose) {
    if (!summary && line.length > 4000) {
      summary = line.slice(0, 4000)
      continue
    }
    const next = summary ? `${summary}\n${line}` : line
    if (next.length <= 4000) summary = next
    else overflow.push(line.slice(0, 400))
  }

  const customItems = [...bullets, ...overflow].slice(0, 16)
  const sections: ResumeSection[] = [{ id: newId(), type: "summary", text: summary }]
  if (customItems.length) {
    sections.push({ id: newId(), type: "custom", title: "Imported details", items: customItems })
  }

  return resumeContentSchema.parse({
    basics: {
      fullName,
      headline,
      email,
      phone,
      location,
      portfolioUrl,
      linkedinUrl,
      showContact: true,
    },
    sections,
  })
}
