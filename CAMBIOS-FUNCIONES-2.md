# Funciones nuevas (cierre de pendientes)

Bro, esto es lo que faltaba y ya quedó metido sin tocar el render vertical que ya funcionaba.

## 1) Campana de notificaciones
- Tabla `notificaciones` (migración `0024_notificaciones.sql`).
- El worker avisa cuando sale un clip, un TOP, un video IA, un clip del directo o una publicación.
- El piloto automático también deja aviso.
- Campana arriba con contador, panel desplegable, “Marcar todas” y link directo al clip.
- Si la migración aún no corre, la campana sale vacía pero el panel no se rompe.

## 2) Exportar SRT / VTT
- Botones **SRT** y **VTT** en el editor.
- Se generan en el navegador desde las palabras con timestamps que ya guarda el worker.
- Agrupa por pausas y por hablante; sin `#fyp`, sin inventos.

## 3) Formatos 1:1 y 16:9
- Botones **◻ 1:1** y **▭ 16:9** en el editor.
- Encolan un trabajo `format`; el worker genera la variante con fondo difuminado y la guarda en `clips.formats`.
- El original 1080×1920 nunca se sobrescribe.
- Links de descarga en el editor y en cada tarjeta de la biblioteca.
- Filtro “Con 1:1 / 16:9” en la biblioteca.
- Migración `0025_formatos.sql`.

## 4) Filtros de biblioteca
- Estado: publicados / programados / sin publicar.
- Duración: hasta 30 s, 31–60 s, más de 60 s.
- Score, búsqueda por título, orden y botón “Limpiar filtros”.

## 5) Migraciones
- `PEGAR-AHORA.sql` y `EJECUTAR-TODO.sql` ya incluyen `0021`–`0025`.
- `0021` rate limit, `0022` idempotencia del piloto, `0023` caché de métricas, `0024` notificaciones, `0025` formatos.

## Verificación
- `npm run build`: OK (37 páginas + rutas API).
- Suites Python: 32/34 pasan en local; las 2 restantes (`test_parte3.py`, `test_parte4.py`) ya fallaban en el commit limpio por diferencias de entorno (wave de Python 3.12 y fallback GPU).
- Nuevos: `test_captions.mjs` (10 checks) y `worker/test_formatos.py` (11 checks con ffmpeg real).
- SQL validado con `pglast`: 25 y 138 statements, sin errores de parseo.

## Ojo
- Falta ejecutar el SQL en Supabase: el navegador está en la pantalla de login. Cuando entres, pega `supabase/PEGAR-AHORA.sql` en SQL Editor → Run.
- Falta confirmar si la página de publicación debe ser MONEY TOOLS `2188373035422926` (la config actual sigue en `309073702283774`).
- Docker no estaba disponible en esta sesión; el contenedor no se recreó ni se reinició.
