-- The round a stand-in bot took over (Talking bots 5/10, #349): its identity
-- (personality and voice) is drawn from the seed, its seat and that round, and
-- the voice is drawn again each time it talks. Server-only; never sent.
alter table seats add column stand_in_round integer;
