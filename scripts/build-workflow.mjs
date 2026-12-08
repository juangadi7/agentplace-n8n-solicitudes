// Genera workflow/solicitudes-climatizacion.json (importable en n8n, sin secretos).
// node scripts/build-workflow.mjs
import { writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

const HOJA = 'Solicitudes'
const TABLA_FALLOS = 'fallos_solicitudes'
const CRED_SHEETS = { googleApi: { id: 'REEMPLAZAR', name: 'Google · cuenta de servicio demo' } }
const CRED_TG = { telegramApi: { id: 'REEMPLAZAR', name: 'Telegram · avisos demo' } }
const CRED_HDR = { httpHeaderAuth: { id: 'REEMPLAZAR', name: 'Agentplace · X-Webhook-Secret' } }

const nodes = []
const conn = {}
const node = (name, type, typeVersion, position, parameters, extra = {}) => {
  nodes.push({ id: randomUUID(), name, type, typeVersion, position, parameters, ...extra })
  return name
}
// enlaza from (salida idx) -> to
const link = (from, to, out = 0) => {
  conn[from] ??= { main: [] }
  while (conn[from].main.length <= out) conn[from].main.push([])
  conn[from].main[out].push({ node: to, type: 'main', index: 0 })
}
const code = (name, pos, js, extra) => node(name, 'n8n-nodes-base.code', 2, pos, { jsCode: js }, extra)
const ifNode = (name, pos, expr) => node(name, 'n8n-nodes-base.if', 2.2, pos, {
  conditions: {
    options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
    conditions: [{ id: randomUUID(), leftValue: expr, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
    combinator: 'and',
  },
  options: {},
})
const respond = (name, pos, body, status = 200) => node(name, 'n8n-nodes-base.respondToWebhook', 1.1, pos, {
  respondWith: 'json', responseBody: `={{ JSON.stringify(${body}) }}`, options: { responseCode: status },
})
const doc = { __rl: true, mode: 'id', value: "={{ $('Config').first().json.sheet_id }}" }
const sheet = { __rl: true, mode: 'name', value: HOJA }
const col = (id) => ({ id, displayName: id, required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true })
const COLS = ['request_id', 'recibida', 'nombre', 'contacto', 'localidad', 'servicio', 'descripcion', 'confirmada', 'aviso', 'aviso_enviado', 'ultimo_error']
const V = (k) => `={{ $('Decidir').first().json.${k} }}`

// ---------- 1. Entrada
node('Webhook', 'n8n-nodes-base.webhook', 2, [0, 300], {
  httpMethod: 'POST', path: 'climatizacion/solicitud', authentication: 'headerAuth', responseMode: 'responseNode', options: {},
}, { webhookId: randomUUID(), credentials: CRED_HDR })

code('Config', [220, 300], `// Rellena estos dos valores después de importar (no son secretos).
return [{ json: {
  sheet_id: 'PEGA_AQUI_EL_ID_DE_LA_HOJA',
  chat_id: 'PEGA_AQUI_TU_CHAT_ID',
} }]`)

code('Validar', [440, 300], `// Normaliza y valida la solicitud que envía el agente.
const b = $('Webhook').first().json.body || {}
const s = (v) => (typeof v === 'string' ? v.trim() : '')
const sinTilde = (t) => t.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase()
// Acepta los valores en español y los enum en inglés que envía la herramienta de Agentplace
const SERVICIOS = { instalacion: 'instalación', reparacion: 'reparación', mantenimiento: 'mantenimiento', otro: 'otro', installation: 'instalación', repair: 'reparación', maintenance: 'mantenimiento', other: 'otro' }
const d = {
  request_id: s(b.request_id).toUpperCase(),
  name: s(b.name).slice(0, 120),
  contact: s(b.contact).slice(0, 120),
  town: s(b.town).slice(0, 120),
  service_type: SERVICIOS[sinTilde(s(b.service_type))] || '',
  description: s(b.description).slice(0, 1000),
  confirmed_at: s(b.confirmed_at),
}
// Límite de uso para la demo pública: como mucho LIMITE solicitudes válidas por hora.
// Los datos estáticos se guardan al terminar cada ejecución; con N8N_CONCURRENCY_PRODUCTION_LIMIT=1 no hay carreras.
const LIMITE = 30
const st = $getWorkflowStaticData('global')
const ahora = Date.now()
st.envios = (st.envios || []).filter((t) => ahora - t < 3600e3)
const errors = []
if (!/^SR-\\d{8}-[A-Z0-9]{8}$/.test(d.request_id)) errors.push('request_id')
for (const k of ['name', 'contact', 'town', 'service_type', 'description']) if (!d[k]) errors.push(k)
const limitada = errors.length === 0 && st.envios.length >= LIMITE
if (errors.length === 0 && !limitada) st.envios.push(ahora)
return [{ json: { ok: errors.length === 0 && !limitada, limitada, errors, ...d, received_at: new Date().toISOString() } }]`)

ifNode('¿Válida?', [660, 300], '={{ $json.ok }}')
ifNode('¿Límite alcanzado?', [880, 640], '={{ $json.limitada }}')
respond('Responder: ocupado', [1100, 760], `{ received: false, status: 'busy', request_id: $('Validar').first().json.request_id, retry_with_same_id: true, retry_after_minutes: 10 }`, 429)
respond('Responder: inválida', [1100, 640], `{ received: false, status: 'invalid', request_id: $('Validar').first().json.request_id || null, errors: $('Validar').first().json.errors }`, 400)

// ---------- 2. ¿Existe ya?
node('Buscar en Sheets', 'n8n-nodes-base.googleSheets', 4.5, [880, 200], {
  authentication: 'serviceAccount', operation: 'read', documentId: doc, sheetName: sheet,
  filtersUI: { values: [{ lookupColumn: 'request_id', lookupValue: "={{ $('Validar').first().json.request_id }}" }] },
  options: {},
}, { credentials: CRED_SHEETS, alwaysOutputData: true, onError: 'continueRegularOutput' })
// Con alwaysOutputData, la salida de error de n8n disparaba también la rama normal (lectura fallida = «no existe»).
// Por eso el error sale por la salida normal y se desvía aquí antes de decidir nada.
ifNode('¿Error al buscar?', [1100, 300], '={{ !!$json.error }}')

code('Decidir', [1100, 100], `// Decide qué falta: crear la fila, solo avisar, o nada (repetición completa).
const v = $('Validar').first().json
const filas = $('Buscar en Sheets').all().map((i) => i.json).filter((r) => String(r.request_id || '').toUpperCase() === v.request_id)
const existe = filas.length > 0
const avisoPrevio = existe ? String(filas[0].aviso || '') : ''
// El aviso va a un canal público: el contacto sale oculto (la hoja privada guarda el dato completo).
const ocultar = (c) => {
  const t = String(c)
  if (t.includes('@')) { const [u, dom] = t.split('@'); return u.slice(0, 1) + '•••@' + dom }
  const dig = t.replace(/\\D/g, '')
  if (dig.length < 6) return '•••'
  return (t.trim().startsWith('+') ? '+' : '') + dig.slice(0, 2) + ' ••• ••• ' + dig.slice(-2)
}
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const aviso_txt = [
  '<b>Nueva solicitud de servicio</b> (demo, datos ficticios)',
  '<b>ID:</b> ' + esc(v.request_id),
  '<b>Servicio:</b> ' + esc(v.service_type) + ' · ' + esc(v.town),
  '<b>Cliente:</b> ' + esc(v.name) + ' · ' + esc(ocultar(v.contact)),
  '<b>Descripción:</b> ' + esc(v.description),
].join('\\n')
return [{ json: { ...v, existe, filas_con_este_id: filas.length, aviso_previo: avisoPrevio, aviso_txt } }]`)

ifNode('¿Ya existe?', [1320, 100], '={{ $json.existe }}')
ifNode('¿Aviso ya enviado?', [1540, 0], "={{ $json.aviso_previo === 'enviado' }}")
respond('Responder: repetida', [1760, -100], `{ received: true, status: 'registered', request_id: $('Decidir').first().json.request_id, duplicate: true, notified: true }`)

// ---------- 3. Crear la fila (solo si no existía)
node('Crear fila', 'n8n-nodes-base.googleSheets', 4.5, [1540, 200], {
  authentication: 'serviceAccount', operation: 'append', documentId: doc, sheetName: sheet,
  columns: {
    mappingMode: 'defineBelow',
    value: {
      request_id: V('request_id'), recibida: V('received_at'), nombre: V('name'), contacto: V('contact'),
      localidad: V('town'), servicio: V('service_type'), descripcion: V('description'), confirmada: V('confirmed_at'),
      aviso: 'pendiente', aviso_enviado: '', ultimo_error: '',
    },
    matchingColumns: [], schema: COLS.map(col),
  },
  options: { cellFormat: 'RAW' }, // RAW: '+34…' o '=…' se guardan como texto, nunca como fórmula
}, { credentials: CRED_SHEETS, onError: 'continueErrorOutput' })

// ---------- 4. Aviso por Telegram (fila nueva, o fila existente cuyo aviso falló)
node('Avisar por Telegram', 'n8n-nodes-base.telegram', 1.2, [1980, 100], {
  chatId: "={{ $('Config').first().json.chat_id }}", text: V('aviso_txt'),
  additionalFields: { parse_mode: 'HTML', appendAttribution: false },
}, { credentials: CRED_TG, onError: 'continueErrorOutput' })

const update = (name, pos, values) => node(name, 'n8n-nodes-base.googleSheets', 4.5, pos, {
  authentication: 'serviceAccount', operation: 'update', documentId: doc, sheetName: sheet,
  columns: { mappingMode: 'defineBelow', value: { request_id: V('request_id'), ...values }, matchingColumns: ['request_id'], schema: COLS.map(col) },
  options: { cellFormat: 'RAW' },
}, { credentials: CRED_SHEETS, onError: 'continueRegularOutput' })

update('Marcar aviso enviado', [2200, 0], { aviso: 'enviado', aviso_enviado: '={{ $now.toUTC().toISO() }}', ultimo_error: '' })
respond('Responder: registrada', [2420, 0], `{ received: true, status: 'registered', request_id: $('Decidir').first().json.request_id, duplicate: $('Decidir').first().json.existe, notified: true }`)

update('Marcar aviso fallido', [2200, 220], { aviso: 'fallido', ultimo_error: "={{ 'telegram: ' + ($('Avisar por Telegram').first().json.error?.message || $('Avisar por Telegram').first().json.error || 'error') }}" })

// ---------- 5. Registro de fallos (Data Table local de n8n, no depende de Google)
const cadenaFallo = (prefijo, y, pasoJs, respuesta, status) => {
  const prep = code(`${prefijo} · preparar`, [0, 0], `// Prepara la fila del registro de fallos.
let e = $input.first().json
const v = $('Validar').first().json
${pasoJs}
return [{ json: {
  request_id: v.request_id, paso, fecha: new Date().toISOString(),
  error: String(e.error?.message || e.error || e.message || 'error desconocido').slice(0, 500),
  payload: JSON.stringify({ request_id: v.request_id, name: v.name, contact: v.contact, town: v.town, service_type: v.service_type, description: v.description, confirmed_at: v.confirmed_at }),
} }]`)
  const tabla = node(`${prefijo} · asegurar tabla`, 'n8n-nodes-base.dataTable', 1.1, [0, 0], {
    resource: 'table', operation: 'create', tableName: TABLA_FALLOS,
    columns: { column: ['request_id', 'paso', 'fecha', 'error', 'payload'].map((name) => ({ name, type: 'string' })) },
    options: { createIfNotExists: true },
  }, { onError: 'continueRegularOutput' })
  const fila = code(`${prefijo} · fila`, [0, 0], `return [{ json: $('${prefijo} · preparar').first().json }]`)
  const ins = node(`${prefijo} · guardar`, 'n8n-nodes-base.dataTable', 1.1, [0, 0], {
    resource: 'row', operation: 'insert', dataTableId: { __rl: true, mode: 'name', value: TABLA_FALLOS },
    columns: { mappingMode: 'autoMapInputData', value: {}, matchingColumns: [], schema: [] }, options: {},
  }, { onError: 'continueRegularOutput' })
  const resp = respond(`Responder: ${prefijo.toLowerCase()}`, [0, 0], respuesta, status)
  ;[prep, tabla, fila, ins, resp].forEach((n, i) => { nodes.find((x) => x.name === n).position = [i === 0 ? 1100 + 0 : 1100 + i * 220, y] })
  link(prep, tabla); link(tabla, fila); link(fila, ins); link(ins, resp)
  return prep
}
const falloSheets = cadenaFallo('Fallo Sheets', 520,
  `const paso = $prevNode.name === 'Crear fila' ? 'google_sheets_guardar' : 'google_sheets_buscar' // $prevNode = nodo que envió el error`,
  `{ received: false, status: 'not_registered', request_id: $('Validar').first().json.request_id, retry_with_same_id: true }`, 503)
const falloTg = cadenaFallo('Fallo Telegram', 380, `const paso = 'telegram'
e = $('Avisar por Telegram').first().json`,
  `{ received: true, status: 'registered', request_id: $('Validar').first().json.request_id, duplicate: $('Decidir').first().json.existe, notified: false, retry_with_same_id: true }`)
// coloca la cadena de Telegram a la derecha
nodes.filter((n) => n.name.startsWith('Fallo Telegram') || n.name === 'Responder: fallo telegram').forEach((n, i) => { n.position = [2420 + i * 220, 220] })
nodes.filter((n) => n.name.startsWith('Fallo Sheets') || n.name === 'Responder: fallo sheets').forEach((n, i) => { n.position = [1100 + i * 220, 520] })

// ---------- conexiones
link('Webhook', 'Config'); link('Config', 'Validar'); link('Validar', '¿Válida?')
link('¿Válida?', 'Buscar en Sheets', 0); link('¿Válida?', '¿Límite alcanzado?', 1)
link('¿Límite alcanzado?', 'Responder: ocupado', 0); link('¿Límite alcanzado?', 'Responder: inválida', 1)
link('Buscar en Sheets', '¿Error al buscar?'); link('¿Error al buscar?', falloSheets, 0); link('¿Error al buscar?', 'Decidir', 1)
link('Decidir', '¿Ya existe?')
link('¿Ya existe?', '¿Aviso ya enviado?', 0); link('¿Ya existe?', 'Crear fila', 1)
link('¿Aviso ya enviado?', 'Responder: repetida', 0); link('¿Aviso ya enviado?', 'Avisar por Telegram', 1)
link('Crear fila', 'Avisar por Telegram', 0); link('Crear fila', falloSheets, 1)
link('Avisar por Telegram', 'Marcar aviso enviado', 0); link('Avisar por Telegram', 'Marcar aviso fallido', 1)
link('Marcar aviso enviado', 'Responder: registrada')
link('Marcar aviso fallido', falloTg)

const wf = {
  name: 'Solicitudes de climatización · Agentplace (demo)',
  nodes, connections: conn,
  settings: { executionOrder: 'v1', saveDataErrorExecution: 'all', saveDataSuccessExecution: 'all' },
}
writeFileSync('workflow/solicitudes-climatizacion.json', JSON.stringify(wf, null, 2) + '\n')
console.log(`OK · ${nodes.length} nodos`)
