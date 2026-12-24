-- LEV-32: round 2 of the pain grouping (spike/experiments/lev-28-embeddings/round-2/).
-- Only adds things, and every existing row belongs to round 1. LEV-29 and LEV-30 keep reading
-- lab.chosen_clusters and lab.chosen_cluster_pains, which stay on round 1. Round 2 has its own views below.

alter table lab.pains add column if not exists round smallint not null default 1;
alter table lab.pains add column if not exists self_promotion boolean; -- null in round 1: nobody asked
alter table lab.pains add column if not exists pain_sentence text;     -- "When I try to <task>, I can't <obstacle>."

-- In round 2, text_kind starts with 'round 2: ', so it never meets a round 1 run in the unique key.
alter table lab.cluster_runs add column if not exists round smallint not null default 1;
alter table lab.cluster_runs add column if not exists chosen_in_round_2 boolean not null default false;
create unique index if not exists cluster_runs_one_chosen_in_round_2 on lab.cluster_runs (chosen_in_round_2) where chosen_in_round_2;
-- "chosen" is what LEV-29 and LEV-30 read. A round 2 run can never take it.
alter table lab.cluster_runs drop constraint if exists cluster_runs_chosen_is_round_1;
alter table lab.cluster_runs add constraint cluster_runs_chosen_is_round_1 check (not chosen or round = 1);

-- Vectors of round 2: one per pain, model and embedded text. Round 1's stay in lab.pain_embeddings.
create table if not exists lab.pain_text_embeddings (
  pain_id    bigint not null references lab.pains (id) on delete cascade,
  model      text not null,
  text_kind  text not null,   -- 'pain' or 'sentence'
  input      text not null,
  embedding  vector not null,
  created_at timestamptz not null default now(),
  primary key (pain_id, model, text_kind)
);

-- Pains the LLM took out of a group. They stay in lab.cluster_members, so the group before the
-- check can always be read. The foreign key makes it impossible to "remove" a pain that was never in the group.
create table if not exists lab.cluster_removals (
  cluster_id bigint not null,
  pain_id    bigint not null,
  reason     text not null,
  model      text not null,   -- the LLM that decided
  primary key (cluster_id, pain_id),
  foreign key (cluster_id, pain_id) references lab.cluster_members (cluster_id, pain_id) on delete cascade
);

-- Every member of the chosen round 2 groups. counts_as_voice: still in the group and not self-promotion.
create or replace view lab.round_2_cluster_pains as
select c.id as cluster_id, c.name as cluster_name,
       p.id as pain_id, p.who, p.pain, p.pain_sentence, p.self_promotion,
       x.pain_id is not null as removed, x.reason as removal_reason,
       x.pain_id is null and not p.self_promotion as counts_as_voice,
       p.current_workaround, p.conversation, p.context, p.link, p.evidence_quote
from lab.clusters c
join lab.cluster_runs r on r.id = c.run_id and r.chosen_in_round_2
join lab.cluster_members m on m.cluster_id = c.id
join lab.pains p on p.id = m.pain_id
left join lab.cluster_removals x on x.cluster_id = m.cluster_id and x.pain_id = m.pain_id;

-- The chosen round 2 groups. A voice is a distinct conversation.
create or replace view lab.round_2_clusters as
select cluster_id as id, cluster_name as name,
       count(distinct conversation) filter (where counts_as_voice)     as voices,              -- the final count
       count(distinct conversation)                                    as voices_as_grouped,   -- before both filters
       count(distinct conversation) filter (where not self_promotion)  as voices_without_promo, -- before the LLM check
       count(*) filter (where not removed)                             as pains,
       count(*) filter (where removed)                                 as removed,
       count(*) filter (where self_promotion and not removed)          as supply_signals
from lab.round_2_cluster_pains
group by cluster_id, cluster_name;
