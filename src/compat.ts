/** Celulares com o WebView do Android desatualizado não têm algumas funções do navegador. Estas cobrem as que o app usa. */
const g = globalThis as Record<string, unknown>

if (typeof g.structuredClone !== 'function') {
  const copiar = (v: unknown, vistos = new Map<object, unknown>()): unknown => {
    if (v === null || typeof v !== 'object') return v
    if (vistos.has(v)) return vistos.get(v)
    if (v instanceof Date) return new Date(v.getTime())
    if (v instanceof Map) { const m = new Map(); vistos.set(v, m); v.forEach((x, k) => m.set(copiar(k, vistos), copiar(x, vistos))); return m }
    if (v instanceof Set) { const s = new Set(); vistos.set(v, s); v.forEach((x) => s.add(copiar(x, vistos))); return s }
    if (Array.isArray(v)) { const a: unknown[] = []; vistos.set(v, a); v.forEach((x, i) => { a[i] = copiar(x, vistos) }); return a }
    const o: Record<string, unknown> = {}
    vistos.set(v, o)
    for (const k of Object.keys(v)) o[k] = copiar((v as Record<string, unknown>)[k], vistos)
    return o
  }
  g.structuredClone = (v: unknown) => copiar(v)
}

if (typeof crypto !== 'undefined' && typeof crypto.randomUUID !== 'function') {
  Object.defineProperty(crypto, 'randomUUID', {
    configurable: true,
    value: (): string => {
      const b = crypto.getRandomValues(new Uint8Array(16))
      b[6] = (b[6]! & 0x0f) | 0x40
      b[8] = (b[8]! & 0x3f) | 0x80
      const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
    },
  })
}

if (!Array.prototype.at) {
  Object.defineProperty(Array.prototype, 'at', { configurable: true, writable: true, value: function (this: unknown[], i: number) { const n = Math.trunc(i) || 0; return this[n < 0 ? this.length + n : n] } })
}

if (!String.prototype.replaceAll) {
  Object.defineProperty(String.prototype, 'replaceAll', { configurable: true, writable: true, value: function (this: string, a: string | RegExp, b: string) { return typeof a === 'string' ? this.split(a).join(b) : this.replace(new RegExp(a.source, a.flags.includes('g') ? a.flags : a.flags + 'g'), b) } })
}
