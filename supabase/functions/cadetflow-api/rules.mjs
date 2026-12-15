// Plain rules used by the cadetflow-api function and by the automated tests (no imports, no I/O).

export const YEARS = ['1st', '2nd', '3rd'];
export const CUTOFF_MIN = 30;               // cadets can send a late/absence request until 30 minutes before reporting
export const PAST_AFTER_MS = 3 * 3600000;   // a parade moves to "Past parades" 3 hours after reporting time

// ---- Who can do what -------------------------------------------------------------------------
// Powers come from the cadet's rank on the roster; the administrator can do everything.
export const RANKS = ['CDT', 'LCPL', 'CPL', 'SGT', 'CQMS', 'CSM', 'JUO', 'SUO'];
const atLeast = (rank, min) => RANKS.indexOf(rank) >= RANKS.indexOf(min);
export const PERMISSIONS = {
  write: r => atLeast(r, 'LCPL'),          // save the shared data at all
  task: r => atLeast(r, 'LCPL'),           // create and mark tasks, special events, updates
  callout: r => atLeast(r, 'LCPL'),        // +1 work call-outs on Availability
  parade: r => r === 'JUO' || r === 'SUO', // create and edit parades, send parade notifications
  requests: r => atLeast(r, 'SGT'),        // see and approve late/absence requests, reports
  attendance: r => atLeast(r, 'SGT'),      // mark parade attendance
  uniform: r => r === 'CQMS',              // place orders, mark arrived, approve payments, prices
  admin: () => false,                      // roster, timetables, accounts, deleting, restoring
};
// A POC (point of contact) account can also mark attendance and create tasks, whatever their rank.
export const POC_POWERS = ['write', 'task', 'attendance'];
/** who: { admin: boolean, poc?: boolean, rank: 'CDT'… | null } of an approved account. */
export function can(who, perm) {
  if (!who) return false;
  if (who.admin) return true;
  if (who.poc && POC_POWERS.includes(perm)) return true;
  const rank = RANKS.includes(who.rank) ? who.rank : null;
  return !!rank && !!PERMISSIONS[perm]?.(rank);
}

// Requests (late/absence, leave, mess duty let-off): a sergeant sees and decides only those of cadets in their own
// company; the CQMS, CSM, JUOs, SUOs and the administrator see all. A sergeant with no company set sees all.
export const ALL_REQUEST_RANKS = ['CQMS', 'CSM', 'JUO', 'SUO'];
/** who: { admin, poc?, rank, cadet } of the senior; cadet: the roster entry the request is about. */
export function requestsFor(who, cadet) {
  if (!can(who, 'requests')) return false;
  if (who.admin || ALL_REQUEST_RANKS.includes(who.rank)) return true;
  const mine = String(who.cadet?.company || '');
  if (!mine || mine === 'No company') return true;
  return !!cadet && String(cadet.company || '') === mine;
}
export const SCOPE_DENIED = "Only a sergeant of that cadet's company, or the CSM, CQMS, JUOs and SUOs, can do this.";

// Notifications cannot be switched off one kind at a time: each goes exactly to the people it is about (a parade's
// company, years and wing; a notice's audience), on every device where they turned notifications on.
export const WINGS = ['SD', 'SW'];
/** Wing a parade, notice, sign-up or task is limited to; [] = both. */
export function audienceWings(x) {
  const list = WINGS.filter(w => Array.isArray(x?.wings) && x.wings.includes(w));
  return list.length === WINGS.length ? [] : list;
}

/** Years a parade is limited to; [] = every year (same as the site's normalizeYears). */
export function paradeYears(pd) {
  const list = YEARS.filter(y => Array.isArray(pd?.years) && pd.years.includes(y));
  return list.length === YEARS.length ? [] : list;
}

/** Is this cadet expected at the parade? Same rule as the site's cadetInEvent for a parade. */
export function inParade(cadet, pd) {
  if (!cadet || !pd) return false;
  if (Array.isArray(pd.cadetIds) && pd.cadetIds.length) return pd.cadetIds.map(String).includes(String(cadet.id));
  if (pd.scope && pd.scope !== 'All' && cadet.company !== pd.scope) return false;
  const wings = audienceWings(pd);
  if (wings.length && !wings.includes(cadet.wing === 'SW' ? 'SW' : 'SD')) return false;
  const years = paradeYears(pd);
  return !years.length || years.includes(cadet.year);
}

/** Who the parade is for, in words, for the notification. */
export function audienceText(pd) {
  if (Array.isArray(pd.cadetIds) && pd.cadetIds.length) return `${pd.cadetIds.length} picked cadet${pd.cadetIds.length === 1 ? '' : 's'}`;
  const scope = !pd.scope || pd.scope === 'All' ? 'All companies' : String(pd.scope);
  const years = paradeYears(pd), wings = audienceWings(pd);
  return scope + (years.length ? ` (${years.join(' & ')} year)` : '') + (wings.length ? ` · ${wings[0]} only` : '');
}

