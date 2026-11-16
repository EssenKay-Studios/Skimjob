-- A deadline's full length (due time minus creation time), so every client can draw the countdown bar
-- as time left / length (#361). Existing rows get what is left of them now, at least 1 ms.
alter table deadlines add column length_ms bigint;
update deadlines set length_ms = greatest(1, (extract(epoch from due_at - now()) * 1000)::bigint);
alter table deadlines alter column length_ms set not null;
