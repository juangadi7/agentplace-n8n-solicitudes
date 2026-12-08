#!/bin/sh
# Convierte DATABASE_URL (la cadena de conexión de Postgres) en las variables que espera n8n
# y usa la dirección pública que Render asigna al servicio.
set -e
if [ -n "$DATABASE_URL" ]; then
  eval "$(node -e '
    let u;
    try { u = new URL(process.env.DATABASE_URL.trim()); } catch (e) { u = null; }
    if (!u || !/^postgres(ql)?:$/.test(u.protocol)) {
      console.error("DATABASE_URL no es una cadena postgresql://… válida (no se muestra su valor).");
      console.log("exit 1"); process.exit(0);
    }
    const q = s => "\x27" + String(s).replace(/\x27/g, "\x27\\\x27\x27") + "\x27";
    const v = {
      DB_TYPE: "postgresdb",
      DB_POSTGRESDB_HOST: u.hostname,
      DB_POSTGRESDB_PORT: u.port || "5432",
      DB_POSTGRESDB_DATABASE: u.pathname.slice(1),
      DB_POSTGRESDB_USER: decodeURIComponent(u.username),
      // La contraseña puede ir aparte en DB_PASSWORD (así la dirección no es secreta)
      DB_POSTGRESDB_PASSWORD: process.env.DB_PASSWORD || decodeURIComponent(u.password),
      DB_POSTGRESDB_SSL_ENABLED: "true",
    };
    console.log(Object.entries(v).map(([k, x]) => "export " + k + "=" + q(x)).join("\n"));
  ')"
fi
# Supabase firma sus conexiones con su propia autoridad: se le da a n8n para que la verifique
case "$DB_POSTGRESDB_HOST" in
  *.supabase.com|*.supabase.co) export DB_POSTGRESDB_SSL_CA="$(cat /supabase-ca.crt)" ;;
esac
if [ -n "$RENDER_EXTERNAL_HOSTNAME" ]; then
  export N8N_HOST="$RENDER_EXTERNAL_HOSTNAME"
  export WEBHOOK_URL="https://$RENDER_EXTERNAL_HOSTNAME/"
  export N8N_EDITOR_BASE_URL="https://$RENDER_EXTERNAL_HOSTNAME/"
fi
exec /docker-entrypoint.sh "$@"
