/**
 * NERVES — the client half of the nervous system (backend: `app/modules/body/nervous.py`).
 *
 * Notifications are not all equal: a failed payment and a new follower must
 * never share a rank. The server stamps each row with a `nerve_class` at birth;
 * this module gives the UI the same priority brain so lists sort the way a
 * spine orders a queue — reflex first, proprioception last, chronology inside
 * each class. Unknown classes sort as `touch`: quiet is the safe default.
 */

export const NERVE_RANK = {
  reflex: 0,
  pain: 1,
  touch: 2,
  proprioception: 3,
};

export function nerveRank(nerveClass) {
  return NERVE_RANK[nerveClass] ?? NERVE_RANK.touch;
}

/**
 * Urgent-first, newest-first within each class. Stable and pure: the same
 * input always produces the same queue.
 */
export function urgentFirst(rows) {
  return [...rows].sort((a, b) => {
    const byNerve = nerveRank(a.nerve) - nerveRank(b.nerve);
    if (byNerve !== 0) return byNerve;
    return new Date(b.at || 0) - new Date(a.at || 0);
  });
}

/** The two classes a row may wear visibly; everything else stays quiet. */
export function isUrgent(nerveClass) {
  return nerveClass === "reflex" || nerveClass === "pain";
}
