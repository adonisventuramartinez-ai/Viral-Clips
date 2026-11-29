# Apertura 2.0 — Modo Original (el video real manda)

Problema: el primer segundo se amontonaban gancho en MAYÚSCULAS, DRAMÓMETRO, párrafo de contexto y voz a volumen completo. Parecía una tarjeta publicitaria y la gente hacía swipe.

Cambio:

- **Cuadro 0 limpio:** el clip real entra ya, con un gancho corto en blanco (primera palabra amarilla). Nada de mayúsculas gritadas: si la IA devuelve el gancho en MAYÚSCULAS, se baja a lectura natural.
- **Sin DRAMÓMETRO** en la apertura fría. El medidor quedó solo para el modo `card` (legado) y ya se pide que la tensión la cuente el video.
- **Sin párrafo tapando la cara:** el contexto se dice con la voz; si se quiere texto, `ORIGINAL_CONTEXT_TEXT=1` lo pone como chip pequeño a partir de 1.1 s.
- **Voz detrás del momento:** entra ~900 ms después y a 0.55 de volumen (`ORIGINAL_VOICE_DELAY_MS`, `ORIGINAL_VOICE_VOLUME`). El audio original ya no se baja al 85%.
- **Sin clickbait vacío:** cuando no hay gancho concreto, no se inventa “MIRA ESTO”; el clip arranca limpio.
- Válido también para clips normales (`render.py`) y para el directo (`live.py`).

Pruebas: `test_apertura.py`, `test_gancho.py`, `test_original2.py`, `test_audio_live.py`.
