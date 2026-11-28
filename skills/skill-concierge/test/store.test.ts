import assert from 'node:assert/strict'
import test from 'node:test'

class Control extends EventTarget {
  tagName: string
  type: string
  name: string
  id = ''
  value: string
  checked: boolean
  options: { value: string; selected: boolean }[]
  multiple = false

  constructor(tagName: string, name: string, value = '', type = '', checked = false,
    options: { value: string; selected: boolean }[] = []) {
    super()
    this.tagName = tagName.toUpperCase()
    this.type = type
    this.name = name
    this.value = value
    this.checked = checked
    this.options = options
  }
}

class Form {
  id = ''
  name = ''
  constructor(readonly controls: Control[]) {}
  querySelectorAll() { return this.controls }
}

class DocumentLike {
  readyState = 'complete'
  constructor(readonly forms: Form[]) {}
  querySelectorAll(selector: string) { return selector === 'form' ? this.forms : [] }
}

const turn = () => new Promise((resolve) => setTimeout(resolve, 0))

function controls() {
  const mode = new Control('select', 'mode', 'quick', '', false, [
    { value: 'quick', selected: true }, { value: 'careful', selected: false },
  ])
  const tags = new Control('select', 'tags', 'fast', '', false, [
    { value: 'fast', selected: true }, { value: 'thorough', selected: false },
  ])
  tags.multiple = true
  return [
    new Control('input', 'goal', 'draft', 'text'),
    new Control('textarea', 'notes', 'first note'),
    mode,
    tags,
    new Control('input', 'approved', 'yes', 'checkbox', false),
    new Control('input', 'choice', 'a', 'radio', true),
    new Control('input', 'choice', 'b', 'radio', false),
  ]
}

test('importing store.js automatically saves and restores form controls without data attributes', async () => {
  const oldDocument = (globalThis as any).document
  const oldFetch = globalThis.fetch
  const first = controls()
  const firstForm = new Form(first)
  const firstDocument = new DocumentLike([firstForm])
  let saved: unknown
  const requests: { url: string; method: string }[] = []
  ;(globalThis as any).document = firstDocument
  globalThis.fetch = async (input: any, init: any = {}) => {
    const method = init.method ?? 'GET'
    requests.push({ url: String(input), method })
    if (method === 'GET') return { status: 204, ok: true, json: async () => null } as Response
    saved = JSON.parse(init.body)
    return { ok: true, status: 200 } as Response
  }

  try {
    const firstModule = await import(`../template-ui/store.js?first=${Date.now()}`)
    await (firstModule as any).formsReady
    assert.ok(requests.some((request) => request.url === '/ui-data/form-state' && request.method === 'GET'))

    first[0].value = 'keep this request'
    first[1].value = 'multi-line\ncontext'
    first[2].value = 'careful'
    first[3].options[0].selected = false
    first[3].options[1].selected = true
    first[4].checked = true
    first[5].checked = false
    first[6].checked = true
    first[0].dispatchEvent(new Event('input'))
    await turn()
    assert.ok(requests.some((request) => request.url === '/ui-data/form-state' && request.method === 'POST'))
    const savedText = JSON.stringify(saved)
    for (const value of ['keep this request', 'multi-line\\ncontext', 'careful', 'approved', 'choice']) {
      assert.ok(savedText.includes(value), `saved form state includes ${value}`)
    }

    const second = controls()
    const secondForm = new Form(second)
    ;(globalThis as any).document = new DocumentLike([secondForm])
    globalThis.fetch = async (_input: any, init: any = {}) => {
      if (!init.method) return { status: 200, ok: true, json: async () => saved } as Response
      return { ok: true, status: 200 } as Response
    }
    const secondModule = await import(`../template-ui/store.js?second=${Date.now()}`)
    await (secondModule as any).formsReady

    assert.equal(second[0].value, 'keep this request')
    assert.equal(second[1].value, 'multi-line\ncontext')
    assert.equal(second[2].value, 'careful')
    assert.deepEqual(second[3].options.map((option) => option.selected), [false, true])
    assert.equal(second[4].checked, true)
    assert.equal(second[5].checked, false)
    assert.equal(second[6].checked, true)
  } finally {
    if (oldDocument === undefined) delete (globalThis as any).document
    else (globalThis as any).document = oldDocument
    globalThis.fetch = oldFetch
  }
})
