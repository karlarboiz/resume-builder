"use client"

import { useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"

export function ImportResumeButton() {
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")

  async function onFile(file: File | undefined) {
    if (!file) return
    setError("")
    setPending(true)
    const body = new FormData()
    body.set("file", file)
    try {
      const response = await fetch("/api/resume/import", { method: "POST", body })
      const data = (await response.json().catch(() => ({}))) as { id?: unknown; error?: unknown }
      if (!response.ok || typeof data.id !== "string") {
        setError(typeof data.error === "string" ? data.error : "Could not import that file.")
        setPending(false)
        return
      }
      router.push(`/editor/${data.id}`)
    } catch {
      setError("Could not import that file.")
      setPending(false)
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ""
          void onFile(file)
        }}
      />
      <Button type="button" variant="secondary" disabled={pending} onClick={() => inputRef.current?.click()}>
        {pending ? "Importing" : "Import resume"}
      </Button>
      {error ? <p className="max-w-xs text-sm text-clay">{error}</p> : null}
    </div>
  )
}
