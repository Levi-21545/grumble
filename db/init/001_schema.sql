-- Raw text is kept apart from what the LLM extracts, so extraction can be redone
-- when the format changes without collecting again (see docs/adr/0001-database.md).

-- Everything a collector brings, as it came. One row per source item.
create table if not exists raw_items (
  id           bigserial primary key,
  source       text not null,          -- 'ask-hn', 'hn-comment', 'reddit', 'appstore-notion', ...
  external_id  text not null,          -- id in the source (HN item id, reddit post id, review id)
  origin       text,                   -- the query, subreddit or app that brought it, to measure yield
  link         text not null,
  context      text,                   -- thread title, subreddit + title, or niche/app
  body         text not null,          -- only the snippet; never the author's name
  wish_only    boolean not null default false, -- reviews: keep only "I miss this" tone
  posted_at    date,
  collected_at timestamptz not null default now(),
  unique (source, external_id)
);
create index if not exists raw_items_collected_at on raw_items (collected_at);

-- Triage verdict per item and format version: this is what makes extraction idempotent.
-- An item with a row here for the current version is never sent to the LLM again.
create table if not exists triage (
  raw_item_id    bigint not null references raw_items (id) on delete cascade,
  format_version int not null,
  is_pain        boolean not null,
  model          text not null,
  triaged_at     timestamptz not null default now(),
  primary key (raw_item_id, format_version)
);

-- One pain point extracted from a raw item, in the fixed format.
create table if not exists pains (
  id                 bigserial primary key,
  raw_item_id        bigint not null references raw_items (id) on delete cascade,
  format_version     int not null,
  who                text not null,
  pain               text not null,
  current_workaround text,             -- null when the text names none
  price_mentioned    text,             -- null when no price is mentioned
  category           text not null,
  evidence_quote     text not null,
  model              text not null,
  extracted_at       timestamptz not null default now()
);
create index if not exists pains_raw_item on pains (raw_item_id, format_version);
create index if not exists pains_category on pains (category);
