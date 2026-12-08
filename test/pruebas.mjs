// Pruebas de la demo. Datos ficticios. El secreto se lee de la variable de entorno, nunca del código.
//   $env:WEBHOOK_URL = "https://<tu-tunel>/webhook/climatizacion/solicitud"
//   $env:WEBHOOK_SECRET = "<el valor que pusiste en n8n>"
//   node test/pruebas.mjs nueva | repetir | nueva-id | concurrencia
//
// nueva        crea un request_id nuevo, lo guarda en test/ultimo-id.txt y envía
// repetir      reenvía EXACTAMENTE la última solicitud (mismo request_id y mismos datos)
// concurrencia crea un request_id nuevo y envía dos veces a la vez
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs'

// Si no hay variables de entorno: la URL sale de tunel.log y el secreto de ~/.secretos (nunca se imprime).
import { homedir } from 'node:os'
import { join } from 'node:path'
function urlDelTunel() {
  try {
    const m = readFileSync(new URL('../tunel.log', import.meta.url), 'utf8').match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)
    return m ? m[0] + '/webhook/climatizacion/solicitud' : ''
  } catch { return '' }
}
function secretoGuardado() {
  try { return readFileSync(join(homedir(), '.secretos', 'webhook-secreto-agentplace.txt'), 'utf8').trim() } catch { return '' }
}
const URL_ = process.env.WEBHOOK_URL || urlDelTunel()
const SECRET = process.env.WEBHOOK_SECRET || secretoGuardado()
if (!URL_ || !SECRET) { console.error('Falta la URL del túnel o el secreto (ejecuta antes 2-arrancar-tunel y 3-crear-secreto)'); process.exit(1) }
console.log('Enviando a ' + URL_)

const ULTIMA = new URL('./ultima-solicitud.json', import.meta.url)
const LOG = new URL('./resultados.jsonl', import.meta.url)
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // sin 0/O ni 1/I para poder dictarlo

// Mismo formato que genera la herramienta del agente: SR-AAAAMMDD-XXXXXXXX
function nuevoId() {
  const fecha = new Date().toISOString().slice(0, 10).replaceAll('-', '')
  const b = randomBytes(8)
  return `SR-${fecha}-${[...b].map((x) => ABC[x % ABC.length]).join('')}`
}

const FICTICIAS = [
  { name: 'Laura Prueba', contact: '+34 600 000 001', town: 'Dos Hermanas', service_type: 'reparación', description: 'El split del salón no enfría y gotea agua.' },
  { name: 'Marcos Ejemplo', contact: 'marcos@ejemplo.test', town: 'Mairena del Aljarafe', service_type: 'instalación', description: 'Quiero presupuesto para un aire en un dormitorio de 12 m².' },
  { name: 'Ana Ficticia', contact: '+34 600 000 003', town: 'Sevilla', service_type: 'mantenimiento', description: 'Revisión anual de dos equipos antes del verano.' },
]

async function enviar(solicitud, etiqueta) {
  const t0 = Date.now()
  let status = 0, cuerpo
  try {
    const r = await fetch(URL_, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Webhook-Secret': SECRET }, body: JSON.stringify(solicitud) })
    status = r.status
    const txt = await r.text()
    try { cuerpo = JSON.parse(txt) } catch { cuerpo = txt }
  } catch (e) { cuerpo = { error_red: e.message } }
  const fila = { cuando: new Date().toISOString(), prueba: etiqueta, request_id: solicitud.request_id, http: status, ms: Date.now() - t0, respuesta: cuerpo }
  appendFileSync(LOG, JSON.stringify(fila) + '\n')
  console.log(`${etiqueta.padEnd(14)} ${solicitud.request_id}  HTTP ${status}  ${fila.ms} ms\n  ${JSON.stringify(cuerpo)}`)
  return fila
}

const modo = process.argv[2]
if (modo === 'nueva' || modo === 'concurrencia') {
  const base = FICTICIAS[Math.floor(Math.random() * FICTICIAS.length)]
  const s = { request_id: nuevoId(), ...base, confirmed_at: new Date().toISOString() }
  writeFileSync(ULTIMA, JSON.stringify(s, null, 2))
  if (modo === 'nueva') await enviar(s, 'nueva')
  else await Promise.all([enviar(s, 'concurrente A'), enviar(s, 'concurrente B')])
} else if (modo === 'repetir') {
  if (!existsSync(ULTIMA)) { console.error('Primero ejecuta: node test/pruebas.mjs nueva'); process.exit(1) }
  await enviar(JSON.parse(readFileSync(ULTIMA, 'utf8')), 'repetir')
} else {
  console.log('Uso: node test/pruebas.mjs nueva | repetir | concurrencia')
}
