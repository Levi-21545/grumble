-- LEV-32: round 2 of the pain grouping (spike/experiments/lev-28-embeddings/round-2/).
-- Round 2 has its own tables and changes nothing in round 1's. Other scripts look pains up in lab.pains
-- by link, and 128 texts are in both rounds, so sharing that table would break them.
-- To read the result, use the two views at the end: they only show the chosen run.

create table if not exists lab.round_2_pains (
  id                 bigserial primary key,
  pain_key           text not null unique, -- sha1(link + who + pain)
  source             text not null,
  origin             text,                 -- the search that brought it
  link               text not null,
  context            text,
  conversation       text not null,        -- conversationKey(): count distinct voices with this
  who                text not null,
  pain               text not null,
  pain_sentence      text not null,        -- "When I try to <task>, I can't <obstacle>."
  self_promotion     boolean not null,     -- the author offers a product for this pain: a sign of supply, not a voice
  current_workaround text,
  category           text,
  evidence_quote     text,
  posted_at          text
);

create table if not exists lab.round_2_embeddings (
  pain_id    bigint not null references lab.round_2_pains (id) on delete cascade,
  model      text not null,
  text_kind  text not null,                -- 'pain' or 'sentence'
  input      text not null,                -- the exact text that was embedded
  embedding  vector not null,
  primary key (pain_id, model, text_kind)
);

create table if not exists lab.round_2_runs (
  id         bigserial primary key,
  model      text not null,
  text_kind  text not null,
  threshold  numeric(4,3) not null,
  chosen     boolean not null default false,
  checked    boolean not null default false, -- the LLM read these groups and could remove members
  pains      int not null,
  created_at timestamptz not null default now(),
  unique (model, text_kind, threshold)
);
create unique index if not exists round_2_runs_one_chosen on lab.round_2_runs (chosen) where chosen;

create table if not exists lab.round_2_groups (
  id         bigserial primary key,
  run_id     bigint not null references lab.round_2_runs (id) on delete cascade,
  group_key  text not null,                -- sha1 of the members as grouped, before the check
  name       text,                         -- from the LLM; 'none' = no two members share a pain
  similarity real not null,
  unique (run_id, group_key)
);

-- Every pain the embeddings put in the group. The LLM check can only fill removed_reason,
-- so it cannot add or move a pain, and the group before the check can always be read.
create table if not exists lab.round_2_members (
  group_id       bigint not null references lab.round_2_groups (id) on delete cascade,
  pain_id        bigint not null references lab.round_2_pains (id) on delete cascade,
  removed_reason text,                     -- null = still in the group
  primary key (group_id, pain_id)
);

-- Members of the chosen groups. counts_as_voice: still in the group and not self-promotion.
create or replace view lab.round_2_cluster_pains as
select g.id as cluster_id, g.name as cluster_name,
       p.id as pain_id, p.who, p.pain, p.pain_sentence, p.self_promotion, m.removed_reason,
       m.removed_reason is null and not p.self_promotion as counts_as_voice,
       p.current_workaround, p.conversation, p.context, p.link, p.evidence_quote
from lab.round_2_groups g
join lab.round_2_runs r on r.id = g.run_id and r.chosen
join lab.round_2_members m on m.group_id = g.id
join lab.round_2_pains p on p.id = m.pain_id;

-- The chosen groups. A voice is a distinct conversation.
create or replace view lab.round_2_clusters as
select cluster_id as id, cluster_name as name,
       count(distinct conversation) filter (where counts_as_voice)              as voices,               -- the final count
       count(distinct conversation)                                             as voices_as_grouped,    -- before both filters
       count(distinct conversation) filter (where not self_promotion)           as voices_without_promo, -- before the LLM check
       count(*) filter (where removed_reason is null)                           as pains,
       count(*) filter (where removed_reason is not null)                       as removed,
       count(*) filter (where self_promotion and removed_reason is null)        as supply_signals
from lab.round_2_cluster_pains
group by cluster_id, cluster_name;
