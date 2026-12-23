-- LEV-28: pains grouped by embedding similarity (spike/experiments/lev-28-embeddings/run.ts).
-- To read the final result, use the two views at the end: they only show the chosen run.

-- One row per way of grouping: embedding model + embedded text + threshold.
create table if not exists lab.cluster_runs (
  id         bigserial primary key,
  model      text not null,                  -- EMBED_MODEL_LABEL, e.g. 'ollama/nomic-embed-text'
  text_kind  text not null,                  -- what was embedded: 'pain', 'who+pain', ...
  threshold  numeric(4,3) not null,          -- minimum average cosine similarity to join two groups
  chosen     boolean not null default false, -- the run other experiments should read
  pains      int not null,                   -- how many pains went in
  created_at timestamptz not null default now(),
  unique (model, text_kind, threshold)
);
-- The database itself guarantees that at most one run is the chosen one.
create unique index if not exists cluster_runs_one_chosen on lab.cluster_runs (chosen) where chosen;

-- Only groups with 2 or more voices (distinct conversations) are stored.
create table if not exists lab.clusters (
  id          bigserial primary key,
  run_id      bigint not null references lab.cluster_runs (id) on delete cascade,
  cluster_key text not null,                 -- sha1 of the members: same members = same group, same id
  name        text,                          -- from the LLM; only the chosen run is named
  summary     text,
  voices      int not null,                  -- distinct conversations
  pains       int not null,
  niches      text[] not null,               -- known niches of the members
  horizontal  boolean not null,              -- 2+ known niches, coming from different conversations
  similarity  real not null,                 -- average similarity between members: how tight it is
  created_at  timestamptz not null default now(),
  unique (run_id, cluster_key)
);

create table if not exists lab.cluster_members (
  cluster_id bigint not null references lab.clusters (id) on delete cascade,
  pain_id    bigint not null references lab.pains (id) on delete cascade,
  niche      text,                           -- subreddit, or the profile "who" falls in; null = unknown
  primary key (cluster_id, pain_id)
);

-- What LEV-29 and LEV-30 read.
create or replace view lab.chosen_clusters as
select c.*, r.model, r.text_kind, r.threshold
from lab.clusters c
join lab.cluster_runs r on r.id = c.run_id
where r.chosen;

create or replace view lab.chosen_cluster_pains as
select c.id as cluster_id, c.name as cluster_name, m.niche,
       p.id as pain_id, p.who, p.pain, p.current_workaround, p.conversation, p.context, p.link, p.evidence_quote
from lab.chosen_clusters c
join lab.cluster_members m on m.cluster_id = c.id
join lab.pains p on p.id = m.pain_id;
