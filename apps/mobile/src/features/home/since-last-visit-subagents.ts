import { Atom } from "effect/reactivity";

import { environmentThreadShells } from "../../state/threads";
import { subagentRequestTimes } from "./since-last-visit";

const sameTimes = (left: ReadonlyMap<string, number>, right: ReadonlyMap<string, number>) =>
  left.size === right.size && [...right].every(([key, at]) => left.get(key) === at);

let previous: ReadonlyMap<string, number> = new Map();

/** Settles on the same map while times hold, so streaming threads do not re-render Home. */
export const subagentRequestTimesAtom = Atom.make((get) => {
  const next = subagentRequestTimes(get(environmentThreadShells.threadShellsAtom));
  if (sameTimes(previous, next)) return previous;
  previous = next;
  return next;
}).pipe(Atom.withLabel("mobile:since-last-visit:subagent-request-times"));
