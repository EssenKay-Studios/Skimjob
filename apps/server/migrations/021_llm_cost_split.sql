-- Talking bots trial (#354): running sub-totals on the game's one cost row, so the
-- report shows what decisions, talk and bot-to-bot chat (talk woken by another
-- bot's line, crew chat or DM) each cost. The bot-to-bot part is also in talk.
-- Older rows read 0.
alter table llm_costs
  add column decision_in bigint not null default 0,
  add column decision_out bigint not null default 0,
  add column decision_dollars numeric(14, 6) not null default 0,
  add column talk_in bigint not null default 0,
  add column talk_out bigint not null default 0,
  add column talk_dollars numeric(14, 6) not null default 0,
  add column bot_talk_in bigint not null default 0,
  add column bot_talk_out bigint not null default 0,
  add column bot_talk_dollars numeric(14, 6) not null default 0;
