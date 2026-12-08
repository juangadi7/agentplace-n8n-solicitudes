# n8n en Render (plan gratuito) con la base de datos en Supabase (Postgres).
FROM n8nio/n8n:2.45.7
USER root
COPY arrancar.sh /arrancar.sh
# Certificado raíz público de Supabase, para verificar la conexión a la base de datos
COPY supabase-ca.crt /supabase-ca.crt
RUN chmod 755 /arrancar.sh
USER node
ENTRYPOINT ["tini", "--", "/arrancar.sh"]
