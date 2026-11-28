// Saved data for the workspace app (the sandbox blocks browser storage). Values are JSON, kept on the server
// as <data>/ui-data/<name>.json. Importing this module also persists every form under `form-state` by default.
//   import { load, save } from './store.js'
//   const todos = await load('todos', [])
//   await save('todos', todos)
const url = (name) => `/ui-data/${encodeURIComponent(name)}`
const FORM_STATE_NAME = 'form-state'
const OMIT_INPUT_TYPES = new Set(['button', 'file', 'hidden', 'image', 'password', 'reset', 'submit'])
const boundRoots = new WeakMap()

export async function load(name, fallback = null) {
  const response = await fetch(url(name))
  if (response.status === 204) return fallback
  if (!response.ok) throw new Error(`load ${name}: HTTP ${response.status}`)
  return response.json()
}

export async function save(name, value) {
  const response = await fetch(url(name), { method: 'POST', body: JSON.stringify(value) })
  if (!response.ok) throw new Error(`save ${name}: HTTP ${response.status}`)
}

function formKey(form, index) {
  return form.getAttribute?.('name') || form.name || form.id || `form-${index}`
}

function fieldKey(field, index) {
  return field.name || field.id || `field-${index}`
}

function controlsIn(form) {
  return Array.from(form.querySelectorAll('input, textarea, select')).filter((field) => {
    const tag = field.tagName?.toLowerCase()
    if (tag === 'input') return !OMIT_INPUT_TYPES.has((field.type || 'text').toLowerCase())
    return tag === 'textarea' || tag === 'select'
  })
}

function fieldState(field) {
  const tag = field.tagName.toLowerCase()
  const type = tag === 'input' ? (field.type || 'text').toLowerCase() : tag
  if (type === 'checkbox' || type === 'radio') return { type, checked: Boolean(field.checked) }
  if (tag === 'select' && field.multiple) {
    return { type: 'select-multiple', values: Array.from(field.options).filter((option) => option.selected).map((option) => option.value) }
  }
  return { type: 'value', value: field.value }
}

function snapshot(forms) {
  const savedForms = {}
  forms.forEach((form, formIndex) => {
    const fields = {}
    controlsIn(form).forEach((field, fieldIndex) => {
      const key = fieldKey(field, fieldIndex)
      ;(fields[key] ??= []).push(fieldState(field))
    })
    savedForms[formKey(form, formIndex)] = fields
  })
  return { version: 1, forms: savedForms }
}

function restore(forms, saved) {
  if (!saved || saved.version !== 1 || !saved.forms || typeof saved.forms !== 'object') return
  forms.forEach((form, formIndex) => {
    const fields = saved.forms[formKey(form, formIndex)]
    if (!fields || typeof fields !== 'object') return
    const occurrences = {}
    controlsIn(form).forEach((field, fieldIndex) => {
      const key = fieldKey(field, fieldIndex)
      const occurrence = occurrences[key] ?? 0
      occurrences[key] = occurrence + 1
      const state = fields[key]?.[occurrence]
      if (!state) return
      const tag = field.tagName.toLowerCase()
      const type = tag === 'input' ? (field.type || 'text').toLowerCase() : tag
      if ((type === 'checkbox' || type === 'radio') && state.type === type) {
        field.checked = Boolean(state.checked)
      } else if (tag === 'select' && field.multiple && state.type === 'select-multiple') {
        const selected = new Set(state.values)
        Array.from(field.options).forEach((option) => { option.selected = selected.has(option.value) })
      } else if (state.type === 'value' && typeof state.value === 'string') {
        field.value = state.value
      }
    })
  })
}

/** Bind all forms in a document/root to one durable JSON file; importing this module calls it automatically. */
export function bindForms(root = document, name = FORM_STATE_NAME) {
  let roots = boundRoots.get(root)
  if (!roots) {
    roots = new Map()
    boundRoots.set(root, roots)
  }
  if (roots.has(name)) return roots.get(name)

  const forms = Array.from(root.querySelectorAll('form'))
  if (!forms.length) {
    const ready = Promise.resolve()
    roots.set(name, ready)
    return ready
  }

  let initialized = false
  let changedWhileLoading = false
  let queued = Promise.resolve()
  const persist = () => {
    const value = snapshot(forms)
    queued = queued.catch(() => {}).then(() => save(name, value)).catch((error) => {
      console.warn(`form persistence (${name}) failed`, error)
    })
  }
  const onChange = () => {
    if (!initialized) {
      changedWhileLoading = true
      return
    }
    persist()
  }
  for (const form of forms) {
    for (const field of controlsIn(form)) {
      field.addEventListener('input', onChange)
      field.addEventListener('change', onChange)
    }
  }

  const ready = load(name, { version: 1, forms: {} }).then((saved) => {
    if (!changedWhileLoading) restore(forms, saved)
    initialized = true
    if (changedWhileLoading) persist()
  }).catch((error) => {
    initialized = true
    console.warn(`form restore (${name}) failed`, error)
    if (changedWhileLoading) persist()
  })
  roots.set(name, ready)
  return ready
}

function bindWhenReady() {
  if (typeof document === 'undefined') return Promise.resolve()
  if (document.readyState !== 'loading') return bindForms(document)
  return new Promise((resolve) => {
    document.addEventListener('DOMContentLoaded', () => resolve(bindForms(document)), { once: true })
  })
}

export const formsReady = bindWhenReady()
