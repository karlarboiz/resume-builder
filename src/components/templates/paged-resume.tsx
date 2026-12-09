"use client"

import { useLayoutEffect, useRef, useState } from "react"
import { ResumeTemplate } from "@/components/templates"
import { collectPageBoxes, pageContentHeightPx, planPages, type PageBreakMap, type PagePlan } from "@/lib/page-plan"
import type { SheetProps } from "@/components/templates/resume-sheet"

type PagedResumeProps = Omit<SheetProps, "templateId" | "pageBreaks"> & {
  templateId: string
  onPages?: (pages: number) => void
  signalReady?: boolean
}

function sameBreaks(left: PageBreakMap, right: PageBreakMap) {
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  if (leftKeys.length !== rightKeys.length) return false
  return leftKeys.every((key) => right[key] && Math.abs(left[key].spacer - right[key].spacer) <= 0.5)
}

export function PagedResume({ onPages, signalReady = false, ...templateProps }: PagedResumeProps) {
  const frameRef = useRef<HTMLDivElement>(null)
  const onPagesRef = useRef(onPages)
  onPagesRef.current = onPages
  const [plan, setPlan] = useState<PagePlan>({ pages: 1, breaks: {} })
  const layoutKey = JSON.stringify({
    templateId: templateProps.templateId,
    content: templateProps.content,
    accentColor: templateProps.accentColor,
    fontPairing: templateProps.fontPairing,
    lineHeight: templateProps.lineHeight,
    previewMode: templateProps.previewMode ?? false,
  })

  useLayoutEffect(() => {
    const frame = frameRef.current
    if (!frame) return
    let cancelled = false

    const measure = async () => {
      if (document.fonts?.ready) await document.fonts.ready
      if (cancelled) return
      const sheet = frame.querySelector(".sheet")
      if (!(sheet instanceof HTMLElement)) return
      const spacers = [...sheet.querySelectorAll<HTMLElement>(".page-spacer")]
      const marked = [...sheet.querySelectorAll<HTMLElement>(".starts-page")]
      spacers.forEach((spacer) => {
        spacer.style.display = "none"
      })
      marked.forEach((el) => el.classList.remove("starts-page"))
      let next: PagePlan
      try {
        const pageHeight = pageContentHeightPx()
        const collected = collectPageBoxes(sheet, pageHeight)
        next = planPages(collected.boxes, collected.sheetHeight, pageHeight)
      } finally {
        marked.forEach((el) => el.classList.add("starts-page"))
        spacers.forEach((spacer) => {
          spacer.style.display = ""
        })
      }
      if (cancelled) return
      if (next.pages !== plan.pages || !sameBreaks(next.breaks, plan.breaks)) {
        setPlan(next)
        return
      }
      const boxCount = frame.querySelectorAll(".page-box").length
      onPagesRef.current?.(Math.max(1, boxCount || next.pages))
      if (signalReady) document.documentElement.dataset.pdfReady = "true"
    }

    void measure()
    return () => {
      cancelled = true
    }
  }, [layoutKey, plan, signalReady])

  return (
    <div
      ref={frameRef}
      className="sheet-frame"
      data-page-count={plan.pages}
      style={{ ["--page-count" as string]: String(plan.pages) }}
    >
      <div className="page-guides" aria-hidden="true">
        {Array.from({ length: plan.pages }, (_, index) => (
          <div className="page-box" key={index} />
        ))}
      </div>
      <ResumeTemplate {...templateProps} pageBreaks={plan.breaks} />
    </div>
  )
}
