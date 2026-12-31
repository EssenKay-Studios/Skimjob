// Equal shares and honesty. core §3.5, §6.2
import type { Honesty } from "./types";

/** `coins` split equally among `crew` players; what doesn't divide is the kitty. core §3.5 */
export function splitEqually(coins: number, crew: number): { readonly cut: number; readonly kitty: number } {
  const cut = Math.floor(coins / crew);
  return { cut, kitty: coins - cut * crew };
}

/** Coins handed in ÷ coins taken; 1 before any coin is taken. core §6.2 */
export const honesty = ({ handedIn, taken }: Honesty): number => (taken === 0 ? 1 : handedIn / taken);
