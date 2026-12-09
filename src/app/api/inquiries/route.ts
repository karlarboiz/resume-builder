import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/db"
import { notifyInquiryOwner } from "@/lib/inquiry-mail"
import { getCurrentUser } from "@/lib/session"
import { safeEqual, shareCookieName, signValue } from "@/lib/share"

const payloadSchema = z.object({
  slug: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  email: z.email(),
  message: z.string().trim().min(1).max(4000),
})

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const parsed = payloadSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: "Add your name, a valid email, and a message." }, { status: 400 })
  }

  const resume = await prisma.resume.findUnique({
    where: { slug: parsed.data.slug },
    include: { user: { select: { email: true } } },
  })
  if (!resume || !resume.isPublic) {
    return NextResponse.json({ error: "This resume is not accepting messages." }, { status: 404 })
  }

  if (resume.sharePasswordHash) {
    const user = await getCurrentUser()
    const isOwner = user?.id === resume.userId
    if (!isOwner) {
      const cookieStore = await cookies()
      const token = cookieStore.get(shareCookieName(resume.id))?.value || ""
      if (!safeEqual(token, signValue("share", resume.id))) {
        return NextResponse.json({ error: "This link is password protected." }, { status: 401 })
      }
    }
  }

  await prisma.inquiry.create({
    data: {
      resumeId: resume.id,
      name: parsed.data.name,
      email: parsed.data.email,
      message: parsed.data.message,
    },
  })

  try {
    await notifyInquiryOwner({
      ownerEmail: resume.user.email,
      resumeTitle: resume.title,
      senderName: parsed.data.name,
      senderEmail: parsed.data.email,
      message: parsed.data.message,
    })
  } catch (error) {
    console.error("Inquiry saved, but emailing the owner failed.", error)
  }

  return NextResponse.json({
    ok: true,
    message: "Message sent. The candidate sees it in their dashboard — their email stays hidden.",
  })
}