/**
 * Accounts to notify about a parade: approved accounts whose cadet is expected at it.
 * Accounts not linked to any cadet (staff) get every parade.
 * profiles: [{ user_id, cadet_id, status }]; leaves (optional): cadets on approved leave that day are left out.
 */
export function paradeRecipients(profiles, cadets, pd, leaves = null) {
  const byId = new Map((cadets || []).filter(c => c && c.id != null).map(c => [String(c.id), c]));
  return (profiles || [])
    .filter(p => p && p.status === 'approved')
    .filter(p => !p.cadet_id || inParade(byId.get(String(p.cadet_id)), pd))
    .filter(p => !leaves || !p.cadet_id || !onLeave(leaves, p.cadet_id, Number(pd.reportAt)))
    .map(p => p.user_id);
}

// ---- Leave for several days ---------------------------------------------------------------------
// Approved leave is kept in the shared data as state.leaves: [{ id, cadetId, from, to }] with dates
// 'YYYY-MM-DD' (India time), first and last day included. The reason stays with the request.
const DAY = /^\d{4}-\d\d-\d\d$/;
/** The approved leave covering this cadet at this moment, or null. */
export function onLeave(leaves, cadetId, ms) {
  const day = istDay(ms).date;
  return (Array.isArray(leaves) ? leaves : []).find(l => l && String(l.cadetId) === String(cadetId) && DAY.test(l.from) && DAY.test(l.to) && l.from <= day && day <= l.to) || null;
}
/** Request rows for leave use parade_id 'leave:<first day>' (they are not about one parade). */
export const isLeaveRequest = r => String(r?.parade_id || '').startsWith('leave:');

/**
 * How a parade counts for a cadet, the same as the site's profile: attended (present or late),
 * missed (absent without a report), excused (absence report or leave), or unmarked.
 */
export function attendanceOf(pd, cadetId, leaves) {
  const m = pd?.marks?.[cadetId];
  const rep = (Array.isArray(pd?.reports) ? pd.reports : []).find(r => r && r.cadetId === cadetId);
  if (m === 'present' || m === 'late') return 'attended';
  if (rep && rep.kind === 'absent') return 'excused';
  if (onLeave(leaves, cadetId, Number(pd.reportAt))) return 'excused';
  if (m === 'absent') return rep ? 'excused' : 'missed';
  return 'unmarked';
}

/** Can a cadet still send (or change) a request for this parade? */
export function requestsOpen(pd, now = Date.now()) {
  return !!pd && now < Number(pd.reportAt) - CUTOFF_MIN * 60000;
}

/**
 * Housekeeping for late/absence requests.
 *   deleteRows:  requests for parades that no longer exist (row and screenshot go)
 *   clearImages: decided requests whose parade is over (screenshot goes, the row stays)
 * requests: [{ id, parade_id, status, image_path }]
 */
export function requestCleanup(requests, parades, now = Date.now()) {
  const byId = new Map((parades || []).filter(p => p && p.id).map(p => [p.id, p]));
  const deleteRows = [], clearImages = [];
  for (const r of requests || []) {
    if (isLeaveRequest(r)) {
      // Leave: the screenshot goes once it is decided and the leave is over.
      if (r.image_path && r.status !== 'pending' && r.to_date && Date.parse(String(r.to_date).slice(0, 10) + 'T23:59:59+05:30') < now) clearImages.push(r);
      continue;
    }
    const pd = byId.get(r.parade_id);
    if (!pd) deleteRows.push(r);
    else if (r.image_path && r.status !== 'pending' && Number(pd.reportAt) + PAST_AFTER_MS < now) clearImages.push(r);
  }
  return { deleteRows, clearImages };
}

/** The report an approved request adds to the parade (replaces any earlier report for that cadet). */
export function approvedReport(request, decider) {
  return {
    id: `rep-req-${request.id}`, cadetId: request.cadet_id, kind: request.kind, reason: request.reason,
    informedTo: decider.cadetId || '', at: Date.parse(request.created_at), by: decider.name,
    fromCadet: true, requestId: request.id, approvedAt: Date.now(),
  };
}

