-- ClipForge · Idempotencia del piloto automático.
-- Si Facebook publicó pero la respuesta se perdió, un reintento devuelve el id
-- guardado en vez de subir el Reel otra vez. Se puede correr varias veces.

create table if not exists public.autopiloto_publicaciones (
  post_id      text not null,
  page_id      text not null,
  facebook_id  text not null,
  creado_en    timestamptz not null default now(),
  primary key (post_id, page_id)
);

alter table public.autopiloto_publicaciones enable row level security;
