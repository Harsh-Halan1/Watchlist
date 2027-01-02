export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function scheduleDateKey(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-');
}

export function scheduleDays(items, start) {
  const end = start + WEEK_MS;
  const date = new Date(start);
  date.setHours(0, 0, 0, 0);
  const days = [];
  while (date.getTime() < end) {
    days.push({ key: scheduleDateKey(date), date: date.getTime(), episodes: [] });
    date.setDate(date.getDate() + 1);
  }
  const byKey = new Map(days.map(day => [day.key, day]));
  for (const item of items) {
    const time = item.airingAt * 1000;
    if (time <= start || time >= end) continue;
    byKey.get(scheduleDateKey(new Date(time)))?.episodes.push(item);
  }
  const first = days.findIndex(day => day.episodes.length);
  if (first === -1) return [];
  let last = days.length - 1;
  while (!days[last].episodes.length) last--;
  return days.slice(first, last + 1);
}
