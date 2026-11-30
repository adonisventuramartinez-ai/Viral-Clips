import { NextRequest, NextResponse } from "next/server";
import { autorizadoWorker, tokenDePagina } from "@/lib/autopilot";
import { signClipPaths } from "@/lib/storage";
import { publicarEnPagina } from "@/lib/fbServer";
import { supabaseAdmin } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Idempotencia: si Facebook publicó pero se perdió la respuesta, un reintento
// NO debe subir el Reel dos veces. En instalaciones sin la tabla seguimos como antes.
const EN_CURSO = "__en_curso__";

async function publicadoAntes(postId: string, pageId: string): Promise<string | null> {
  if (!postId) return null;
  try {
    const { data } = await supabaseAdmin
      .from("autopiloto_publicaciones")
      .select("facebook_id")
      .eq("post_id", postId)
      .eq("page_id", pageId)
      .maybeSingle();
    return data?.facebook_id ? String(data.facebook_id) : null;
  } catch {
    return null;
  }
}

async function recordarPublicacion(postId: string, pageId: string, id: unknown) {
  if (!postId || !id) return;
  try {
    await supabaseAdmin.from("autopiloto_publicaciones").upsert(
      { post_id: postId, page_id: pageId, facebook_id: String(id), creado_en: new Date().toISOString() },
      { onConflict: "post_id,page_id" },
    );
  } catch {
    // La tabla puede no estar migrada todavía; el Reel ya salió y no se reintenta.
  }
}

/** Reserva antes de llamar a Graph: si la respuesta se pierde, el reintento no publica dos veces. */
async function reservarPublicacion(postId: string, pageId: string) {
  if (!postId) return;
  try {
    await supabaseAdmin.from("autopiloto_publicaciones").upsert(
      { post_id: postId, page_id: pageId, facebook_id: EN_CURSO, creado_en: new Date().toISOString() },
      { onConflict: "post_id,page_id" },
    );
  } catch {
    // Sin la tabla se mantiene el comportamiento anterior.
  }
}

/** Solo se libera si todavía NO se llamó a Graph; después de eso, mejor quedar parado que publicar dos veces. */
async function liberarReserva(postId: string, pageId: string) {
  if (!postId) return;
  try {
    await supabaseAdmin.from("autopiloto_publicaciones").delete()
      .eq("post_id", postId).eq("page_id", pageId).eq("facebook_id", EN_CURSO);
  } catch { /* sin tabla: no hay nada que liberar */ }
}

// El worker llama aquí firmando el cuerpo con AUTOPILOT_SECRET (o R2_SECRET_ACCESS_KEY como reserva).
// La web busca el token fresco de la página en su Supabase, firma el clip y publica el Reel.
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!autorizadoWorker(raw, req.headers.get("x-autopiloto"))) {
    return NextResponse.json({ ok: false, error: "No autorizado (falta AUTOPILOT_SECRET en Vercel)" }, { status: 401 });
  }
  let b: any = {};
  try {
    b = raw ? JSON.parse(raw) : {};
  } catch {
    return NextResponse.json({ ok: false, error: "JSON inválido" }, { status: 400 });
  }
  const pageId = String(b.page_id ?? "");
  const postId = String(b.post_id ?? "").slice(0, 100);
  const path = String(b.storage_path ?? "");
  if (!/^\d{5,}$/.test(pageId)) return NextResponse.json({ ok: false, error: "Página no válida" }, { status: 400 });
  if (!/^[\w./-]+\.mp4$/i.test(path) || path.includes("..")) {
    return NextResponse.json({ ok: false, error: "Archivo no válido" }, { status: 400 });
  }
  const title = String(b.title ?? "").slice(0, 255);
  const message = String(b.message ?? "").slice(0, 5000);

  try {
    const previo = await publicadoAntes(postId, pageId);
    if (previo === EN_CURSO) {
      return NextResponse.json({ ok: false, error: "Este post ya está publicándose; no lo repito. Revisa la página." }, { status: 409 });
    }
    if (previo) return NextResponse.json({ ok: true, id: previo, idempotente: true });

    await reservarPublicacion(postId, pageId);
    const t = await tokenDePagina(pageId);
    if (!t.token) {
      await liberarReserva(postId, pageId);
      return NextResponse.json({ ok: false, error: t.error || "Sin token para esa página" }, { status: 404 });
    }

    const signed = await signClipPaths([path], 6 * 3600);
    const url = signed[0]?.signedUrl;
    if (!url) {
      await liberarReserva(postId, pageId);
      return NextResponse.json({ ok: false, error: "No pude firmar el clip (revisa /almacenamiento)" }, { status: 500 });
    }

    const r = await publicarEnPagina({
      paginaId: pageId,
      token: t.token,
      tipo: "reel",
      urlArchivo: url,
      titulo: title || null,
      mensaje: message || null,
    });
    if (r?.ok && r?.id) {
      await recordarPublicacion(postId, pageId, r.id);
      try {
        await supabaseAdmin.from("notificaciones").insert({
          titulo: "Publicado por el piloto",
          cuerpo: (title || "Clip").slice(0, 300),
          tipo: "publicacion",
          url: "/biblioteca",
        });
      } catch {} // la campana es un extra: si falta la migración, el post ya salió
    }
    return NextResponse.json(r);
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 300) }, { status: 500 });
  }
}
