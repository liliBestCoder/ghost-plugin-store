export async function checkRateLimit(db, ip, maxPerMin, nowSec) {
  if (!ip || !maxPerMin || maxPerMin <= 0) return { allowed: true, hits: 0 };
  const windowMin = Math.floor(nowSec / 60);
  const row = await db
    .prepare(
      "INSERT INTO rate_limits (ip, window_min, hits) VALUES (?, ?, 1) " +
        "ON CONFLICT (ip, window_min) DO UPDATE SET hits = hits + 1 " +
        "RETURNING hits"
    )
    .bind(ip, windowMin)
    .first();

  // Opportunistic cleanup of old windows
  if (row && Number(row.hits) === 1) {
    try {
      await db.prepare("DELETE FROM rate_limits WHERE window_min < ?").bind(windowMin - 5).run();
    } catch {
      // Non-fatal cleanup
    }
  }

  const hits = row ? Number(row.hits) : 1;
  return { allowed: hits <= maxPerMin, hits };
}
