// Module 7 · Business Report, Stage 1
// n8n node: "Set report period" (Code node, Mode: Run Once for All Items, Language: JavaScript)
// Runs after any of the three triggers: "Every day at 09:15", "Every Monday at 09:30", "Run now (manual test)".
//
// Works out WHICH report this is and WHICH time window it covers, in India time (UTC+05:30, no daylight saving).
//   daily  = yesterday, 00:00 to 00:00
//   weekly = last Monday 00:00 to this Monday 00:00
//   prev_* = the window of the same length just before it (for "compared with last time")
// Windows are half-open: an order at exactly 00:00 belongs to the new day, never to both.
//
// For tests only (passed with `docker compose exec -e ... n8n n8n execute`, so no restart is needed):
//   REPORT_TYPE = daily | weekly   (used when no schedule trigger fired)
//   REPORT_DATE = YYYY-MM-DD       (report the period that CONTAINS this day instead of the last finished one)

const IST_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

let weeklyFired = false;
try { weeklyFired = $('Every Monday at 09:30').isExecuted; } catch (e) { weeklyFired = false; }
const envType = String($env.REPORT_TYPE || '').trim().toLowerCase();
const reportType = weeklyFired ? 'weekly' : (envType === 'weekly' ? 'weekly' : 'daily');

// Midnight (India time) of a given India-time calendar day, as a real instant.
const istMidnight = (y, m, d) => new Date(Date.UTC(y, m, d) - IST_MS);
// The India-time calendar day of an instant: { y, m, d, dow } (dow 0 = Sunday).
const istDay = (instant) => {
  const s = new Date(instant.getTime() + IST_MS);
  return { y: s.getUTCFullYear(), m: s.getUTCMonth(), d: s.getUTCDate(), dow: s.getUTCDay() };
};

const reportDate = String($env.REPORT_DATE || '').trim();
let end;
if (reportDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(reportDate);
  if (!m) throw new Error(`REPORT_DATE must look like 2026-11-18, got "${reportDate}"`);
  const dayStart = istMidnight(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (reportType === 'daily') {
    end = new Date(dayStart.getTime() + DAY_MS);
  } else {
    const k = istDay(dayStart);
    const sinceMonday = (k.dow + 6) % 7;
    end = new Date(dayStart.getTime() + (7 - sinceMonday) * DAY_MS);
  }
} else {
  const t = istDay(new Date());
  const todayStart = istMidnight(t.y, t.m, t.d);
  if (reportType === 'daily') {
    end = todayStart;
  } else {
    const sinceMonday = (t.dow + 6) % 7;
    end = new Date(todayStart.getTime() - sinceMonday * DAY_MS);   // this Monday 00:00
  }
}

const len = (reportType === 'daily' ? 1 : 7) * DAY_MS;
const start = new Date(end.getTime() - len);
const prevStart = new Date(start.getTime() - len);

const fmt = (d, withYear) => new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}),
}).format(d);
const lastDay = new Date(end.getTime() - 1);
const label = reportType === 'daily'
  ? fmt(start, true)
  : `${fmt(start, istDay(start).y !== istDay(lastDay).y)} – ${fmt(lastDay, true)}`;

return [{
  json: {
    report_type: reportType,
    period_start: start.toISOString(),
    period_end: end.toISOString(),
    prev_start: prevStart.toISOString(),
    prev_end: start.toISOString(),
    label,
  },
}];
