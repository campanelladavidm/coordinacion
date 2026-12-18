create table if not exists public.trivias_semanales (
  id uuid primary key default gen_random_uuid(),
  semana_inicio date not null unique,
  tiempo_por_pregunta smallint not null default 30 check (tiempo_por_pregunta between 5 and 180),
  estado text not null default 'BORRADOR' check (estado in ('BORRADOR', 'PUBLICADA')),
  preguntas jsonb not null default '[]'::jsonb check (jsonb_typeof(preguntas) = 'array'),
  premios jsonb not null default '[]'::jsonb check (jsonb_typeof(premios) = 'array'),
  creado_por uuid references public.usuarios(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.trivia_intentos (
  id uuid primary key default gen_random_uuid(),
  trivia_id uuid not null references public.trivias_semanales(id) on delete cascade,
  usuario_id uuid not null references public.usuarios(id) on delete cascade,
  iniciado_at timestamptz not null default now(),
  pregunta_inicio_at timestamptz not null default now(),
  pregunta_actual smallint not null default 0 check (pregunta_actual between 0 and 10),
  respuestas jsonb not null default '[]'::jsonb check (jsonb_typeof(respuestas) = 'array'),
  correctas smallint not null default 0 check (correctas between 0 and 10),
  finalizado_at timestamptz,
  premio text,
  girado_at timestamptz,
  unique (trivia_id, usuario_id)
);

create index if not exists trivia_intentos_usuario_idx on public.trivia_intentos(usuario_id, trivia_id);

alter table public.trivias_semanales enable row level security;
alter table public.trivia_intentos enable row level security;

revoke all on public.trivias_semanales, public.trivia_intentos from anon, authenticated;
grant all on public.trivias_semanales, public.trivia_intentos to service_role;
