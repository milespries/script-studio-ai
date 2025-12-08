import { useEffect, useMemo, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080'

const STORAGE_SCRIPTS_KEY = 'ssa.scripts.v2'
const STORAGE_CURRENT_ID_KEY = 'ssa.currentScriptId'
const STORAGE_SETTINGS_KEY = 'ssa.settings.v1'

type ScriptRecord = {
  id: string
  title: string
  content: string
  createdAt: string
  updatedAt: string
}

type SettingsState = {
  mode: 'demo' | 'custom'
  apiKey: string
  model: string
}

type GenerateResponse = {
  script: string
  mode?: 'demo' | 'custom'
  modelUsed?: string
}

type EditResponse = {
  replacement: string
  mode?: 'demo' | 'custom'
  modelUsed?: string
}

function loadInitialScripts(): ScriptRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_SCRIPTS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
  } catch (e) {
    console.error('Failed to load scripts:', e)
    return []
  }
}

function loadInitialCurrentId(): string | null {
  try {
    const raw = localStorage.getItem(STORAGE_CURRENT_ID_KEY)
    if (!raw) return null
    return raw
  } catch {
    return null
  }
}

function loadInitialSettings(): SettingsState {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY)
    if (!raw) {
      return {
        mode: 'demo',
        apiKey: '',
        model: '',
      }
    }
    const parsed = JSON.parse(raw)
    return {
      mode: parsed.mode === 'custom' ? 'custom' : 'demo',
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      model: typeof parsed.model === 'string' ? parsed.model : '',
    }
  } catch {
    return {
      mode: 'demo',
      apiKey: '',
      model: '',
    }
  }
}

