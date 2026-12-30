// The same event kept in several calendars is shown once. Shared by the page and the server (Duet).
//   list:  events with { cal, allDay, start, title, uid }
//   order: ids of the visible calendars, most important first (the primary calendar, then list order)
// Two events are the same when they start together and share a title or a UID, in different calendars;
// repeats inside one calendar are kept. Returns a Set with the events to leave out.
export function duplicateEvents(list, order) {
  const out = new Set(), rank = new Map(order.map((id, i) => [id, i])), seen = new Map();   // key -> calendar that shows it
  for (const e of list.filter(x => rank.has(x.cal)).sort((a, b) => rank.get(a.cal) - rank.get(b.cal))) {
    const at = (e.allDay ? 'd' : 't') + e.start, title = (e.title || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
    const keys = [title && at + '|t|' + title, e.uid && at + '|u|' + e.uid].filter(Boolean);
    if (keys.some(k => seen.has(k) && seen.get(k) !== e.cal)) out.add(e);
    else for (const k of keys) seen.set(k, e.cal);
  }
  return out;
}
// visible calendars in order of importance
export function calendarOrder(ids, primary, hidden) {
  const order = ids.filter(id => !hidden.includes(id));
  if (order.includes(primary)) order.unshift(...order.splice(order.indexOf(primary), 1));
  return order;
}
