-- Bots decide with the engine and talk from a phrase catalog; the LLM only reads
-- what people type (design §19.3, §19.4). The bots' private LLM notes go, and so
-- do the cost row's sub-totals: there is one kind of call left.
alter table seats drop column if exists bot_notes;
alter table llm_costs
  drop column if exists decision_in,
  drop column if exists decision_out,
  drop column if exists decision_dollars,
  drop column if exists talk_in,
  drop column if exists talk_out,
  drop column if exists talk_dollars,
  drop column if exists bot_talk_in,
  drop column if exists bot_talk_out,
  drop column if exists bot_talk_dollars;
-- There is no Talking bots setting (design §16): old games' stored settings drop the key.
update games set settings = settings - 'talkingBots' where settings ? 'talkingBots';
