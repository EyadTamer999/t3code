import { pendingChildRequestTimes } from "@t3tools/client-runtime/state/threads";
import { Atom } from "effect/reactivity";

import { environmentThreadShells } from "../../state/threads";

const sameTimes = (
  left: ReadonlyMap<string, ReadonlyArray<number>>,
  right: ReadonlyMap<string, ReadonlyArray<number>>,
) =>
  left.size === right.size &&
  [...right].every(([key, times]) => {
    const other = left.get(key);
    return (
      other !== undefined &&
      other.length === times.length &&
      other.every((at, i) => at === times[i])
    );
  });

let previous: ReadonlyMap<string, ReadonlyArray<number>> = new Map();

/** Settles on the same map while times hold, so streaming threads do not re-render Home. */
export const childRequestTimesAtom = Atom.make((get) => {
  const next = pendingChildRequestTimes(get(environmentThreadShells.threadShellsAtom));
  if (sameTimes(previous, next)) return previous;
  previous = next;
  return next;
}).pipe(Atom.withLabel("mobile:since-last-visit:child-request-times"));
