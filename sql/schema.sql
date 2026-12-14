-- Roda sozinho toda vez que o servidor sobe (não apaga nada).
create schema if not exists batalhanaval;
create table if not exists batalhanaval.usuarios (
  id bigint generated always as identity primary key,
  usuario text not null,
  email text,
  senha text,
  google_sub text,
  admin boolean not null default false,
  criado_em timestamptz not null default now()
);
create unique index if not exists usuarios_usuario_un on batalhanaval.usuarios (lower(usuario));
create unique index if not exists usuarios_email_un on batalhanaval.usuarios (email) where email is not null;
create unique index if not exists usuarios_google_un on batalhanaval.usuarios (google_sub) where google_sub is not null;
create table if not exists batalhanaval.partidas (
  id bigint generated always as identity primary key,
  sala text not null,
  vencedor bigint not null references batalhanaval.usuarios(id),
  perdedor bigint not null references batalhanaval.usuarios(id),
  tiros int not null,
  desistiu boolean not null default false,
  terminou_em timestamptz not null default now()
);
create index if not exists partidas_vencedor on batalhanaval.partidas (vencedor);
create index if not exists partidas_perdedor on batalhanaval.partidas (perdedor);
-- v0.3.0: pontos de cada um na partida (navios que afundou)
alter table batalhanaval.partidas add column if not exists pontos_vencedor int not null default 0;
alter table batalhanaval.partidas add column if not exists pontos_perdedor int not null default 0;
create index if not exists partidas_terminou on batalhanaval.partidas (terminou_em);
