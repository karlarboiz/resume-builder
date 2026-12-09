export type PageBox = {
  id: string
  top: number
  height: number
}

export type PageBreakMap = Record<string, { spacer: number }>

export type PagePlan = {
  pages: number
  breaks: PageBreakMap
}

const MM_TO_PX = 96 / 25.4
const EPS = 0.75

export function pageContentHeightPx() {
  return (297 - 12 * 2) * MM_TO_PX
}

export function planPages(boxes: PageBox[], sheetHeight: number, pageHeight: number): PagePlan {
  const sorted = mergeRows(boxes.filter((box) => box.id && box.height > EPS))
  let shift = 0
  let pageStart = 0
  let pages = 1
  const breaks: PageBreakMap = {}

  const advanceTo = (y: number) => {
    while (y > pageStart + pageHeight + EPS) {
      pageStart += pageHeight
      pages += 1
    }
  }

  for (const box of sorted) {
    const top = box.top + shift
    advanceTo(top)
    const pageEnd = pageStart + pageHeight
    if (box.height > pageHeight + EPS) {
      advanceTo(top + box.height)
      continue
    }
    if (top + box.height > pageEnd + EPS && top > pageStart + EPS) {
      const spacer = Math.max(0, pageEnd - top)
      shift += spacer
      breaks[box.id] = { spacer }
      pageStart = pageEnd
      pages += 1
    }
  }

  advanceTo(sheetHeight + shift)
  return { pages: Math.max(1, pages), breaks }
}

function mergeRows(boxes: PageBox[]) {
  const sorted = [...boxes].sort((a, b) => a.top - b.top || a.height - b.height)
  const rows: PageBox[] = []
  for (const box of sorted) {
    const last = rows.at(-1)
    const bottom = box.top + box.height
    if (last && box.top < last.top + last.height - EPS) {
      last.height = Math.max(last.top + last.height, bottom) - last.top
      continue
    }
    rows.push({ ...box })
  }
  return rows
}

export function collectPageBoxes(sheet: HTMLElement, pageHeight: number) {
  const sheetTop = sheet.getBoundingClientRect().top
  const boxes: PageBox[] = []
  let sheetHeight = 0

  const push = (el: HTMLElement) => {
    const id = el.dataset.blockId
    if (!id) return
    const rect = el.getBoundingClientRect()
    boxes.push({ id, top: rect.top - sheetTop, height: rect.height })
  }

  const header = sheet.querySelector(":scope > header")
  if (header instanceof HTMLElement) {
    push(header)
    sheetHeight = Math.max(sheetHeight, header.getBoundingClientRect().bottom - sheetTop)
  }

  sheet.querySelectorAll(":scope > section").forEach((node) => {
    if (!(node instanceof HTMLElement)) return
    sheetHeight = Math.max(sheetHeight, node.getBoundingClientRect().bottom - sheetTop)
    if (node.getBoundingClientRect().height <= pageHeight + EPS) {
      push(node)
      return
    }
    node.querySelectorAll(":scope > [data-block-id]").forEach((child) => {
      if (child instanceof HTMLElement) push(child)
    })
  })

  return { boxes, sheetHeight }
}
