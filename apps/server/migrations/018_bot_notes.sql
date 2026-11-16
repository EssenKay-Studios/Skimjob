-- A bot's private running notes for its game (Talking bots 4/10, #348): its
-- plan, goal mix, who it trusts and what it has said. Server-only; never sent.
alter table seats add column bot_notes jsonb;
