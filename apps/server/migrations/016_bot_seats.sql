-- A bot seat is a bot before the game starts; its personality is drawn from
-- the game seed at the start (#346), so `bot_personality` stays empty until then.
alter table seats add column is_bot boolean not null default false;
update seats set is_bot = true where bot_personality is not null;
alter table seats drop constraint seats_check;
alter table seats add check ((user_id is null) = is_bot);
