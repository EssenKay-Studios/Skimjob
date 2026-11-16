-- Bot-to-bot DMs (Talking bots 8/10, #352; design §15.2, §19.3): a structured
-- whisper ({ kind, round, player?, room? }) beside its plain-text line. Server-only:
-- never sent to a client; the receiving bot reads it to weigh it.
alter table chat_messages add column whisper jsonb;