// ---- Uniform -------------------------------------------------------------------------------------
// Like a shopping cart. A request waits (requested) until the CQMS orders it: each time the CQMS
// orders, the items picked get one order id, however many there are (ordered). When the CQMS gets
// them they are marked received by the CQMS (status 'arrived'); the cadet is told to collect them at
// their next parade and how much to pay. The CQMS then marks them collected (status 'received').
// Paying is separate from collecting: a cadet can pay before or after. Payment: pay = { status:
// 'submitted' | 'approved' | 'rejected', ... }; older entries may carry paid: true.
export const UNIFORM_STATUS = ['requested', 'ordered', 'arrived', 'received'];
export const UNIFORM_ITEMS = [
  { key: 'hackle', label: 'Hackle' }, { key: 'beret', label: 'Beret', sized: true, sizeLabel: 'Beret size', sizeHint: 'e.g. 57' },
  { key: 'nameplate', label: 'Nameplate' },
  { key: 'ncc-badge', label: 'NCC badge' }, { key: 'camp-badge', label: 'Camp badge' }, { key: 'lanyard', label: 'Lanyard' },
  { key: 'shoelace', label: 'Shoelace' }, { key: 'socks', label: 'Socks' }, { key: 'belt', label: 'Belt' },
  { key: 'dms', label: 'DMS boots', sized: true, sizeLabel: 'DMS size', sizeHint: 'e.g. 8' },
  { key: 'custom', label: 'Something else' },
];
export function uniformLabelOf(r) {
  const base = r.item === 'custom' ? (String(r.custom || '').trim() || 'Other item') : (UNIFORM_ITEMS.find(i => i.key === r.item)?.label || r.item);
  return base + (r.size ? ` (size ${r.size})` : '');
}
export function uniformKeyOf(r) {
  return r.item === 'custom' ? 'custom:' + String(r.custom || '').trim().toLowerCase() : r.item;
}
/** Price of one, as the bill counts it: placed requests keep their price, others use the price list. */
export function uniformUnitOf(r, prices) {
  if (r.status !== 'requested' && r.unitPrice != null) return Number(r.unitPrice);
  const p = (prices || []).find(x => x && x.id === uniformKeyOf(r));
  return p && p.price != null && Number.isFinite(Number(p.price)) ? Number(p.price) : null;
}
export function uniformPaid(r) { return r.pay?.status === 'approved' || r.paid === true; }
/**
 * Why this item cannot be marked collected yet ('' when it can): the CQMS must have it.
 * Paying does not hold it up: a cadet can pay after collecting.
 */
// eslint-disable-next-line no-unused-vars
export function uniformReceiveBlock(r, prices) {
  if (r.status === 'received') return 'Already collected.';
  if (r.status === 'requested') return 'CQMS has not ordered it yet.';
  if (r.status === 'ordered') return 'CQMS has not received it from the shop yet.';
  return '';
}
/** Items a cadet owes money for: the CQMS has them (or they were collected), they have a price, not paid. */
export function uniformOwes(r, prices) {
  if (!r || (r.status !== 'arrived' && r.status !== 'received') || uniformPaid(r)) return false;
  return (uniformUnitOf(r, prices) || 0) > 0;
}
/** What a list of requests costs (unpriced ones count as 0). */
export function uniformAmount(list, prices) {
  return (list || []).reduce((s, r) => s + (uniformUnitOf(r, prices) || 0) * (Number(r.qty) || 1), 0);
}
/**
 * Collected items still not paid: the CQMS hears once 24 hours after the cadet collected them, and
 * again after 3 days. One entry per cadet and stage, for the cadet's oldest such collection.
 */
export const UNPAID_STAGES = [{ stage: 1, after: 24 * 3600000 }, { stage: 2, after: 72 * 3600000 }];
export function uniformUnpaidDue(state, now = Date.now()) {
  const prices = state?.uniformPrices || [];
  const byCadet = new Map();
  for (const r of Array.isArray(state?.uniform) ? state.uniform : []) {
    if (!r || r.status !== 'received' || !uniformOwes(r, prices) || r.pay?.status === 'submitted') continue;
    const list = byCadet.get(String(r.cadetId)) || [];
    list.push(r);
    byCadet.set(String(r.cadetId), list);
  }
  const out = [];
  for (const [cadetId, list] of byCadet) {
    const oldest = list.reduce((a, r) => (Number(r.receivedAt || 0) < Number(a.receivedAt || 0) ? r : a), list[0]);
    const age = now - Number(oldest.receivedAt || now);
    const stages = UNPAID_STAGES.filter(x => age >= x.after).map(x => x.stage);
    if (!stages.length) continue;
    out.push({ cadetId, stages, oldestId: String(oldest.id), amount: uniformAmount(list, prices), items: list.map(r => uniformLabelOf(r) + (Number(r.qty) > 1 ? ` x${r.qty}` : '')) });
  }
  return out;
}
/**
 * The next uniform order's deadline ('YYYY-MM-DD', India time): everyone is reminded the evening
 * before (from 6 pm), and the CQMS on the day itself (from 9 am). Returns the stages due now.
 */