export function ScriptStudioPage() {
  const [scripts, setScripts] = useState<ScriptRecord[]>(() =>
    loadInitialScripts(),
  )
  const [currentScriptId, setCurrentScriptId] = useState<string | null>(() =>
    loadInitialCurrentId(),
  )

  const [settings, setSettings] = useState<SettingsState>(() =>
    loadInitialSettings(),
  )

  const [prompt, setPrompt] = useState('')
  const [lengthMinutes, setLengthMinutes] = useState(3)
  const [script, setScript] = useState('')

  const [isGenerating, setIsGenerating] = useState(false)
  const [generateError, setGenerateError] = useState<string | null>(null)

  const scriptRef = useRef<HTMLTextAreaElement | null>(null)
  const [selectionStart, setSelectionStart] = useState<number | null>(null)
  const [selectionEnd, setSelectionEnd] = useState<number | null>(null)
  const [selectedText, setSelectedText] = useState('')
  const [editInstruction, setEditInstruction] = useState('')
  const [isEditing, setIsEditing] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  // Store entire script before last applied AI edit
  const [lastScript, setLastScript] = useState<string | null>(null)
  const canUndo = lastScript !== null

  const [pendingPreview, setPendingPreview] = useState<{
    original: string
    replacement: string
    start: number
    end: number
  } | null>(null)

  const [isScriptsModalOpen, setIsScriptsModalOpen] = useState(false)
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false)
  const [isRegenModalOpen, setIsRegenModalOpen] = useState(false)

  const [infoMessage, setInfoMessage] = useState<string | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SCRIPTS_KEY, JSON.stringify(scripts))
    } catch (e) {
      console.error('Failed to save scripts:', e)
    }
  }, [scripts])

  useEffect(() => {
    if (currentScriptId) {
      localStorage.setItem(STORAGE_CURRENT_ID_KEY, currentScriptId)
    } else {
      localStorage.removeItem(STORAGE_CURRENT_ID_KEY)
    }
  }, [currentScriptId])

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings))
    } catch (e) {
      console.error('Failed to save settings:', e)
    }
  }, [settings])

  useEffect(() => {
    if (!currentScriptId) return
    const record = scripts.find((s) => s.id === currentScriptId)
    if (record) {
      setScript(record.content)
      clearSelectionState()
      setLastScript(null) // clear undo when switching to a different script
    }
  }, [currentScriptId])

  const currentScript = useMemo(
    () => scripts.find((s) => s.id === currentScriptId) || null,
    [scripts, currentScriptId],
  )

  const hasSelection =
    selectionStart !== null &&
    selectionEnd !== null &&
    selectionStart !== selectionEnd &&
    !!selectedText

  const isCustomMode = settings.mode === 'custom'
  const showEditor = scripts.length > 0 || script.trim().length > 0

  function clearSelectionState() {
    setSelectionStart(null)
    setSelectionEnd(null)
    setSelectedText('')
    setEditInstruction('')
    setEditError(null)
    setPendingPreview(null)
  }

  function isScriptAreaEmpty() {
    return script.trim().length === 0
  }

  function updateSelectionFromTextarea() {
    const el = scriptRef.current
    if (!el) return

    const start = el.selectionStart
    const end = el.selectionEnd

    if (start === end) {
      clearSelectionState()
      return
    }

    const selected = el.value.slice(start, end)
    setSelectionStart(start)
    setSelectionEnd(end)
    setSelectedText(selected)
    setEditError(null)
  }

  function handleScriptSelect() {
    updateSelectionFromTextarea()
  }

  function handleScriptFocus() {
    if (
      scriptRef.current &&
      selectionStart !== null &&
      selectionEnd !== null &&
      selectionStart !== selectionEnd
    ) {
      scriptRef.current.setSelectionRange(selectionStart, selectionEnd)
    }
  }

  function handleScriptChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const value = e.target.value
    setScript(value)

    // Keep undo state; just clear selection/edit UI
    clearSelectionState()

    if (currentScriptId) {
      setScripts((prev) =>
        prev.map((s) =>
          s.id === currentScriptId
            ? { ...s, content: value, updatedAt: new Date().toISOString() }
            : s,
        ),
      )
    }
  }

  async function runGenerate(
    replaceCurrent: boolean = false,
  ): Promise<boolean> {
    setGenerateError(null)
    setInfoMessage(null)

    if (!prompt.trim()) {
      setGenerateError('Please enter a prompt for your script.')
      return false
    }

    if (isCustomMode && settings.apiKey.trim().length === 0) {
      setGenerateError(
        'Custom mode requires an OpenRouter API key in Settings.',
      )
      return false
    }

    try {
      setIsGenerating(true)

      const body: any = {
        prompt,
        lengthMinutes,
      }

      if (isCustomMode) {
        body.userApiKey = settings.apiKey.trim()
        if (settings.model.trim()) {
          body.userModel = settings.model.trim()
        }
      }

      const response = await fetch(`${API_BASE_URL}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

      if (!response.ok) {
        throw new Error('Failed to generate script')
      }

      const data: GenerateResponse = await response.json()

      const newScriptText = data.script ?? ''
      const now = new Date().toISOString()

      // If we’re regenerating from a blank script, reuse that record
      if (replaceCurrent && currentScript) {
        const isBlank = currentScript.content.trim().length === 0
        if (isBlank) {
          setScript(newScriptText)
          setScripts((prev) =>
            prev.map((s) =>
              s.id === currentScript.id
                ? { ...s, content: newScriptText, updatedAt: now }
                : s,
            ),
          )
          clearSelectionState()
          setLastScript(null)
        } else {
          // Non-blank current script: treat as a new version
          const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`
          const record: ScriptRecord = {
            id,
            title: 'Untitled script',
            content: newScriptText,
            createdAt: now,
            updatedAt: now,
          }
          setScript(newScriptText)
          setScripts((prev) => [record, ...prev])
          setCurrentScriptId(id)
          clearSelectionState()
          setLastScript(null)
        }
      } else {
        // Normal first-time generation: always new record
        const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`
        const record: ScriptRecord = {
          id,
          title: 'Untitled script',
          content: newScriptText,
          createdAt: now,
          updatedAt: now,
        }
        setScript(newScriptText)
        setScripts((prev) => [record, ...prev])
        setCurrentScriptId(id)
        clearSelectionState()
        setLastScript(null)
      }

      if (data.mode === 'demo') {
        setInfoMessage(
          `Generated with demo model${data.modelUsed ? ` (${data.modelUsed})` : ''}. Add your own OpenRouter key in Settings for more control.`,
        )
      } else if (data.mode === 'custom') {
        setInfoMessage(
          `Generated with your OpenRouter key${data.modelUsed ? ` (${data.modelUsed})` : ''}.`,
        )
      } else {
        setInfoMessage(null)
      }

      return true
    } catch (err: any) {
      console.error(err)
      setGenerateError(
        err.message || 'Something went wrong while generating the script.',
      )
      return false
    } finally {
      setIsGenerating(false)
    }
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault()
    await runGenerate(false)
  }

  async function handleRegenerate(e: React.FormEvent) {
    e.preventDefault()
    const ok = await runGenerate(true)
    if (ok) {
      setIsRegenModalOpen(false)
    }
  }

  async function handleEditSelection() {
    if (
      selectionStart === null ||
      selectionEnd === null ||
      !selectedText ||
      !script
    ) {
      return
    }

    if (!editInstruction.trim()) {
      setEditError('Please describe how you want to change the selected text.')
      return
    }

    if (isCustomMode && settings.apiKey.trim().length === 0) {
      setEditError('Custom mode requires an OpenRouter API key in Settings.')
      return
    }

    try {
      setIsEditing(true)
      setEditError(null)
      setInfoMessage(null)

      const body: any = {
        script,
        start: selectionStart,
        end: selectionEnd,
        selectedText,
        instruction: editInstruction,
      }

      if (isCustomMode) {
        body.userApiKey = settings.apiKey.trim()
        if (settings.model.trim()) {
          body.userModel = settings.model.trim()
        }
      }

      const response = await fetch(`${API_BASE_URL}/api/edit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

      if (!response.ok) {
        throw new Error('Failed to edit selection')
      }

      const data: EditResponse = await response.json()
      const replacement: string = data.replacement ?? selectedText

      setPendingPreview({
        original: selectedText,
        replacement,
        start: selectionStart,
        end: selectionEnd,
      })

      if (data.mode === 'demo') {
        setInfoMessage(
          `Edit generated with demo model${data.modelUsed ? ` (${data.modelUsed})` : ''}.`,
        )
      } else if (data.mode === 'custom') {
        setInfoMessage(
          `Edit generated with your OpenRouter key${data.modelUsed ? ` (${data.modelUsed})` : ''}.`,
        )
      } else {
        setInfoMessage(null)
      }
    } catch (err: any) {
      console.error(err)
      setEditError(
        err.message || 'Something went wrong while editing the selection.',
      )
    } finally {
      setIsEditing(false)
    }
  }

  function applyPendingPreview() {
    if (!pendingPreview) return

    const { start, end, replacement } = pendingPreview
    const before = script.slice(0, start)
    const after = script.slice(end)
    const updatedScript = before + replacement + after

    // Save full previous script for undo
    setLastScript(script)
    setScript(updatedScript)

    if (currentScriptId) {
      setScripts((prev) =>
        prev.map((s) =>
          s.id === currentScriptId
            ? {
                ...s,
                content: updatedScript,
                updatedAt: new Date().toISOString(),
              }
            : s,
        ),
      )
    }

    const newStart = start
    const newEnd = start + replacement.length

    setSelectionStart(newStart)
    setSelectionEnd(newEnd)
    setSelectedText(replacement)
    setEditInstruction('')
    setPendingPreview(null)

    const el = scriptRef.current
    if (el) {
      const previousScrollTop = el.scrollTop
      requestAnimationFrame(() => {
        el.focus()
        el.setSelectionRange(newStart, newEnd)
        el.scrollTop = previousScrollTop
      })
    }

    // Clear banner after applying so it doesn’t just live forever
    setInfoMessage(null)
  }

  function cancelPendingPreview() {
    setPendingPreview(null)
  }

  function handleUndoLastEdit() {
    if (!lastScript) return

    const previous = lastScript
    setScript(previous)
    setLastScript(null)
    clearSelectionState()

    if (currentScriptId) {
      setScripts((prev) =>
        prev.map((s) =>
          s.id === currentScriptId
            ? {
                ...s,
                content: previous,
                updatedAt: new Date().toISOString(),
              }
            : s,
        ),
      )
    }
  }

  function handleSelectScript(id: string) {
    setCurrentScriptId(id)
    setIsScriptsModalOpen(false)
    setInfoMessage(null)
  }

  function handleDeleteScript(id: string) {
    setScripts((prev) => prev.filter((s) => s.id !== id))
    if (currentScriptId === id) {
      setCurrentScriptId(null)
      setScript('')
      clearSelectionState()
      setLastScript(null)
      setInfoMessage(null)
    }
  }

  function handleNewScript() {
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`
    const now = new Date().toISOString()

    const record: ScriptRecord = {
      id,
      title: 'Untitled script',
      content: '',
      createdAt: now,
      updatedAt: now,
    }

    setScripts((prev) => [record, ...prev])
    setCurrentScriptId(id)
    setScript('')
    clearSelectionState()
    setLastScript(null)
    setPrompt('')
    setLengthMinutes(3)
    setIsScriptsModalOpen(false)
    setInfoMessage(null)
  }

  function handleSettingsChange(partial: Partial<SettingsState>) {
    setSettings((prev) => ({
      ...prev,
      ...partial,
    }))
  }

  const modeLabel = isCustomMode ? 'Custom (your OpenRouter key)' : 'Demo mode'
  const modeBadgeClass = isCustomMode
    ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/40'
    : 'bg-indigo-500/10 text-indigo-300 border-indigo-500/40'

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top nav */}
      <header className="border-b border-slate-800 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-semibold tracking-tight">
              Script Studio <span className="text-indigo-400">AI</span>
            </h1>
            <span
              className={
                'hidden rounded-full border px-2.5 py-1 text-[11px] font-medium sm:inline ' +
                modeBadgeClass
              }
            >
              {modeLabel}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsScriptsModalOpen(true)}
              className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:border-indigo-500 hover:text-indigo-300"
            >
              Scripts
            </button>
            <button
              type="button"
              onClick={() => setIsSettingsModalOpen(true)}
              className="rounded-md bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700"
            >
              Settings
            </button>
          </div>
        </div>
      </header>

      {/* Main layout */}
      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-4 md:py-6">
        {/* Generation panel only when there is no active script */}
        {!showEditor && (
          <section className="w-full md:w-2/3 md:self-center">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 shadow-sm">
              <h2 className="mb-2 text-sm font-semibold text-slate-200">
                Generate a script
              </h2>
              <p className="mb-3 text-xs text-slate-400">
                Describe your video and choose a rough length. Once generated,
                you&apos;ll refine specific lines in the editor.
              </p>

              <form className="space-y-3" onSubmit={handleGenerate}>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Prompt
                  </label>
                  <textarea
                    className="h-28 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                    placeholder="Explain your video idea, audience and tone..."
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <label className="font-medium text-slate-300">
                      Target length
                    </label>
                    <span className="text-slate-400">{lengthMinutes} min</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    value={lengthMinutes}
                    onChange={(e) => setLengthMinutes(Number(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                  <div className="mt-1 flex justify-between text-[10px] text-slate-500">
                    <span>Short hook</span>
                    <span>Longer explainer</span>
                  </div>
                </div>

                {generateError && (
                  <p className="rounded-md bg-red-950/40 px-2 py-1 text-xs text-red-300">
                    {generateError}
                  </p>
                )}

                {infoMessage && (
                  <p className="rounded-md bg-slate-800/70 px-2 py-1 text-[11px] text-slate-300">
                    {infoMessage}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={isGenerating}
                  className="flex w-full items-center justify-center rounded-lg bg-indigo-500 px-3 py-2 text-sm font-medium text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {isGenerating ? 'Generating…' : 'Generate script'}
                </button>

                <button
                  type="button"
                  onClick={handleNewScript}
                  className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-100 hover:border-slate-500"
                >
                  Skip for now – start with a blank script
                </button>
              </form>
            </div>
          </section>
        )}

        {/* Editor only once a script exists */}
        {showEditor && (
          <section className="w-full md:self-center">
            <div className="flex h-full flex-col rounded-xl border border-slate-800 bg-slate-900/70 p-4 shadow-sm">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-200">
                    Script editor
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Select any words or lines, describe the change, then approve
                    or reject the AI rewrite.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {currentScript && (
                    <input
                      className="max-w-[180px] rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100 outline-none focus:border-indigo-500"
                      value={currentScript.title}
                      onChange={(e) => {
                        const value =
                          e.target.value.trim().length === 0
                            ? 'Untitled script'
                            : e.target.value
                        setScripts((prev) =>
                          prev.map((s) =>
                            s.id === currentScript.id
                              ? {
                                  ...s,
                                  title: value,
                                  updatedAt: new Date().toISOString(),
                                }
                              : s,
                          ),
                        )
                      }}
                      placeholder="Untitled script"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setIsRegenModalOpen(true)}
                    className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 hover:border-indigo-500 hover:text-indigo-300"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span className="hidden sm:inline">Regenerate</span>
                  </button>
                  {canUndo && (
                    <button
                      type="button"
                      onClick={handleUndoLastEdit}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 hover:border-indigo-500 hover:text-indigo-300 disabled:cursor-not-allowed disabled:border-slate-800 disabled:text-slate-500"
                    >
                      Undo last edit
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1">
                <textarea
                  ref={scriptRef}
                  className="h-[260px] w-full resize-none rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 md:h-[420px]"
                  placeholder="Your generated script will appear here."
                  value={script}
                  onChange={handleScriptChange}
                  onSelect={handleScriptSelect}
                  onMouseUp={handleScriptSelect}
                  onKeyUp={handleScriptSelect}
                  onTouchEnd={handleScriptSelect}
                  onFocus={handleScriptFocus}
                />
              </div>

              <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                <span>
                  {isScriptAreaEmpty()
                    ? 'Paste or generate a script to get started.'
                    : hasSelection
                      ? 'Selection locked for AI edit.'
                      : 'Select text to open the edit tools.'}
                </span>
                <span>
                  {script.length
                    ? `${script.split(/\s+/).filter(Boolean).length} words`
                    : ''}
                </span>
              </div>

              {/* Preview panel */}
              {pendingPreview && (
                <div className="mt-3 space-y-2 rounded-lg border border-indigo-500/50 bg-slate-950/80 p-3 text-xs">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-indigo-200">
                      Review AI suggestion
                    </span>
                    <span className="text-[10px] text-slate-400">
                      Apply or discard before updating the script
                    </span>
                  </div>
                  <div className="grid gap-2 md:grid-cols-2">
                    <div>
                      <div className="mb-1 text-[11px] font-medium text-slate-300">
                        Before
                      </div>
                      <div className="max-h-20 overflow-y-auto rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-slate-200">
                        {pendingPreview.original}
                      </div>
                    </div>
                    <div>
                      <div className="mb-1 text-[11px] font-medium text-emerald-300">
                        After (AI suggestion)
                      </div>
                      <div className="max-h-20 overflow-y-auto rounded border border-emerald-500/50 bg-emerald-950/30 px-2 py-1 text-[11px] text-emerald-100">
                        {pendingPreview.replacement}
                      </div>
                    </div>
                  </div>

                  <div className="mt-2 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={cancelPendingPreview}
                      className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-medium text-slate-200 hover:border-slate-500"
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      onClick={applyPendingPreview}
                      className="rounded-md bg-emerald-500 px-3 py-1.5 text-[11px] font-medium text-slate-900 hover:bg-emerald-400"
                    >
                      Apply edit
                    </button>
                  </div>
                </div>
              )}

              {/* Edit tools */}
              {hasSelection && (
                <div className="mt-3 space-y-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
                  <div className="mb-1 text-[11px] font-medium text-slate-300">
                    Selected text
                  </div>
                  <div className="max-h-16 overflow-y-auto rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-slate-200">
                    {selectedText}
                  </div>

                  <div className="mt-2">
                    <label className="mb-1 block text-[11px] font-medium text-slate-300">
                      How should we change this?
                    </label>
                    <input
                      type="text"
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                      placeholder='e.g. "make it more casual and conversational"'
                      value={editInstruction}
                      onChange={(e) => setEditInstruction(e.target.value)}
                    />
                  </div>

                  {editError && (
                    <p className="rounded bg-red-950/40 px-2 py-1 text-[11px] text-red-300">
                      {editError}
                    </p>
                  )}

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => clearSelectionState()}
                      className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-medium text-slate-200 hover:border-slate-500"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleEditSelection}
                      disabled={isEditing}
                      className="rounded-md bg-indigo-500 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-70"
                    >
                      {isEditing ? 'Getting suggestion…' : 'Preview AI rewrite'}
                    </button>
                  </div>
                </div>
              )}

              {infoMessage && showEditor && (
                <p className="mt-3 rounded-md bg-slate-800/70 px-2 py-1 text-[11px] text-slate-300">
                  {infoMessage}
                </p>
              )}
            </div>
          </section>
        )}
      </main>

      {/* Scripts modal */}
      {isScriptsModalOpen && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/60 px-3">
          <div className="max-h-[80vh] w-full max-w-md rounded-xl border border-slate-800 bg-slate-950 p-4 shadow-lg">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">
                Script library
              </h2>
              <button
                type="button"
                onClick={() => setIsScriptsModalOpen(false)}
                className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 hover:border-slate-500"
              >
                Close
              </button>
            </div>
            <div className="mb-3 flex justify-between text-[11px]">
              <span className="text-slate-500">
                Scripts are stored locally in your browser.
              </span>
              <button
                type="button"
                onClick={handleNewScript}
                className="rounded-md bg-indigo-500 px-2 py-1 text-[11px] font-medium text-white hover:bg-indigo-400"
              >
                New script
              </button>
            </div>
            {scripts.length === 0 ? (
              <p className="text-xs text-slate-400">
                No saved scripts yet. Generate a script and it will appear here.
              </p>
            ) : (
              <div className="space-y-2 overflow-y-auto">
                {scripts.map((s) => (
                  <div
                    key={s.id}
                    className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                      s.id === currentScriptId
                        ? 'border-indigo-500/70 bg-indigo-950/40'
                        : 'border-slate-800 bg-slate-900/80 hover:border-slate-600'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectScript(s.id)}
                      className="flex-1 text-left"
                    >
                      <div className="mb-0.5 line-clamp-2 font-medium text-slate-100">
                        {s.title}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Updated{' '}
                        {new Date(s.updatedAt).toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteScript(s.id)}
                      className="rounded border border-red-900 bg-red-950/40 px-1.5 py-0.5 text-[10px] text-red-300 hover:bg-red-900/60"
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Settings modal */}
      {isSettingsModalOpen && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/60 px-3">
          <div className="w-full max-w-md rounded-xl border border-slate-800 bg-slate-950 p-4 shadow-lg">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">
                AI & API settings
              </h2>
              <button
                type="button"
                onClick={() => setIsSettingsModalOpen(false)}
                className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 hover:border-slate-500"
              >
                Close
              </button>
            </div>

            <div className="space-y-3 text-xs text-slate-200">
              <div>
                <div className="mb-1 text-[11px] font-medium text-slate-300">
                  Mode
                </div>
                <div className="space-y-1 rounded-lg border border-slate-800 bg-slate-900/70 p-2">
                  <label className="flex items-start gap-2 text-[11px]">
                    <input
                      type="radio"
                      className="mt-0.5"
                      checked={settings.mode === 'demo'}
                      onChange={() => handleSettingsChange({ mode: 'demo' })}
                    />
                    <span>
                      <span className="font-medium text-slate-100">
                        Demo mode
                      </span>
                      <span className="block text-slate-400">
                        Uses a shared OpenRouter key and fixed model (e.g.
                        openai/gpt-4.1). Good for quick testing, may be rate
                        limited.
                      </span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2 text-[11px]">
                    <input
                      type="radio"
                      className="mt-0.5"
                      checked={settings.mode === 'custom'}
                      onChange={() => handleSettingsChange({ mode: 'custom' })}
                    />
                    <span>
                      <span className="font-medium text-slate-100">
                        Custom (recommended)
                      </span>
                      <span className="block text-slate-400">
                        Use your own OpenRouter API key and choose any model
                        your account can access (default: openai/gpt-5.1). This
                        lets you control quality and cost.
                      </span>
                    </span>
                  </label>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-300">
                  OpenRouter API key
                </label>
                <input
                  type="password"
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  placeholder="sk-or-..."
                  value={settings.apiKey}
                  onChange={(e) =>
                    handleSettingsChange({ apiKey: e.target.value })
                  }
                />
                <p className="mt-1 text-[10px] text-slate-500">
                  Stored only in your browser (localStorage). Not sent anywhere
                  except with your requests to OpenRouter via this backend.
                </p>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-300">
                  Model (optional)
                </label>
                <input
                  type="text"
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  placeholder='e.g. "openai/gpt-5.1" or "meta-llama/llama-3.3-70b-instruct"'
                  value={settings.model}
                  onChange={(e) =>
                    handleSettingsChange({ model: e.target.value })
                  }
                />
                <p className="mt-1 text-[10px] text-slate-500">
                  If left blank, custom mode defaults to openai/gpt-5.1. Check
                  OpenRouter for model IDs and pricing.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Regenerate modal */}
      {isRegenModalOpen && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/60 px-3">
          <div className="w-full max-w-md rounded-xl border border-slate-800 bg-slate-950 p-4 shadow-lg">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">
                Regenerate script
              </h2>
              <button
                type="button"
                onClick={() => setIsRegenModalOpen(false)}
                className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 hover:border-slate-500"
              >
                Close
              </button>
            </div>
            <p className="mb-3 text-[11px] text-slate-400">
              Adjust the prompt or length and generate a new version. It will be
              saved as a separate script in your library, unless you are
              regenerating a blank script, in which case it reuses that slot.
            </p>
            <form className="space-y-3" onSubmit={handleRegenerate}>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Prompt
                </label>
                <textarea
                  className="h-24 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <label className="font-medium text-slate-300">
                    Target length
                  </label>
                  <span className="text-slate-400">{lengthMinutes} min</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={lengthMinutes}
                  onChange={(e) => setLengthMinutes(Number(e.target.value))}
                  className="w-full accent-indigo-500"
                />
              </div>
              {generateError && (
                <p className="rounded-md bg-red-950/40 px-2 py-1 text-xs text-red-300">
                  {generateError}
                </p>
              )}
              <button
                type="submit"
                disabled={isGenerating}
                className="flex w-full items-center justify-center rounded-lg bg-indigo-500 px-3 py-2 text-sm font-medium text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {isGenerating ? 'Generating…' : 'Generate new version'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
