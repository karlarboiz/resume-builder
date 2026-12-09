import {
  contentFromPlainText,
  coerceImportedContent,
  importedContentHasSubstance,
} from "@/lib/import-resume"
import {
  JOB_DESCRIPTION_MAX,
  preserveSectionIds,
  sectionSchema,
  type ResumeContent,
  type ResumeSection,
} from "@/lib/resume"

function tidy(text: string) {
  const compact = text.replace(/\s+/g, " ").trim()
  if (!compact) return ""
  const capitalized = compact.charAt(0).toUpperCase() + compact.slice(1)
  return /[.!?]$/.test(capitalized) ? capitalized : capitalized
}

function polishLocally(section: ResumeSection, jobTarget: string[]): ResumeSection {
  const role = jobTarget[0]
  if (section.type === "summary") {
    const text = tidy(section.text)
    if (!text) {
      return {
        ...section,
        text: role
          ? `${role} with a record of specific, measurable work. Replace this sentence with your own scope, tools, and outcomes.`
          : "Specialist with a record of specific, measurable work. Replace this sentence with your own scope, tools, and outcomes.",
      }
    }
    return { ...section, text }
  }
  if (section.type === "experience") {
    return {
      ...section,
      items: section.items.map((item) => ({
        ...item,
        bullets: item.bullets.map((bullet) => tidy(bullet)).filter(Boolean),
      })),
    }
  }
  if (section.type === "projects") {
    return {
      ...section,
      items: section.items.map((item) => ({
        ...item,
        bullets: item.bullets.map((bullet) => tidy(bullet)).filter(Boolean),
      })),
    }
  }
  if (section.type === "custom") {
    return { ...section, items: section.items.map((item) => tidy(item)).filter(Boolean) }
  }
  if (section.type === "skills") {
    return {
      ...section,
      items: section.items.map((item) => ({ ...item, name: item.name.trim() })),
    }
  }
  return section
}

export async function improveSection(input: {
  section: ResumeSection
  promptText: string
  jobTarget: string[]
  jobDescription?: string
}) {
  const key = process.env.OPENAI_API_KEY
  if (!key) {
    return {
      section: polishLocally(input.section, input.jobTarget),
      mode: "local" as const,
    }
  }

  const jobDescription = (input.jobDescription ?? "").trim().slice(0, JOB_DESCRIPTION_MAX)

  const { default: OpenAI } = await import("openai")
  const client = new OpenAI({ apiKey: key })
  const completion = await client.chat.completions.create({
    model: "gpt-4o",
    response_format: { type: "json_object" },
    temperature: 0.4,
    messages: [
      {
        role: "system",
        content: [
          "You edit a single resume section.",
          "Return JSON only: {\"section\": <same shape as the input section>}.",
          "Preserve every id.",
          "Do not invent employers, schools, dates, credentials, or metrics.",
          "Do not add facts that appear only in the job description.",
          "If the user asks for numbers that are not in the source, use a bracket placeholder such as [metric] instead of fabricating a figure.",
          "Keep the section truthful, specific, and easy to scan.",
          input.jobTarget.length
            ? `Target roles: ${input.jobTarget.join(", ")}.`
            : "No target role was provided.",
          jobDescription
            ? `Job description: ${jobDescription}`
            : "No job description was provided.",
        ].join(" "),
      },
      {
        role: "user",
        content: JSON.stringify({
          instruction: input.promptText,
          section: input.section,
        }),
      },
    ],
  })

  const raw = completion.choices[0]?.message?.content
  if (!raw) throw new Error("The model returned an empty response.")
  const parsed = JSON.parse(raw) as { section?: unknown }
  const candidate = parsed.section ?? parsed
  const validated = sectionSchema.safeParse(candidate)
  if (!validated.success) {
    throw new Error("The model returned a section this editor could not apply.")
  }
  return {
    section: preserveSectionIds(input.section, validated.data),
    mode: "openai" as const,
  }
}

export async function transcribeAudio(file: File) {
  const key = process.env.OPENAI_API_KEY
  if (!key) {
    throw new Error("Add OPENAI_API_KEY to transcribe audio with Whisper.")
  }
  const { default: OpenAI } = await import("openai")
  const client = new OpenAI({ apiKey: key })
  const result = await client.audio.transcriptions.create({
    file,
    model: "whisper-1",
  })
  return result.text
}

const IMPORT_INSTRUCTIONS = [
  "You convert resume plain text into JSON for an editor.",
  "Return one JSON object with keys basics and sections.",
  "basics fields: fullName, headline, email, phone, location, portfolioUrl, linkedinUrl, showContact (boolean).",
  "sections is an array. Each section has a string id and a type.",
  'summary: {"id","type":"summary","text"}.',
  'experience: {"id","type":"experience","items":[{"id","role","company","location","start","end","current","bullets"}]}.',
  'education: {"id","type":"education","items":[{"id","school","degree","location","start","end","details"}]}.',
  'projects: {"id","type":"projects","items":[{"id","name","url","bullets"}]}.',
  'skills: {"id","type":"skills","items":[{"id","name","category","showProficiency","indicator","level","years"}]}.',
  "category is one of Languages, Frameworks, Tools, Domain, Soft.",
  "Unless the source states a proficiency, set showProficiency false, indicator \"bars\", level 3, and years 1.",
  'custom: {"id","type":"custom","title","items": string[]} for leftover lists such as certifications.',
  "Do not invent employers, schools, job titles, dates, credentials, or metrics that are not in the source.",
  "When a fact is missing, use an empty string or omit that item.",
  "Copy wording from the source. Do not add numbers.",
  "Include at least one section.",
].join(" ")

async function structureWithModel(text: string, key: string) {
  const { default: OpenAI } = await import("openai")
  const client = new OpenAI({ apiKey: key })
  const completion = await client.chat.completions.create({
    model: "gpt-4o",
    response_format: { type: "json_object" },
    temperature: 0,
    messages: [
      { role: "system", content: IMPORT_INSTRUCTIONS },
      { role: "user", content: text },
    ],
  })
  const raw = completion.choices[0]?.message?.content
  if (!raw) return null
  try {
    return coerceImportedContent(JSON.parse(raw) as unknown)
  } catch {
    return null
  }
}

export async function resumeContentFromExtractedText(text: string): Promise<ResumeContent> {
  const bounded = text.trim()
  const key = process.env.OPENAI_API_KEY
  if (key && bounded) {
    try {
      const structured = await structureWithModel(bounded.slice(0, 40_000), key)
      if (structured && importedContentHasSubstance(structured)) return structured
    } catch {
      // A missing or failing model still leaves the extracted text to import locally.
    }
  }
  return contentFromPlainText(bounded)
}