export function uniformDeadlineDue(date, now = Date.now()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return [];
  const day = istDay(now);
  const eve = istDay(Date.parse(`${date}T12:00:00+05:30`) - 86400000).date;
  const out = [];
  if (day.date === eve && day.hour >= 18) out.push('eve');
  if (day.date === date && day.hour >= 9) out.push('day');
  return out;
}
/**
 * Payment screenshots that can go: every item they paid for is approved (or was removed), or the
 * payment was turned down more than 30 days ago. Approved screenshots go at once to save storage.
 * Returns the proofIds whose file can be deleted.
 */
export function payProofsToDelete(requests, now = Date.now()) {
  const byProof = new Map();
  for (const r of requests || []) {
    if (!r?.pay?.proofId || !r.pay.file) continue;
    const list = byProof.get(r.pay.proofId) || [];
    list.push(r);
    byProof.set(r.pay.proofId, list);
  }
  const out = [];
  for (const [proofId, list] of byProof) {
    const done = list.every(r => r.pay.status === 'approved');
    const stale = list.every(r => r.pay.status === 'rejected' && now - Number(r.pay.decidedAt || r.pay.at || 0) > 30 * 86400000);
    if (done || stale) out.push(proofId);
  }
  return out;
}

// ---- Reminders -------------------------------------------------------------------------------------
export const REMIND_BEFORE_MS = 2 * 3600000;  // parade reminders go out 2 hours before reporting time
export const REMIND_LATEST_MS = 15 * 60000;    // ...but not when it is less than 15 minutes away
export const MESS_REMIND_HOUR = 18;           // mess duty: from 6 pm (India time) the evening before
const IST_OFFSET_MS = 5.5 * 3600000;
/** 'YYYY-MM-DD' and the hour, in India time. */
export function istDay(ms) {
  const d = new Date(ms + IST_OFFSET_MS);
  return { date: d.toISOString().slice(0, 10), hour: d.getUTCHours() };
}
/** Parades that need their reminder now (each is sent once; the caller records that). */
export function paradesToRemind(parades, now = Date.now()) {
  return (parades || []).filter(p => p && p.id && Number.isFinite(Number(p.reportAt)))
    .filter(p => { const left = Number(p.reportAt) - now; return left <= REMIND_BEFORE_MS && left > REMIND_LATEST_MS; });
}
/** Mess duty days whose cadets should be told now: tomorrow's from 6 pm, or today's if it was missed. */
export function messToRemind(days, now = Date.now()) {
  const { date: today, hour } = istDay(now);
  const tomorrow = istDay(now + 86400000).date;
  return (days || []).filter(d => d && d.id && Array.isArray(d.cadetIds) && d.cadetIds.length)
    .filter(d => d.date === today ? hour < 20 : d.date === tomorrow && hour >= MESS_REMIND_HOUR);
}
/**
 * Mess duty: does this parade have refreshments? The CQMS turns them on per parade (pd.refreshments).
 * Parades from before the switch existed count as having them when mess duty was already planned.
 */
export function hasRefreshments(pd, days) {
  if (!pd) return false;
  if (pd.refreshments === true) return true;
  if (pd.refreshments === false) return false;
  return (Array.isArray(days) ? days : []).some(d => d && d.paradeId === pd.id);
}
/** A local goes home after the parade: never on refreshments returning duty (roster tick; older saves: messConfig.exempt). */
export function isLocal(cadet, config) {
  return !!cadet && (cadet.local === true || (Array.isArray(config?.exempt) ? config.exempt : []).map(String).includes(String(cadet.id)));
}
/** The medical exemption covering this cadet on this day ('YYYY-MM-DD'), or null. */
export function medicalOn(medical, cadetId, date) {
  const day = String(date || '');
  return (Array.isArray(medical) ? medical : []).find(m => m && String(m.cadetId) === String(cadetId) && DAY.test(m.from) && DAY.test(m.to) && m.from <= day && day <= m.to) || null;
}
/**
 * Can this cadet do refreshments returning duty at this parade? Only cadets (rank CDT, no rank holders), from the
 * years in the settings (1st and 2nd by default), not the locals, coming to that parade (expected, not excused,
 * not on leave) and not on medical exemption that day.
 */
export function messCanDo(cadet, pd, date, config, leaves, medical) {
  if (!cadet) return false;
  if (cadet.rank && cadet.rank !== 'CDT') return false;
  const years = (Array.isArray(config?.years) ? config.years : []).filter(y => YEARS.includes(y));
  if (!(years.length ? years : ['1st', '2nd']).includes(cadet.year)) return false;
  if (isLocal(cadet, config)) return false;
  if (pd && (!inParade(cadet, pd) || excusedFrom(pd, cadet.id))) return false;
  const day = String(date || '');
  if (medicalOn(medical, cadet.id, day)) return false;
  return !(Array.isArray(leaves) ? leaves : []).some(l => l && String(l.cadetId) === String(cadet.id) && DAY.test(l.from) && DAY.test(l.to) && l.from <= day && day <= l.to);
}

