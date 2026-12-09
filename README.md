# Solicitudes sin duplicados · Agentplace + n8n

**Un agente de IA recoge solicitudes de servicio y n8n las registra en Google Sheets y avisa por Telegram, sin duplicados aunque el cliente reintente, falle Google, falle Telegram o lleguen dos envíos a la vez.**

### ▶ [Pruébalo en vivo](https://juangadi7.github.io/solicitudes/#vivo) · [Try it live (EN)](https://juangadi7.github.io/solicitudes/?lang=en#vivo)

Habla con el agente como si fueras un cliente y mira, al momento, cada nodo de n8n con su tiempo real, la fila que se escribe en Google Sheets y el aviso que llega al grupo público de Telegram [@brisaclima_demo](https://t.me/brisaclima_demo). Funciona 24/7 en servicios gratuitos, sin tarjeta y sin depender de ningún ordenador.

📄 **Informe de pruebas (en inglés):** [docs/test-report.pdf](docs/test-report.pdf)

![Demo en vivo: el chat del agente junto a la consola de n8n](docs/img/demo-en-vivo.gif)

## Arquitectura en la nube

```
Visitante ──► Agentplace (agente GPT-6 Luna)
                 │ herramienta de servidor: POST + X-Webhook-Secret + request_id
                 ▼
          n8n en Render (Docker, plan gratuito, Frankfurt)
           │ estado de n8n ──► Postgres en Supabase (TLS verificado con su CA)
           ├──► Google Sheets (cuenta de servicio)   fila por request_id
           ├──► Telegram (bot → grupo público)       aviso con el contacto oculto
           └──► GET /webhook/demo/estado ──► página del portfolio (consola en vivo, CORS)

GitHub Actions ── cada 10 min ──► /healthz   (Render duerme tras 15 min sin tráfico)
```

| Pieza | Dónde | Por qué |
|---|---|---|
| Despliegue | [`render.yaml`](render.yaml) + [`deploy/render/`](deploy/render) | Infraestructura como código. La clave de cifrado de n8n la genera Render; la contraseña de la base de datos va aparte en `DB_PASSWORD`. |
| Base de datos de n8n | Supabase (Postgres) | Gratis y sin límite de horas de cómputo. Conexión por el *session pooler* (IPv4) verificada con [`supabase-ca.crt`](deploy/render/supabase-ca.crt). |
| Mantener despierto | [`.github/workflows/mantener-despierto.yml`](.github/workflows/mantener-despierto.yml) | Un arranque en frío tarda ~1,5 min, más de lo que espera el agente. |
| Consola en vivo | [`workflow/estado-en-vivo.json`](workflow/estado-en-vivo.json) | Lee las últimas ejecuciones por la API de n8n y las publica **resumidas y con el contacto oculto**. |
| Subir credenciales | [`herramientas-windows/7-subir-a-la-nube.ps1`](herramientas-windows/7-subir-a-la-nube.ps1) | Lee las claves de archivos locales y las sube por la API de n8n: nunca se teclean ni salen por pantalla. |

Protecciones de la demo pública: límite de 30 solicitudes por hora, teléfono y correo ocultos en todo lo público (página y Telegram) y grupo de Telegram de solo lectura.

> **English summary.** **[Try it live](https://juangadi7.github.io/solicitudes/?lang=en#vivo)**: chat with the agent and watch every n8n node, the Google Sheets row and the Telegram alert in real time. It runs 24/7 on free tiers: n8n on Render (deployed from `render.yaml`), its Postgres on Supabase, kept awake by GitHub Actions. An Agentplace agent (GPT-6 Luna) collects service requests for a fictional air-conditioning company and, after the visitor confirms, a server-side tool POSTs them to an n8n webhook with a stable `request_id`. n8n looks the ID up in Google Sheets, creates the row only if it doesn't exist, sends a Telegram notification only if one hasn't been sent, and returns a JSON status. The agent says "registered" only when n8n confirms it. Tested end to end against the live services with 9 scenarios, including breaking Sheets and Telegram on purpose and two simultaneous submissions of the same ID. Full results and limitations: [docs/test-report.md](docs/test-report.md).

## Qué hace

1. **El agente** (Agentplace, modelo gratuito GPT-6 Luna) pide nombre, contacto, localidad, tipo de servicio y una descripción. Enseña un resumen y **no envía nada hasta que el cliente confirma**.
2. **Una herramienta de servidor** genera el `request_id` (`SR-AAAAMMDD-XXXXXXXX`, aleatorio criptográfico, nunca lo inventa el modelo) y lo envía a n8n con una cabecera secreta. En un reintento reutiliza el mismo ID; una solicitud nueva lleva otro.
3. **n8n** valida, busca el ID en Google Sheets y hace solo lo que falta:

   | Lo que encuentra | Lo que hace |
   |---|---|
   | El ID no existe | Crea la fila, avisa por Telegram y marca el aviso como enviado |
   | Existe y el aviso salió | Nada (respuesta `duplicate: true`) |
   | Existe y el aviso falló | Solo reenvía el aviso |
   | Google o Telegram fallan | Lo guarda en una tabla local de n8n con la solicitud completa |

4. **El agente** solo dice «registrada» si n8n responde `status: "registered"`. Si no, dice que **no está confirmada** y da el ID para reintentar.

Contra dos envíos simultáneos del mismo ID, n8n corre con `N8N_CONCURRENCY_PRODUCTION_LIMIT=1`: las ejecuciones de producción hacen cola y la segunda ya ve la fila de la primera.

## Resultados (8 de diciembre de 2026, servicios reales, datos ficticios)

| Escenario | Resultado |
|---|---|
| Solicitud nueva | 1 fila, 1 aviso, ~5 s |
| Mismo ID otra vez | Sigue 1 fila, ningún aviso nuevo |
| Google Sheets sin acceso | 503 `not_registered`, 0 filas, fallo registrado |
| Sheets recuperado, mismo ID | 1 fila, 1 aviso |
| Telegram bloqueado | Fila guardada con `aviso = fallido`, 200 `notified:false` |
| Bot desbloqueado, mismo ID | Solo sale el aviso; la fila pasa a `enviado` |
| 2 envíos a la vez, con cola | 1 fila (el segundo empezó 7 ms después de acabar el primero) |
| 2 envíos a la vez, **sin cola** (control) | **2 filas y 2 avisos**: demuestra que la seguridad depende de la cola |
| Conversación con el agente publicado | Confirma antes de enviar, reintenta con el mismo ID, enseña el ID |

Todo con número de ejecución en [el informe](docs/test-report.md) y el registro en bruto en [docs/registro-de-pruebas.md](docs/registro-de-pruebas.md).

## Fallos que encontré probando

- **Inyección de fórmulas en la hoja:** `+34 600…` se guardaba como fórmula (`#ERROR!`). Ahora todo se escribe en modo `RAW`.
- **El agente y n8n no compartían vocabulario:** la herramienta mandaba `repair` y n8n esperaba «reparación» → 400. El agente dijo «no confirmada» y dio el ID (bien); n8n ya acepta ambos.
- **Un fallo de lectura se trataba como «no existe»:** con `alwaysOutputData`, el nodo de Sheets mandaba un elemento por la salida de error *y* otro vacío por la normal, así que el flujo registraba el fallo e intentaba crear la fila a la vez. Ahora el error se desvía con un IF antes de decidir.
- **Tiempo de espera, idioma e ID:** el agente esperaba 10 s (subido a 25), respondía en español a mensajes en inglés y no enseñaba el ID al registrar. Corregido y comprobado en el agente publicado.

## Limitaciones

- La protección contra envíos simultáneos viene de la **cola de n8n**, que es de toda la instancia. Con varios trabajadores haría falta una clave única real (p. ej. `INSERT … ON CONFLICT` en Postgres).
- Google Sheets no es una base de datos: buscar y escribir son dos llamadas separadas.
- Que el reintento reutilice el ID depende de que el modelo se lo devuelva a la herramienta.
- El agente publicado recuerda al visitante anterior del mismo navegador (revisar en un uso real).
- Plan gratuito de Render: si el toque de GitHub Actions se retrasa y n8n se duerme, la primera solicitud tarda ~1,5 min y el agente responde «no confirmada»; al reintentar funciona. GitHub desactiva las tareas programadas tras 60 días sin actividad en el repo.
- Las pruebas de fallos del informe se hicieron con n8n en mi PC; la versión en la nube repite el camino normal, el reintento y el fallo de Telegram con los mismos resultados.

## Estructura

```
workflow/solicitudes-climatizacion.json   flujo de n8n importable, sin credenciales
workflow/estado-en-vivo.json              endpoint público de solo lectura para la consola en vivo
scripts/build-*.mjs                       generan los JSON de los flujos (node scripts/build-workflow.mjs)
render.yaml · deploy/render/              despliegue de n8n en Render con Postgres en Supabase
.github/workflows/                        toque cada 10 min para que Render no lo duerma
test/pruebas.mjs                          envía solicitudes ficticias: nueva | repetir | concurrencia
herramientas-windows/                     arrancar n8n y el túnel, cargar credenciales sin teclearlas, lanzar pruebas
docs/builder-brief.md                     instrucciones dadas al Builder de Agentplace
docs/cabecera-hoja.csv                    columnas de la hoja
docs/test-report.md · .pdf                informe (inglés)
docs/registro-de-pruebas.md               registro de cada prueba (español)
```

## Cómo montarlo

1. **Hoja:** crea una hoja con una pestaña `Solicitudes` y la cabecera de `docs/cabecera-hoja.csv`.
2. **Google:** crea una cuenta de servicio con la API de Sheets activada ([guía de n8n](https://docs.n8n.io/integrations/builtin/credentials/google/service-account/)) y comparte la hoja con su email como editor.
3. **n8n:** arráncalo con `N8N_CONCURRENCY_PRODUCTION_LIMIT=1`, importa `workflow/solicitudes-climatizacion.json` y crea tres credenciales: *Header Auth* (`X-Webhook-Secret`), *Google Service Account* y *Telegram*. En el nodo **Config** pon el ID de la hoja y el chat de Telegram. Activa el flujo.
4. **URL pública:** n8n tiene que ser accesible por HTTPS. Lo más rápido: crea un proyecto en Supabase y un *Blueprint* en Render con este repo; pon `DATABASE_URL` (sin contraseña) y `DB_PASSWORD`. Para probar en local vale `cloudflared tunnel --url http://localhost:5678`.
5. **Agentplace:** crea el agente con el texto de `docs/builder-brief.md`, elige GPT-6 Luna y en **Configure → Environment** pon `QUOTE_WEBHOOK_URL` y `QUOTE_WEBHOOK_SECRET`.
6. **Pruebas:** `node test/pruebas.mjs nueva`, luego `repetir` y `concurrencia` (lee la URL y el secreto de `WEBHOOK_URL` y `WEBHOOK_SECRET`).

Ninguna pieza requiere pagar ni tarjeta: Agentplace Free con Luna, Render y Supabase gratuitos, Google Cloud sin facturación, GitHub Actions y Telegram.

---

Brisa Clima es una empresa inventada y todos los clientes de las pruebas son ficticios. Licencia MIT · Juan Gavira, Sevilla · [Portfolio](https://juangadi7.github.io/) · [LinkedIn](https://www.linkedin.com/in/juan-gavira-automatizacion/)
