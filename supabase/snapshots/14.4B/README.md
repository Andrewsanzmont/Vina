# Viña Connect · 14.4B

Copia de referencia de 16 funciones de Supabase, basada en dos exportaciones del 31 de diciembre de 2026 y la corrección 14.4A de can_deliver_job. Referencia del frontend en GitHub `c29c65d`.

## Comprobación

Ejecutar únicamente `verificar.sql` en el SQL Editor utilizado para la exportación. Compara la definición completa de cada función con la huella SHA-256 esperada. Omite retornos de carro y espacios exteriores. El resultado esperado es 16 coincidencias y ninguna diferencia. Una diferencia puede deberse al formato, la versión del servidor o la visibilidad del esquema. Revisar antes de sustituir cualquier definición.

## Alcance

Las carpetas public y vc_private contienen definiciones de referencia fuera de migrations. No ejecutarlas en bloque. Conservar los espacios y comentarios internos al versionar. La comparación no cubre propietarios, permisos de ejecución, datos, políticas, tareas programadas, índices ni dependencias. Para una restauración completa se necesita un respaldo de la base de datos. La verificación de definiciones no sustituye las pruebas funcionales.
