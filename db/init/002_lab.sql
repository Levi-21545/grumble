-- Experiments (LEV-27 to LEV-31) live in the "lab" schema, apart from the product tables.
-- Anything here can be dropped and rebuilt from spike/data. Each experiment adds its own
-- tables in db/init/0NN_lab_<name>.sql, where NN is its issue number (028 for LEV-28).
create extension if not exists vector;
create schema if not exists lab;

-- Pains extracted by the spike (spike/data/pains.json), loaded for experiments.
create table if not exists lab.pains (
  id                 bigserial primary key,
  pain_key           text not null unique, -- sha1(link + who + pain): stable across reloads
  source             text not null,
  origin             text,                 -- query or subreddit that brought it
  link               text not null,
  context            text,
  conversation       text not null,        -- conversationKey(): count distinct voices with this
  who                text not null,
  pain               text not null,
  current_workaround text,                 -- null when 'unknown'
  category           text,
  evidence_quote     text,
  posted_at          text,
  loaded_at          timestamptz not null default now()
);

-- One vector per pain and embedding model. Vectors of different models are never compared.
-- No fixed dimension and no index: a few thousand rows are searched exactly, fast enough.
create table if not exists lab.pain_embeddings (
  pain_id    bigint not null references lab.pains (id) on delete cascade,
  model      text not null,                -- EMBED_MODEL_LABEL, e.g. 'ollama/nomic-embed-text'
  input      text not null,                -- the exact text that was embedded
  embedding  vector not null,
  created_at timestamptz not null default now(),
  primary key (pain_id, model)
);
