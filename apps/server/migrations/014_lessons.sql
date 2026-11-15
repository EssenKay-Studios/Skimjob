-- Seen teaching pop-ups (#257, design §20.6): the lesson ids a user dismissed
-- with "Got it", kept on the user so they follow an account across devices.
alter table users add column if not exists lessons text[] not null default '{}';
