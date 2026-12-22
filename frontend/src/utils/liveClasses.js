/**
 * Shared rolling 6-session selector for Scheduled / Upcoming Class Sessions across all roles.
 * Excludes completed, cancelled, and holiday sessions; sorts chronologically by scheduled_at (then id).
 */
export function sortLiveClassesChronologically(classes = []) {
  return [...(classes || [])].sort((a, b) => {
    const tA = a?.scheduled_at ? new Date(a.scheduled_at).getTime() : 0;
    const tB = b?.scheduled_at ? new Date(b.scheduled_at).getTime() : 0;
    if (tA !== tB) return tA - tB;
    return Number(a?.id || 0) - Number(b?.id || 0);
  });
}

export function getUpcomingLiveClasses(classes = []) {
  return sortLiveClassesChronologically(classes).filter(
    (lc) => !['completed', 'cancelled', 'holiday'].includes(lc?.status)
  );
}

export function getNextSixUpcomingClasses(classes = []) {
  return getUpcomingLiveClasses(classes).slice(0, 6);
}
