import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/db";
import { autorizadoWorker, leerConfig, projects } from "@/lib/autopilot";
import { authToken, sessionSecret, verifySession } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type QueueItem = {
  id: string;
  clip_id: string;
  title: string;
  page: string;
  network: string;
  status: string;
  scheduled_at: string;
  error?: string | null;
};

const msg = (m: string) => {
  if (/violates check constraint|check constraint/i.test(m) && /network/i.test(m)) {
    return "Falta correr supabase/migrations/0020_autopiloto.sql en la Supabase de la web (abre las redes del piloto).";
  }
  if (/connections/i.test(m)) return "Falta correr 0013_conexiones.sql en la Supabase de la web";
  return m;
};

/** El middleware deja pasar el POST del piloto para que el worker pueda llamar sin cookie;
 *  aquí distinguimos al worker (firma HMAC) de la UI (sesión de la app). */
async function esUsuario(req: NextRequest): Promise<boolean> {
  const pw = (process.env.APP_PASSWORD || "").trim();
  if (!pw) return true; // desarrollo local, donde el middleware tampoco pide contraseña
  if ((await verifySession(req.cookies.get("cf_session")?.value, sessionSecret())) !== null) return true;
  const cookie = req.cookies.get("cf_auth")?.value;
  return !!cookie && cookie === (await authToken(pw));
}

/** Lo que el worker ya dejó programado. Se lee de la tabla posts (no de posts_programados). */
async function enCola(pageIds: string[]): Promise<QueueItem[]> {
  if (!pageIds.length) return [];
  const nets = pageIds.map((id) => `facebook:${id}`);
  const { data: posts, error } = await supabaseAdmin
    .from("posts")
    .select("id,clip_id,network,status,scheduled_at,error")
    .in("network", nets)
    .in("status", ["queued", "publishing", "error", "published"])
    .order("scheduled_at", { ascending: true })
    .limit(30);
  if (error || !posts?.length) return [];

  const ids = [...new Set(posts.map((p) => String(p.clip_id)).filter(Boolean))];
  const { data: clips } = ids.length
    ? await supabaseAdmin.from("clips").select("id,title").in("id", ids)
    : { data: [] };
  const titulos = new Map((clips || []).map((c) => [String(c.id), String(c.title || "Clip")]));

  return posts.map((p) => ({
    id: String(p.id),
    clip_id: String(p.clip_id || ""),
    title: titulos.get(String(p.clip_id)) || "Clip sin título",
    page: String(p.network || "").replace(/^facebook:/, ""),
    network: String(p.network || ""),
    status: String(p.status || "queued"),
    scheduled_at: String(p.scheduled_at || new Date().toISOString()),
    error: p.error ? String(p.error) : null,
  }));
}

export async function GET() {
  const [cfg, proyectos] = await Promise.all([leerConfig(), projects()]);
  if (cfg.error) return NextResponse.json({ error: cfg.error }, { status: 500 });

  const pageIds = cfg.data.page_ids.length
    ? cfg.data.page_ids
    : proyectos.flatMap((p) => p.paginas.map((x) => x.id));
  const queue = await enCola(pageIds).catch(() => [] as QueueItem[]);

  return NextResponse.json({
    config: cfg.data,
    projects: proyectos,
    pages: proyectos.flatMap((p) => p.paginas.map((page) => ({ ...page, project: p.nombre, projectId: p.id }))),
    queue,
    status: {
      savedAt: cfg.data.updated_at ?? null,
      workerSyncsEvery: "15 s",
      queueEvery: "1 min",
    },
  });
}

/** La UI guarda la config; el worker la lee con la misma firma HMAC del secreto R2/Tigris. */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  let b: any = {};
  try {
    b = raw ? JSON.parse(raw) : {};
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  // El worker solo pide la config: no cambia nada aquí.
  if (autorizadoWorker(raw, req.headers.get("x-autopiloto")) && b.worker === true) {
    const cfg = await leerConfig();
    if (cfg.error) return NextResponse.json({ ok: false, error: cfg.error }, { status: 500 });
    return NextResponse.json({ ok: true, config: cfg.data });
  }

  // El middleware deja pasar este POST para el worker; la UI debe traer sesión.
  if (!(await esUsuario(req))) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const action = String(b.action ?? "");
  const db = supabaseAdmin;

  // Adelantar un clip que ya estaba en cola: el worker lo recoge en ~30 s.
  if (action === "ahora") {
    const postId = String(b.post_id ?? "");
    if (!/^[\da-f-]{36}$/i.test(postId)) return NextResponse.json({ error: "Post no válido" }, { status: 400 });
    const { data, error } = await db
      .from("posts")
      .update({ scheduled_at: new Date(Date.now() - 5000).toISOString(), status: "queued", error: null })
      .eq("id", postId)
      .eq("status", "queued")
      .select("id");
    if (error) return NextResponse.json({ error: msg(error.message) }, { status: 500 });
    if (!data?.length) return NextResponse.json({ error: "Ese clip ya no está en cola" }, { status: 409 });
    return NextResponse.json({ ok: true, id: postId });
  }

  if (action === "apagar") {
    const cfg = await leerConfig();
    if (cfg.error) return NextResponse.json({ error: cfg.error }, { status: 500 });
    const r = await db.from("connections").upsert({
      network: "autopilot",
      data: { enabled: false, page_ids: cfg.data.page_ids, auto_approve: false, max_per_run: cfg.data.max_per_run },
      updated_at: new Date().toISOString(),
    });
    if (r.error) return NextResponse.json({ error: msg(r.error.message) }, { status: 500 });
    return NextResponse.json({ ok: true, queued: 0, page_ids: cfg.data.page_ids });
  }

  if (action === "config" || action === "encender" || action === "encolar") {
    const current = await leerConfig();
    if (current.error) return NextResponse.json({ error: current.error }, { status: 500 });
    const rawPages = b.page_ids === undefined ? current.data.page_ids : b.page_ids;
    const page_ids = (Array.isArray(rawPages) ? rawPages : []).map(String).filter((x) => /^\d+$/.test(x));
    if ((action === "encender" || action === "encolar") && !page_ids.length) {
      return NextResponse.json({ error: "Conecta una cuenta de Facebook y elige al menos una página" }, { status: 400 });
    }
    const max_per_run = Math.max(1, Math.min(25, Number(b.max_per_run ?? current.data.max_per_run) || 5));
    // Respetar el interruptor del usuario también al encender: nunca forzar aprobación automática.
    const auto_approve = b.auto_approve === undefined ? current.data.auto_approve : Boolean(b.auto_approve);
    const r = await db.from("connections").upsert({
      network: "autopilot",
      data: {
        enabled: action === "encender" ? true : current.data.enabled,
        page_ids,
        auto_approve,
        max_per_run,
      },
      updated_at: new Date().toISOString(),
    });
    if (r.error) return NextResponse.json({ error: msg(r.error.message) }, { status: 500 });

    // El worker lee el cambio en <=15 s y encola en <=2 min. No escribimos tabs del worker desde aquí.
    return NextResponse.json({ ok: true, queued: 0, warnings: [], page_ids });
  }

  return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
}
