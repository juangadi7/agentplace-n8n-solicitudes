# n8n en Render (plan gratuito) con la base de datos en Neon.
FROM n8nio/n8n:2.45.7
USER root
COPY arrancar.sh /arrancar.sh
RUN chmod 755 /arrancar.sh
USER node
ENTRYPOINT ["tini", "--", "/arrancar.sh"]