/** Cadets at each parade's mess duty (messConfig.perDay, 4 when not set). */
export function messPerDay(config) { return Math.min(30, Math.max(1, Math.round(Number(config?.perDay)) || 4)); }
/** 6 pm (India time) the evening before the day of a parade, in ms. */
export function messEveningBefore(reportAt) {
  const day = istDay(Number(reportAt)).date;
  return Date.parse(`${day}T${String(MESS_REMIND_HOUR).padStart(2, '0')}:00:00+05:30`) - 86400000;
}
/**
 * Refreshments returning duty at a parade with refreshments: nobody is picked automatically.
 *   'all'    at once: the cadets who can do it at that parade hear that volunteers are wanted;
 *   'leads'  if places are still empty: the lance corporals and corporals coming to it are told to pick by hand
 *            (from 6 pm the evening before, at least 2 hours after 'all', at the latest 1 hour before reporting).
 * Each call is made once (day.asked records them). Returns the call due now, or null.
 */
export function messCallDue(pd, day, perDay, now = Date.now()) {
  if (!pd || !(Number(pd.reportAt) > now)) return null;
  if ((Array.isArray(day?.cadetIds) ? day.cadetIds.length : 0) >= perDay) return null;
  const asked = day && day.asked && typeof day.asked === 'object' ? day.asked : {};
  const H = 3600000, at = Number(pd.reportAt);
  if (!asked.all) return 'all';
  if (!asked.leads) {
    const due = Math.max(asked.all + 15 * 60000, Math.min(Math.max(asked.all + 2 * H, messEveningBefore(at)), at - H));
    return now >= due ? 'leads' : null;
  }
  return null;
}
/** Every parade with refreshments whose next mess duty call is due now: [{ pd, stage }]. */
export function messCallsDue(state, now = Date.now()) {
  const days = Array.isArray(state?.messDuty) ? state.messDuty : [], per = messPerDay(state?.messConfig);
  return (Array.isArray(state?.parades) ? state.parades : []).filter(p => p && p.id && hasRefreshments(p, days))
    .map(pd => ({ pd, stage: messCallDue(pd, days.find(d => d && d.paradeId === pd.id), per, now) })).filter(x => x.stage);
}
/** Is this cadet excused from the parade (an absent report)? */
export function excusedFrom(pd, cadetId) {
  return (Array.isArray(pd?.reports) ? pd.reports : []).some(r => r && String(r.cadetId) === String(cadetId) && r.kind === 'absent');
}
/** Who looks after mess duty: lance corporals and corporals, and POCs below sergeant. */
export function messLeadRank(cadet) {
  const rank = String(cadet?.rank || 'CDT').toUpperCase();
  return rank === 'LCPL' || rank === 'CPL' || (cadet?.poc === true && rank === 'CDT');
}

/** Item ids for "seen by": 'notice:<id>' or 'parade:<id>'. */
export const SEEN_ITEM = /^(notice|parade):[A-Za-z0-9_.:-]{1,128}$/;

// ---- Weekly summary for the administrator (Sunday evening) --------------------------------------
export const WEEKLY_HOUR = 18; // from 6 pm India time on Sundays
/** Day of the week in India time: 0 = Sunday. */
export function istWeekday(ms) { return new Date(ms + IST_OFFSET_MS).getUTCDay(); }
const COMPANIES = ['Jessami', 'Kohima', 'Naushera'];
const pctOf = (a, n) => (n ? Math.round(a / n * 100) : null);
/**
 * The week's numbers: parades held in the last 7 days, attendance overall and by company, cadets
 * under 75% over all parades so far (with at least 3 counted), and uniform money not yet paid.
 */
