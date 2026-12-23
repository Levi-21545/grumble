-- LEV-29: products that already solve each strong group (spike/experiments/lev-29-supply/run.ts).

-- One row per measured group. Rebuilt by every run.
create table if not exists lab.cluster_supply (
  cluster_id     bigint primary key references lab.clusters (id) on delete cascade,
  core_pain      text not null,        -- the one pain that was searched, written after reading the members
  core_who       text not null,
  core_pain_ids  bigint[] not null,    -- lab.pains that share it; the other members are outliers
  core_voices    int not null,         -- distinct conversations among the core members
  group_voices   int not null,         -- what LEV-28 counted, outliers included
  core_niches    int not null,
  workarounds    int not null,         -- core voices that describe a workaround
  searches       jsonb not null,       -- {"catalog": "...", "web": "..."}
  source_runs    jsonb not null,       -- [{source, query, outcome, results, detail}]; outcome: ok, nothing, noise, empty, failed
  measured       boolean not null,     -- false = no source answered on the subject, so gap is null
  solves         int not null,         -- products that solve the core pain
  partial        int not null,         -- products that solve only a part of it
  complaints     jsonb not null,       -- [{product, complaint, url}]
  demand         real not null,
  supply         real not null,
  gap            real,                 -- demand / (1 + supply)
  credits        int not null,         -- Firecrawl credits spent on this group
  measured_at    timestamptz not null default now()
);

-- The products behind each row above.
create table if not exists lab.cluster_products (
  cluster_id bigint not null references lab.cluster_supply (cluster_id) on delete cascade,
  name       text not null,
  url        text not null,            -- catalog page, or the web page that names the product
  sources    text[] not null,          -- producthunt, alternativeto, web
  fit        text not null check (fit in ('solves', 'partial')),
  kind       text not null,            -- product, open source, built-in feature
  rating     real,                     -- Product Hunt, out of 5; null = no rating there
  reviews    int not null,             -- Product Hunt reviews
  likes      int not null,             -- AlternativeTo likes
  strength   real not null,            -- what it adds to supply
  reason     text not null,            -- why the LLM thinks it fits
  primary key (cluster_id, name)
);
