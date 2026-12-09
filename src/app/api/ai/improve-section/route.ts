import { NextResponse } from "next/server"
import { z } from "zod"
import { improveSection } from "@/lib/ai"
import { prisma } from "@/lib/db"
import { JOB_DESCRIPTION_MAX, sectionSchema } from "@/lib/resume"
import { getCurrentUser } from "@/lib/session"

const payloadSchema = z.object({
  sectionType: z.string().min(1),
  currentContent: z.unknown(),
  promptText: z.string().trim().min(1).max(2000),
  jobTarget: z.array(z.string()).max(12).default([]),
  jobDescription: z.union([z.string(), z.null()]).optional(),
  resumeId: z.string().trim().min(1).max(80).optional(),
})

function capJobDescription(value: string) {
  return value.slice(0, JOB_DESCRIPTION_MAX)
}

export async function POST(request: Request) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 })

  const body = await request.json().catch(() => null)
  const parsed = payloadSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: "Add a prompt before asking for a rewrite." }, { status: 400 })
  }

  const section = sectionSchema.safeParse(parsed.data.currentContent)
  if (!section.success || section.data.type !== parsed.data.sectionType) {
    return NextResponse.json({ error: "That section could not be read." }, { status: 400 })
  }

  const clientDescription = capJobDescription(
    typeof parsed.data.jobDescription === "string" ? parsed.data.jobDescription : "",
  )
  let jobDescription = clientDescription
  if (parsed.data.resumeId) {
    const owned = await prisma.resume.findFirst({
      where: { id: parsed.data.resumeId, userId: user.id },
      select: { jobDescription: true },
    })
    const saved = owned?.jobDescription?.trim()
    if (saved) jobDescription = capJobDescription(saved)
  }

  try {
    const result = await improveSection({
      section: section.data,
      promptText: parsed.data.promptText,
      jobTarget: parsed.data.jobTarget.length ? parsed.data.jobTarget : user.targetJobs,
      jobDescription,
    })
    return NextResponse.json(result)
  } catch (error) {
    const message = error instanceof Error ? error.message : "The rewrite failed."
    return NextResponse.json({ error: message }, { status: 502 })
  }
}