export function weekSummary(state, now = Date.now()) {
  const cadets = (Array.isArray(state?.cadets) ? state.cadets : []).filter(c => c && c.id != null);
  const parades = (Array.isArray(state?.parades) ? state.parades : []).filter(p => p && Number.isFinite(Number(p.reportAt)) && Number(p.reportAt) <= now);
  const leaves = state?.leaves || [];
  const week = parades.filter(p => Number(p.reportAt) > now - 7 * 86400000);
  const tally = {}; let att = 0, cnt = 0;
  for (const pd of week) for (const c of cadets) {
    if (!inParade(c, pd)) continue;
    const st = attendanceOf(pd, String(c.id), leaves);
    if (st !== 'attended' && st !== 'missed') continue;
    const t = tally[c.company] || (tally[c.company] = { a: 0, n: 0 });
    t.n++; cnt++; if (st === 'attended') { t.a++; att++; }
  }
  const byCompany = COMPANIES.filter(k => tally[k]).map(k => ({ company: k, pct: pctOf(tally[k].a, tally[k].n) }));
  const under = [];
  for (const c of cadets) {
    let a = 0, n = 0;
    for (const pd of parades) {
      if (!inParade(c, pd)) continue;
      const st = attendanceOf(pd, String(c.id), leaves);
      if (st === 'attended') { a++; n++; } else if (st === 'missed') n++;
    }
    if (n >= 3 && a / n < 0.75) under.push({ id: String(c.id), name: `${c.rank || 'CDT'} ${c.name}`, pct: pctOf(a, n) });
  }
  under.sort((x, y) => x.pct - y.pct);
  // Money owed: items the CQMS already has or handed over, not paid yet.
  const owed = uniformAmount((Array.isArray(state?.uniform) ? state.uniform : []).filter(r => uniformOwes(r, state.uniformPrices || [])), state.uniformPrices || []);
  return { parades: week.length, pct: pctOf(att, cnt), byCompany, under, owed };
}

// ---- Monthly report for the administrator: the month just ended, sent on the 1st (up to the 3rd) from 9 am.
export const MONTHLY_HOUR = 9;
/** The month to report on now ('YYYY-MM', India time), or null when it is not the 1st to 3rd from 9 am. */
export function monthToReport(now = Date.now()) {
  const { date, hour } = istDay(now), day = Number(date.slice(8, 10));
  if (day > 3 || (day === 1 && hour < MONTHLY_HOUR)) return null;
  const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7));
  const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
  return `${py}-${String(pm).padStart(2, '0')}`;
}
/**
 * One month in numbers: parades held, attendance overall and by company, cadets under 75% that month
 * (with at least 2 counted parades), camps that started, and social service hours (hours x cadets).
 */
