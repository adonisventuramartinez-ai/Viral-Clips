"""Apertura 2.0: gancho limpio en el cuadro 0, sin dramómetro y con la voz detrás del momento real."""
import subprocess
import tempfile
from pathlib import Path

import config
import hook
import original
import render

ok = 0


def check(name, cond):
    global ok
    assert cond, name
    ok += 1


def mk(text, step=0.5):
    out, t = [], 0.0
    for w in text.split():
        out.append({"w": w, "start": round(t, 2), "end": round(t + step * 0.8, 2)})
        t += step
    return out


# --- Transformar arranca en frío (sin tarjeta que regale 2 s)
check("transformar arranca en frío", config.TRANSFORM_INTRO == "cold")

# --- El gancho plano se vuelve duda; el que ya impacta no se toca
check("gancho con impacto intacto", hook.sharpen("Le dijo la verdad en su cara") == "Le dijo la verdad en su cara")
check("gancho plano se vuelve pregunta", hook.sharpen("Eso pasó ayer en la casa").startswith("¿"))
check("gancho genérico no se adorna", hook.sharpen("MIRA ESTO") == hook.clean_hook("MIRA ESTO") == "Mira esto")
check("pregunta sigue pregunta", hook.sharpen("¿Quién se atrevió?") == "¿Quién se atrevió?")

# --- best_hook sigue firme con los casos clásicos
words = mk("Bueno hola. Le dijo la verdad delante de todos los invitados. Y se quedó callada.")
end = words[-1]["end"] + 0.1
check("best_hook elige gancho concreto", "verdad" in hook.best_hook("¡MIRA ESTO!", "Título", words, 0.0, end).lower())
check("best_hook sin datos usa título", hook.best_hook("", "La pelea del año", [], 0.0, 30.0) == "La pelea del año")

# --- Contexto: nunca el genérico de siempre
ctx = hook.opening_context({"context": "Momento clave de Show"}, words, 0.0)
check("contexto genérico se reemplaza", ctx.startswith("Antes de esto") and "momento clave" not in ctx.lower())
check("contexto bueno se conserva",
      hook.opening_context({"context": "Antes de esto, nadie sabía la verdad"}, [], 0.0) ==
      "Antes de esto, nadie sabía la verdad")

# --- La IA puede proponer gancho y original.extras lo valida
import llm
old_ask = llm.ask
try:
    llm.ask = lambda prompt, check=None: {"context": "Antes de esto, todo cambió", "hook": "¿Qué dijo que dejó a todos callados?",
                                          "outro": "¿Quién tenía razón?", "poll": {"q": "¿Quién gana?", "a": "A", "b": "B"},
                                          "caption": "Mira cómo termina"}
    ex = original.extras("texto", original.load())
    check("extras trae gancho de la IA", ex["hook"] == "¿Qué dijo que dejó a todos callados?")
    llm.ask = lambda prompt, check=None: {"context": "x", "hook": "MIRA ESTO", "outro": "y"}
    ex2 = original.extras("texto", original.load())
    check("extras descarta gancho vago", ex2["hook"] == "")
finally:
    llm.ask = old_ask

# --- El ASS de apertura quema el gancho ARRIBA desde el primer cuadro
with tempfile.TemporaryDirectory() as td:
    ass = Path(td) / "open.ass"
    original._meter_ass(80, ass, intro="Antes de esto, pasó algo", show_meter=True, hook="¿QUÉ DIJO?")
    txt = ass.read_text(encoding="utf-8")
    check("ASS trae estilo de apertura", "Style: Open," in txt)
    check("ASS quema el gancho en el cuadro 0", "0:00:00.00,0:00:03.60,Open" in txt and "¿QUÉ DIJO?" in txt)
    check("ASS mantiene contexto y dramómetro", "Antes de esto, pasó algo" in txt and "DRAMÓMETRO 80%" in txt)

    # --- La voz se mezcla sobre el video: sin tarjeta, con amix en el filter_complex
    work = Path(td)
    clip = work / "clip.mp4"
    clip.write_bytes(b"x")
    voice = work / "voice.mp3"
    voice.write_bytes(b"x")
    captured = {}

    def fake_run(cmd, **kw):
        captured["cmd"] = cmd
        return subprocess.CompletedProcess(cmd, 0, stdout="60")

    old_run = original.subprocess.run
    try:
        original.subprocess.run = fake_run
        original.concat([clip], work / "out.mp4", work, audio_extra={0: voice})
    finally:
        original.subprocess.run = old_run
    cmd = captured["cmd"]
    check("concat mezcla voz sobre el clip", "amix=inputs=2:duration=first:normalize=0" in " ".join(cmd))
    check("concat trae la voz como entrada", str(voice.resolve()) in cmd)

# --- Apertura 2.0: el gancho NO grita y NO viene con dramómetro
with tempfile.TemporaryDirectory() as td:
    ass = Path(td) / "open2.ass"
    original._open_ass("¿Quién se atrevió?", "Antes de esto, ya discutían", ass)
    t = ass.read_text(encoding="utf-8")
    check("apertura limpia no muestra dramómetro", "DRAMÓMETRO" not in t and ",Meter," not in t)
    check("el gancho sale en el cuadro 0 con estilo suave", "0:00:00.00" in t and ",Hook2," in t and "Style: Hook2," in t)
    check("el gancho conserva mayúsculas/minúsculas", "Quién" in t and "atrevió" in t and "¿QUIÉN" not in t)
    check("la primera palabra se destaca en amarillo", original.YELLOW in t and original.WHITE in t)
    check("el contexto NO tapa el video por defecto", "Antes de esto" not in t)
    original._open_ass("¿Y ahora?", "Antes de esto, ya discutían", ass, show_context=True)
    t2 = ass.read_text(encoding="utf-8")
    check("el contexto opcional va en chip pequeño", ",Chip," in t2 and "0:00:01.10" in t2)

    check("voz entra tarde y bajita", 0 < config.ORIGINAL_VOICE_DELAY_MS <= 3000 and 0 < config.ORIGINAL_VOICE_VOLUME < 1)
    work = Path(td)
    clip = work / "clip.mp4"
    clip.write_bytes(b"x")
    voice = work / "voice.mp3"
    voice.write_bytes(b"x")
    captured = {}

    def fake_run2(cmd, **kw):
        captured["cmd"] = cmd
        return subprocess.CompletedProcess(cmd, 0, stdout="60")

    old_run = original.subprocess.run
    try:
        original.subprocess.run = fake_run2
        original.concat([clip], work / "out2.mp4", work,
                        audio_extra={0: {"file": voice, "delay": 900, "volume": 0.55}})
    finally:
        original.subprocess.run = old_run
    g = " ".join(captured["cmd"])
    check("la voz se retrasa 900 ms y baja a 0.55", "adelay=900|900" in g and "volume=0.55" in g)
    check("el audio original ya NO se baja", ",volume=0.85" not in g)

# --- El gancho quemado por render.py tampoco grita (clips normales y en vivo)
quemado = render.build_ass([], 0.0, 10.0, hook="¿Quién se atrevió?")
check("gancho quemado conserva el texto", "Quién" in quemado and "atrevió" in quemado)
check("gancho quemado NO va en MAYÚSCULAS", "¿QUIÉN" not in quemado)
check("estilo de gancho suave", "Style: Hook,Montserrat" in quemado and "fscx65" not in quemado and "\\blur1.0" not in quemado)

print(f"OK: {ok} comprobaciones de apertura")
