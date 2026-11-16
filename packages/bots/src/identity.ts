// A bot's hidden identity: an action personality and a chat voice, drawn from
// the game seed, so replays and tests stay stable. design §15.1
import { VOICES } from "@skimjob/content";
import { pick, seedRng } from "@skimjob/engine";
import { PERSONALITIES, type PersonalityId } from "./personalities";

export interface BotIdentity {
  readonly personality: PersonalityId;
  readonly voice: string;
}

/**
 * The identity of the bot in `seat`. A bot seated before the start draws with
 * no round; a stand-in draws with the round it takes over. Never sent to a client.
 */
export function drawBotIdentity(gameSeed: string, seat: number, round?: number): BotIdentity {
  const first = pick(seedRng(`identity\0${gameSeed}\0${seat}\0${round ?? "start"}`), Object.keys(PERSONALITIES) as PersonalityId[]);
  return { personality: first.value, voice: pick(first.rng, VOICES).value.id };
}