export function monthSummary(state, month) {
  const start = Date.parse(`${month}-01T00:00:00Z`) - IST_OFFSET_MS;
  const [y, m] = month.split('-').map(Number);
  const end = Date.parse(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01T00:00:00Z`) - IST_OFFSET_MS;
  const cadets = (Array.isArray(state?.cadets) ? state.cadets : []).filter(c => c && c.id != null);
  const parades = (Array.isArray(state?.parades) ? state.parades : []).filter(p => p && Number(p.reportAt) >= start && Number(p.reportAt) < end);
  const leaves = state?.leaves || [];
  const tally = {}, per = {}; let att = 0, cnt = 0;
  for (const pd of parades) for (const c of cadets) {
    if (!inParade(c, pd)) continue;
    const st = attendanceOf(pd, String(c.id), leaves);
    if (st !== 'attended' && st !== 'missed') continue;
    const t = tally[c.company] || (tally[c.company] = { a: 0, n: 0 });
    const q = per[c.id] || (per[c.id] = { a: 0, n: 0 });
    t.n++; q.n++; cnt++; if (st === 'attended') { t.a++; q.a++; att++; }
  }
  const byCompany = COMPANIES.filter(k => tally[k]).map(k => ({ company: k, pct: pctOf(tally[k].a, tally[k].n) }));
  const under = Object.values(per).filter(q => q.n >= 2 && q.a / q.n < 0.75).length;
  const inMonth = d => typeof d === 'string' && d.slice(0, 7) === month;
  const camps = (Array.isArray(state?.camps) ? state.camps : []).filter(k => k && inMonth(k.start)).length;
  const hours = (Array.isArray(state?.service) ? state.service : []).filter(x => x && inMonth(x.date))
    .reduce((s, x) => s + (Number(x.hours) || 0) * (Array.isArray(x.cadetIds) ? x.cadetIds.length : 0), 0);
  return { month, parades: parades.length, pct: pctOf(att, cnt), byCompany, under, camps, hours: Math.round(hours * 10) / 10 };
}
/** "November 2026" for 'YYYY-MM'. */
export function monthName(month) {
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${names[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

// ---- Attendance: how many more parades to reach 75%, and who just dropped below it -------------
/** Parades in a row a cadet must attend to get back to 75% (0 when already there). */
export function needFor75(attended, counted) { return Math.max(0, 3 * counted - 4 * attended); }
/**
 * Cadets who fell below 75% because of a parade marked in the last 3 days: they were at 75% or more
 * before it (with at least 3 parades counted now). One entry per cadet, for their latest counted parade.
 */
export function attendanceDrops(state, now = Date.now()) {
  const cadets = (Array.isArray(state?.cadets) ? state.cadets : []).filter(c => c && c.id != null);
  const parades = (Array.isArray(state?.parades) ? state.parades : []).filter(p => p && p.id && Number.isFinite(Number(p.reportAt)) && Number(p.reportAt) <= now)
    .sort((a, b) => Number(a.reportAt) - Number(b.reportAt));
  const leaves = state?.leaves || [];
  const out = [];
  for (const c of cadets) {
    const seq = [];
    for (const pd of parades) {
      if (!inParade(c, pd)) continue;
      const st = attendanceOf(pd, String(c.id), leaves);
      if (st === 'attended' || st === 'missed') seq.push({ pd, ok: st === 'attended' });
    }
    if (seq.length < 3) continue;
    const last = seq[seq.length - 1];
    if (last.ok || Number(last.pd.reportAt) < now - 3 * 86400000) continue;
    const a = seq.filter(x => x.ok).length, n = seq.length;
    if (a / n >= 0.75 || (a / (n - 1)) < 0.75) continue;
    out.push({ cadetId: String(c.id), paradeId: last.pd.id, pct: Math.round(a / n * 100), need: needFor75(a, n) });
  }
  return out;
}

// ---- Equipment issued by the CQMS: state.equipment = [{ id, cadetId, item, qty, dueDate?, returnedAt? }]
/** Items not returned whose due date (India time) is over. */
export function equipmentOverdue(list, now = Date.now()) {
  const today = istDay(now).date;
  return (Array.isArray(list) ? list : []).filter(e => e && e.id && e.cadetId && !e.returnedAt && DAY.test(String(e.dueDate || '')) && e.dueDate < today);
}

// ---- Sign-ups (camps, selections, drives): state.signups = [{ id, title, closesAt, seats?, scope, years?, cadetIds?, closed?, applicants }]
export function signupOpen(s, now = Date.now()) { return !!s && !s.closed && now < Number(s.closesAt); }

// ---- Practice questions for the certificate exams
export const QUIZ_CERTS = ['B', 'C', 'both'];
/** A question as typed or imported, checked; returns { q } or { error }. */
export function cleanQuestion(x) {
  const text = v => String(v ?? '').trim().replace(/\s+/g, ' ');
  const cert = String(x?.cert || '').trim().toUpperCase() === 'BOTH' ? 'both' : String(x?.cert || '').trim().toUpperCase();
  if (!QUIZ_CERTS.includes(cert)) return { error: "Certificate must be B, C or both." };
  const subject = text(x?.subject).slice(0, 60), question = text(x?.question).slice(0, 600);
  if (!subject) return { error: 'Write the subject.' };
  if (question.length < 5) return { error: 'Write the question.' };
  const options = (Array.isArray(x?.options) ? x.options : []).map(o => text(o).slice(0, 200));
  while (options.length && !options[options.length - 1]) options.pop();
  if (options.length < 2 || options.some(o => !o)) return { error: 'Give at least two answers to pick from, with no gaps.' };
  if (options.length > 6) return { error: 'Six answers at most.' };
  let answer = x?.answer;
  if (typeof answer === 'string' && /^[A-Fa-f]$/.test(answer.trim())) answer = answer.trim().toUpperCase().charCodeAt(0) - 65;
  answer = Number(answer);
  if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return { error: 'Mark which answer is right.' };
  return { q: { cert, subject, question, options, answer, explain: text(x?.explain).slice(0, 600) } };
}

/** A link for the study library: https only, no spaces. */
export function cleanLink(url) {
  const s = String(url || '').trim();
  if (s.length > 500 || !/^https:\/\/[^\s/$.?#][^\s]*$/i.test(s)) return '';
  try { const u = new URL(s); return u.protocol === 'https:' ? u.href : ''; } catch { return ''; }
}

// ---- Requests waiting for a decision: the company sergeant is reminded, then the CSM ---------------------
/**
 * Late/absence requests still waiting: the sergeants of the cadet's company 3 hours before the request
 * cutoff, the CSM 1 hour before it. Leave still waiting: the sergeants after a day, the CSM after two.
 * rows: request rows ({ id, parade_id, cadet_id, kind, status, created_at, from_date, to_date }).
 * Returns [{ row, stage: 'sgt' | 'csm' }] due now (the caller sends each once).
 */
export function requestNudgesDue(rows, parades, now = Date.now()) {
  const H = 3600000, out = [];
  const byId = new Map((parades || []).filter(p => p && p.id).map(p => [p.id, p]));
  for (const r of rows || []) {
    if (!r || r.status !== 'pending') continue;
    if (isLeaveRequest(r)) {
      const waited = now - Date.parse(r.created_at || '');
      if (!(waited > 0)) continue;
      if (r.to_date && Date.parse(String(r.to_date).slice(0, 10) + 'T23:59:59+05:30') < now) continue;
      if (waited >= 48 * H) out.push({ row: r, stage: 'csm' });
      else if (waited >= 24 * H) out.push({ row: r, stage: 'sgt' });
      continue;
    }
    const pd = byId.get(r.parade_id);
    if (!pd) continue;
    const left = Number(pd.reportAt) - CUTOFF_MIN * 60000 - now;
    if (left <= 0) continue;
    if (left <= H) out.push({ row: r, stage: 'csm' });
    else if (left <= 3 * H) out.push({ row: r, stage: 'sgt' });
  }
  return out;
}
/** Who is reminded: 'sgt' = sergeants of the cadet's company (none: the CSM); 'csm' = the CSM (none: nobody, the caller tells the administrator). */
export function nudgeTargets(cadets, cadet, stage) {
  const list = (cadets || []).filter(c => c && c.id != null);
  const csm = list.filter(c => String(c.rank || '').toUpperCase() === 'CSM');
  if (stage === 'sgt') {
    const sgts = list.filter(c => String(c.rank || '').toUpperCase() === 'SGT' && cadet && c.company === cadet.company && String(c.id) !== String(cadet.id));
    if (sgts.length) return sgts.map(c => String(c.id));
  }
  return csm.map(c => String(c.id));
}

// ---- Notices: a notice can be for some companies, years or one wing, and can be posted later --------
/** Is this notice for this cadet? (Accounts not linked to a cadet see every notice.) */
export function noticeFor(cadet, n) {
  if (!n) return false;
  if (!cadet) return true;
  return inParade(cadet, { scope: n.scope || 'All', years: n.years, wings: n.wings, cadetIds: n.cadetIds });
}
/** Notices to announce now: posted later with Notify ticked, whose time has come. */
export function scheduledNoticesDue(notices, now = Date.now()) {
  return (Array.isArray(notices) ? notices : []).filter(n => n && n.id && n.notify === true && Number(n.postAt) > 0 && Number(n.postAt) <= now && now - Number(n.postAt) < 3 * 86400000);
}

// ---- Your week: Sunday evening, each cadet hears what is coming in the next 7 days ------------------------
/**
 * The cadet's week: parades they are expected at (not on leave), their refreshments returning duty, open sign-ups
 * and volunteer tasks for them closing in the week that they have not joined. Lines of text; [] when nothing.
 */
export function weekAhead(state, cadetId, now = Date.now()) {
  const cadet = (Array.isArray(state?.cadets) ? state.cadets : []).find(c => c && String(c.id) === String(cadetId));
  if (!cadet) return [];
  const end = now + 7 * 86400000, leaves = state.leaves || [];
  const fmt = ms => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));
  const parades = (Array.isArray(state.parades) ? state.parades : []).filter(p => p && Number(p.reportAt) > now && Number(p.reportAt) <= end && inParade(cadet, p) && !onLeave(leaves, cadet.id, Number(p.reportAt)))
    .sort((a, b) => Number(a.reportAt) - Number(b.reportAt));
  const lines = [];
  if (parades.length) lines.push(`Parades: ${parades.map(p => `${fmt(Number(p.reportAt))} ${String(p.title || 'Parade')}`).join(', ')}`);
  const duty = (Array.isArray(state.messDuty) ? state.messDuty : []).filter(d => d && Array.isArray(d.cadetIds) && d.cadetIds.map(String).includes(String(cadet.id)))
    .map(d => (Array.isArray(state.parades) ? state.parades : []).find(p => p && p.id === d.paradeId)).filter(p => p && Number(p.reportAt) > now && Number(p.reportAt) <= end && hasRefreshments(p, state.messDuty));
  if (duty.length) lines.push(`Refreshments returning duty: ${duty.map(p => fmt(Number(p.reportAt))).join(', ')}`);
  const signups = (Array.isArray(state.signups) ? state.signups : []).filter(x => signupOpen(x, now) && Number(x.closesAt) <= end && inParade(cadet, x) && !(Array.isArray(x.applicants) ? x.applicants : []).some(a => a && String(a.cadetId) === String(cadet.id)));
  if (signups.length) lines.push(`Sign-ups closing: ${signups.map(x => String(x.title || 'Sign-up')).join(', ')}`);
  return lines;
}

// ---- Volunteer tasks: a task posted on the notice board; anyone it is for can join until it is full ------
/** ev.volunteer = { seats, cadetIds, noticeId, closed? }; the task is for ev.scope / ev.years / ev.wings. */
export function volunteerOpen(ev) {
  const v = ev?.volunteer;
  return !!v && !ev.archived && !v.closed && (Array.isArray(v.cadetIds) ? v.cadetIds.length : 0) < Math.max(1, Number(v.seats) || 1);
}
export function volunteerFor(cadet, ev) {
  return !!cadet && !!ev && inParade(cadet, { scope: ev.scope || 'All', years: ev.years, wings: ev.wings });
}

