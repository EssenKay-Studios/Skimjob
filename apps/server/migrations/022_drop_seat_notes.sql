-- The per-seat notes on other players are gone (#378, design §15.3): the case
-- board's pins on a player replace them. Their server-only table goes with them.
drop table if exists suspicion_marks;
