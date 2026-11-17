// The chat on the game screen (M2-8b): a panel of the game shell, a side tab
// from 1024 px and a bottom sheet below that. Read marks are kept per game in
// localStorage. design §12.1, ui-style §10, docs/m2-plan.md M2-8
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PlayerId, PlayerView } from "@skimjob/engine";
import { ChatPanel, type ChatDrafts, type ChatPerson } from "../components/Chat";
import { feedWorthy, markRead, mergeRead, partnerOf, shareableEntries, totalUnread, type ChatMessage, type FeedEvent, type ReadState, type ThreadId } from "../game/chat";
import { describeEvent } from "../game/describeEvent";
import { botLinesKey, dueBotLines, loadStamps, saveStamps, scriptedMessage, stampDueLines } from "../game/guide";
import { namesOf, rulesetOfView, seatsOf } from "../game/hud";
import type { GameChannel } from "../game/useGame";

/** Per game and seat, so a shared device doesn't mix two players' marks. */
const readKey = (gameId: string, player: string) => `skimjob:chat-read:${gameId}:${player}`;

function loadRead(key: string): ReadState {
  try {
    const raw = localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as ReadState) : {};
  } catch {
    return {};
  }
}

/**
 * Per-thread read marks, kept across reloads and shared by every tab of the
 * same player: each write merges with what's stored (latest mark per thread
 * wins) and other tabs' writes are merged in as they happen, so a thread read
 * in one tab never turns unread again in another (QA, PR #38).
 */
function useChatRead(gameId: string, player: string): [ReadState, (thread: ThreadId, at: string) => void] {
  const key = readKey(gameId, player);
  const [read, setRead] = useState<ReadState>(() => loadRead(key));
  useEffect(() => {
    setRead((r) => mergeRead(r, loadRead(key)));
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) setRead((r) => mergeRead(r, loadRead(key)));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [key]);
  const onRead = useCallback(
    (thread: ThreadId, at: string) =>
      setRead((r) => {
        const next = markRead(r, thread, at);
        if (next === r) return r;
        // Merge with the stored marks (another tab may have written since) before writing back.
        const merged = mergeRead(loadRead(key), next);
        try {
          localStorage.setItem(key, JSON.stringify(merged));
        } catch {
          // Storage full or refused: the marks last until the page closes.
        }
        return merged;
      }),
    [key],
  );
  return [read, onRead];
}

/** Public events that arrive while the screen is open, stamped on the server's clock, for the crew feed. */
function useLiveEvents(view: PlayerView, offset: number): readonly FeedEvent[] {
  const seen = useRef<number | null>(null);
  const [events, setEvents] = useState<readonly FeedEvent[]>([]);
  useEffect(() => {
    const top = view.ledger.reduce((n, e) => Math.max(n, e.seq), 0);
    if (seen.current === null) {
      seen.current = top;
      return;
    }
    const since = seen.current;
    seen.current = Math.max(since, top);
    const fresh = view.ledger.filter((e) => e.seq > since && feedWorthy(e.event));
    if (fresh.length === 0) return;
    const at = new Date(Date.now() + offset).toISOString();
    const name = namesOf(view);
    setEvents((xs) => [...xs, ...fresh.map((e) => ({ key: String(e.seq), at, text: describeEvent(e.event, { me: view.me.id, name }) }))].slice(-60));
  }, [view, offset]);
  return events;
}

/** The scripted bot lines due so far (design §14), each stamped once on the server's clock when it first shows and kept in this browser so a reload doesn't reorder or re-badge them. No LLM call. */
function useScriptedLines(gameId: string, view: PlayerView, offset: number): readonly ChatMessage[] {
  const key = botLinesKey(gameId, view.me.id);
  const [stamps, setStamps] = useState<Readonly<Record<string, string>>>(() => loadStamps(key));
  useEffect(() => {
    const next = stampDueLines(view, stamps, new Date(Date.now() + offset).toISOString());
    if (Object.keys(next).length === Object.keys(stamps).length) return;
    saveStamps(key, next);
    setStamps(next);
  }, [view, offset, stamps, key]);
  return useMemo(() => dueBotLines(view).map((l) => scriptedMessage(l, stamps[l.id] ?? new Date(Date.now() + offset).toISOString())), [view, stamps, offset]);
}

/**
 * The open thread, the DMs opened without a message yet (they keep their tab)
 * and where the open thread is scrolled to (null: following the latest). Held
 * here, not in the panel, so a laptop side-tab switch comes back to the same
 * place (#221).
 */
export function useChatPlace(): [ThreadId, (t: ThreadId) => void, readonly PlayerId[], React.RefObject<number | null>] {
  const [thread, setThread] = useState<ThreadId>("crew");
  const [opened, setOpened] = useState<readonly PlayerId[]>([]);
  const scroll = useRef<number | null>(null);
  const onThread = useCallback((t: ThreadId) => {
    setThread(t);
    const p = partnerOf(t);
    if (p) setOpened((xs) => (xs.includes(p) ? xs : [...xs, p]));
  }, []);
  return [thread, onThread, opened, scroll];
}

/** The chat panel for the game shell, and the unread count for its tab (the read marks and the feed live here, so they follow the game while the panel is closed). */
export function useGameChat({ gameId, view, channel, dmNotices, talkingBots }: { gameId: string; view: PlayerView; channel: GameChannel; dmNotices: boolean; talkingBots: boolean }) {
  const [read, onRead] = useChatRead(gameId, view.me.id);
  // Held here, not in the panel: the shell unmounts the panel when its sheet closes or a meeting takes the sheet.
  const [drafts, setDrafts] = useState<ChatDrafts>({});
  const onDraft = useCallback((thread: ThreadId, text: string) => setDrafts((d) => ({ ...d, [thread]: text })), []);
  const [thread, onThread, opened, scroll] = useChatPlace();
  const events = useLiveEvents(view, channel.offset);
  const scripted = useScriptedLines(gameId, view, channel.offset);
  const chat = useMemo(() => ({ ...channel.chat, messages: [...channel.chat.messages, ...scripted].sort((a, b) => a.at.localeCompare(b.at)) }), [channel.chat, scripted]);
  const me = view.me.id;
  const people = useMemo<ChatPerson[]>(() => seatsOf(view).map((s) => ({ id: s.id, name: s.name, isBot: s.isBot })), [view]);
  const evidence = useMemo(() => {
    const name = namesOf(view);
    return shareableEntries(view)
      .slice(0, 40)
      .map((e) => ({ seq: e.seq, text: describeEvent(e.event, { me, name }) }));
  }, [view, me]);
  // The shell mounts the panel only while it is on screen, so what it shows counts as read.
  const node = (
    <ChatPanel
      me={me}
      people={people}
      chat={chat}
      read={read}
      onRead={onRead}
      send={channel.sendChat}
      connection={channel.connection}
      evidence={evidence}
      events={events}
      dmNotices={dmNotices}
      botsRead={talkingBots && rulesetOfView(view).id !== "learn" && view.phase.kind !== "ended" && view.phase.kind !== "aborted"}
      drafts={drafts}
      onDraft={onDraft}
      thread={thread}
      opened={opened}
      onThread={onThread}
      scroll={scroll}
      className="shell-chat"
    />
  );
  return { unread: totalUnread(chat, me, read), node };
}
