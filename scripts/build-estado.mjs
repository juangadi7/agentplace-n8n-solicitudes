// Genera workflow/estado-en-vivo.json: endpoint público de solo lectura para la página de la demo.
// GET /webhook/demo/estado -> últimas ejecuciones del workflow de solicitudes, con datos personales ocultos.
// node scripts/build-estado.mjs
import { writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

const ORIGEN = 'https://juangadi7.github.io'
const CRED_API = { httpHeaderAuth: { id: 'REEMPLAZAR', name: 'n8n API · solo lectura demo' } }

const nodes = [
  {
    id: randomUUID(), name: 'Webhook estado', type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [0, 0],
    webhookId: randomUUID(),
    parameters: { httpMethod: 'GET', path: 'demo/estado', responseMode: 'responseNode', options: { allowedOrigins: ORIGEN } },
  },
  {
    id: randomUUID(), name: 'Leer ejecuciones', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [220, 0],
    credentials: CRED_API,
    parameters: {
      url: 'http://127.0.0.1:5678/api/v1/executions', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendQuery: true, queryParameters: { parameters: [{ name: 'includeData', value: 'true' }, { name: 'limit', value: '12' }] },
      options: { timeout: 8000 },
    },
  },
  {
    id: randomUUID(), name: 'Resumir y ocultar', type: 'n8n-nodes-base.code', typeVersion: 2, position: [440, 0],
    parameters: { jsCode: `// Convierte las ejecuciones en un resumen público: pasos con sus tiempos reales,
// fila de la hoja y aviso de Telegram. Nunca sale el contacto completo ni los secretos.
const raw = $input.first().json
const lista = Array.isArray(raw.data) ? raw.data : []
const ocultar = (c) => {
  const t = String(c || '')
  if (!t) return ''
  if (t.includes('@')) { const [u, dom] = t.split('@'); return u.slice(0, 1) + '•••@' + dom }
  const dig = t.replace(/\\D/g, '')
  if (dig.length < 6) return '•••'
  return (t.trim().startsWith('+') ? '+' : '') + dig.slice(0, 2) + ' ••• ••• ' + dig.slice(-2)
}
const corta = (t, n) => { t = String(t || ''); return t.length > n ? t.slice(0, n - 1) + '…' : t }
const RESP = {
  'Responder: registrada': { status: 'registered', http: 200 },
  'Responder: repetida': { status: 'registered', http: 200, duplicate: true },
  'Responder: fallo telegram': { status: 'registered', http: 200, notified: false },
  'Responder: fallo sheets': { status: 'not_registered', http: 503 },
  'Responder: inválida': { status: 'invalid', http: 400 },
  'Responder: ocupado': { status: 'busy', http: 429 },
}
const out = []
for (const ex of lista) {
  const rd = ex.data?.resultData?.runData
  if (!rd || !rd['Validar']) continue // solo el workflow de solicitudes
  const t0 = new Date(ex.startedAt).getTime()
  const first = (n) => rd[n]?.[0]
  const j = (n) => first(n)?.data?.main?.flatMap((o) => o || [])?.[0]?.json
  const v = j('Validar') || {}
  const d = j('Decidir') || {}
  const steps = Object.entries(rd).map(([node, runs]) => {
    const r = runs[0] || {}
    // Solo cuenta como fallo el nodo que falló de verdad: los nodos de la rama de fallos
    // llevan el error del paso anterior en sus datos, pero ellos funcionaron bien.
    const servicio = /Sheets|fila|Telegram/.test(node) && !node.startsWith('Fallo')
    const dj = r.data?.main?.flat()?.[0]?.json
    const err = r.error?.message || (servicio && dj?.error ? (dj.error.message || String(dj.error)) : '')
    return { node, at: Math.max(0, (r.startTime || t0) - t0), ms: r.executionTime ?? 0, ok: r.executionStatus !== 'error' && !err, error: err ? corta(err, 140) : undefined }
  }).sort((a, b) => a.at - b.at)
  const respNode = Object.keys(rd).find((n) => n.startsWith('Responder:'))
  const resp = respNode ? { ...RESP[respNode] } : null
  if (resp) {
    resp.request_id = v.request_id || null
    if (resp.status === 'registered') { resp.duplicate = resp.duplicate ?? !!d.existe; resp.notified = resp.notified ?? true }
    if (resp.http !== 200 && resp.http !== 400) resp.retry_with_same_id = true
  }
  // La fila completa sale de «Crear fila» (o de la búsqueda si ya existía); la actualización del aviso solo trae esas columnas
  const base = j('Crear fila') || (d.existe ? first('Buscar en Sheets')?.data?.main?.[0]?.[0]?.json : null)
  const marca = j('Marcar aviso enviado') || j('Marcar aviso fallido')
  const filaRaw = base ? { ...base, ...(marca && !marca.error ? Object.fromEntries(Object.entries(marca).filter(([, x]) => x !== '' && x != null)) : {}) } : null
  const fila = filaRaw && !filaRaw.error ? {
    request_id: filaRaw.request_id, recibida: filaRaw.recibida, nombre: corta(filaRaw.nombre, 60), contacto: ocultar(filaRaw.contacto),
    localidad: corta(filaRaw.localidad, 60), servicio: filaRaw.servicio, descripcion: corta(filaRaw.descripcion, 160),
    aviso: filaRaw.aviso, aviso_enviado: filaRaw.aviso_enviado || '', ultimo_error: corta(filaRaw.ultimo_error, 100),
  } : null
  const tg = j('Avisar por Telegram')
  const telegram = rd['Avisar por Telegram'] ? (tg?.result?.message_id ? {
    sent: true, message_id: tg.result.message_id, chat: tg.result.chat?.username || null,
    text: corta(tg.result.text, 600), at: tg.result.date ? new Date(tg.result.date * 1000).toISOString() : null,
  } : { sent: false, error: corta(tg?.error?.message || tg?.error || 'error', 140) }) : null
  out.push({
    id: ex.id, status: ex.status, finished: !!ex.finished, startedAt: ex.startedAt, stoppedAt: ex.stoppedAt,
    ms: ex.stoppedAt ? new Date(ex.stoppedAt).getTime() - t0 : null,
    input: v.request_id ? {
      request_id: v.request_id, name: corta(v.name, 60), contact: ocultar(v.contact), town: corta(v.town, 60),
      service_type: v.service_type, description: corta(v.description, 160), confirmed_at: v.confirmed_at,
    } : null,
    decision: rd['Decidir'] ? { existe: !!d.existe, filas_con_este_id: d.filas_con_este_id ?? null, aviso_previo: d.aviso_previo || '' } : null,
    response: resp, steps, sheet: fila, telegram,
  })
  if (out.length >= 6) break
}
return [{ json: { ok: true, now: new Date().toISOString(), executions: out } }]` },
  },
  {
    id: randomUUID(), name: 'Responder estado', type: 'n8n-nodes-base.respondToWebhook', typeVersion: 1.1, position: [660, 0],
    parameters: {
      respondWith: 'json', responseBody: '={{ JSON.stringify($json) }}',
      options: { responseCode: 200, responseHeaders: { entries: [{ name: 'Cache-Control', value: 'no-store' }] } },
    },
  },
]
const connections = {
  'Webhook estado': { main: [[{ node: 'Leer ejecuciones', type: 'main', index: 0 }]] },
  'Leer ejecuciones': { main: [[{ node: 'Resumir y ocultar', type: 'main', index: 0 }]] },
  'Resumir y ocultar': { main: [[{ node: 'Responder estado', type: 'main', index: 0 }]] },
}
const wf = {
  name: 'Estado en vivo · demo pública',
  nodes, connections,
  // No guarda sus propias ejecuciones correctas: la página lo consulta cada pocos segundos.
  settings: { executionOrder: 'v1', saveDataSuccessExecution: 'none', saveDataErrorExecution: 'all', saveManualExecutions: false },
}
writeFileSync('workflow/estado-en-vivo.json', JSON.stringify(wf, null, 2) + '\n')
console.log('OK · estado-en-vivo.json')
