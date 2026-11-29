import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/db";
import { adminDe, noAutorizado } from "@/lib/fbAuth";

export async function POST(req: NextRequest) {
  if (!(await adminDe(req))) return noAutorizado();

  const { fb_id, accion } = await req.json();
  const valor = String(fb_id ?? "").trim();
  // El mismo campo sirve para fb_id y para código de 6 dígitos. Solo números:
  // así nadie puede inyectar un filtro PostgREST con comas en .or().
  if (!/^\d{5,20}$/.test(valor) || !["aprobar", "rechazar"].includes(accion)) {
    return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  }

  const nuevoEstado = accion === "aprobar" ? "aprobado" : "rechazado";

  const { data, error } = await supabaseAdmin
    .from("usuarios_autorizados")
    .update({
      estado: nuevoEstado,
      aprobado_en: accion === "aprobar" ? new Date().toISOString() : null,
    })
    .or(`fb_id.eq.${valor},codigo_solicitud.eq.${valor}`)
    .select("fb_id, estado, aprobado_en");

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, actualizados: data?.length ?? 0, filas: data });
}

