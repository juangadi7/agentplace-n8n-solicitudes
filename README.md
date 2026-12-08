# Solicitudes sin duplicados · Agentplace + n8n

**Un agente de IA recoge solicitudes de servicio y n8n las registra en Google Sheets y avisa por Telegram, sin duplicados aunque el cliente reintente, falle Google, falle Telegram o lleguen dos envíos a la vez.**

▶ **Demo interactiva con las ejecuciones reales:** https://juangadi7.github.io/solicitudes/
📄 **Informe de pruebas (en inglés):** [docs/test-report.pdf](docs/test-report.pdf)

![Demo: escenario «Dos a la vez, sin cola» con dos filas duplicadas](docs/img/demo.jpg)

> **English summary.** An Agentplace agent (GPT-6 Luna) collects service requests for a fictional air-conditioning company and, after the visitor confirms, a server-side tool POSTs them to an n8n webhook with a stable `request_id`. n8n looks the ID up in Google Sheets, creates the row only if it doesn't exist, sends a Telegram notification only if one hasn't been sent, and returns a JSON status. The agent says "registered" only when n8n confirms it. Tested end to end against the live services with 9 scenarios, including breaking Sheets and Telegram on purpose and two simultaneous submissions of the same ID. Full results and limitations: [docs/test-report.md](docs/test-report.md).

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
- En la demo, n8n corre en mi PC detrás de un túnel de Cloudflare: el agente solo registra mientras está encendido. Si no, responde «no confirmada», que es el comportamiento esperado.

## Estructura

```
workflow/solicitudes-climatizacion.json   flujo de n8n importable, sin credenciales
scripts/build-workflow.mjs                genera el JSON del flujo (node scripts/build-workflow.mjs)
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
4. **URL pública:** n8n tiene que ser accesible por HTTPS (n8n Cloud, un VPS o, para probar, `cloudflared tunnel --url http://localhost:5678`).
5. **Agentplace:** crea el agente con el texto de `docs/builder-brief.md`, elige GPT-6 Luna y en **Configure → Environment** pon `QUOTE_WEBHOOK_URL` y `QUOTE_WEBHOOK_SECRET`.
6. **Pruebas:** `node test/pruebas.mjs nueva`, luego `repetir` y `concurrencia` (lee la URL y el secreto de `WEBHOOK_URL` y `WEBHOOK_SECRET`).

Ninguna pieza requiere pagar: Agentplace Free con Luna, n8n autoalojado, Google Cloud sin facturación y Telegram.

---

Brisa Clima es una empresa inventada y todos los clientes de las pruebas son ficticios. Licencia MIT · Juan Gavira, Sevilla · [Portfolio](https://juangadi7.github.io/) · [LinkedIn](https://www.linkedin.com/in/juan-gavira-automatizacion/)
