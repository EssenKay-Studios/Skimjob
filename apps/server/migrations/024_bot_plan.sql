-- Bots plan rooms together (design §19.3): the plan a bot seat last told the
-- other bots and the crew ({ round, room, coins }), so a restarted server
-- neither tells it again nor loses the story it keeps. Server-only. Bot seats only.
alter table seats add column if not exists bot_plan jsonb;
