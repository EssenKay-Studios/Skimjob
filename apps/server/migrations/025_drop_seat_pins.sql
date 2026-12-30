-- One live sitting (owner, 30 Dec): no "while you were away" recap and no case
-- board pins, so the seat's last-seen mark and its pins go.
alter table seats drop column if exists pins;
alter table seats drop column if exists last_seen_seq;
