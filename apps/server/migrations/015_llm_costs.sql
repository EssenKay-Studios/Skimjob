-- Talking bots (#345): one running LLM cost total per game, updated after each
-- call; no per-call rows. created_at is the game's first call, so the cost
-- script can count games per day.
create table if not exists llm_costs (
  game_id uuid primary key references games (id) on delete cascade,
  tokens_in bigint not null default 0,
  tokens_out bigint not null default 0,
  dollars numeric(14, 6) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
