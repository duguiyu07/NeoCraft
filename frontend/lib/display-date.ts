const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const calendar = new Intl.DateTimeFormat('en', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: 'numeric', day: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function localParts(timestamp: number) {
  const fields = Object.fromEntries(calendar.formatToParts(timestamp).map(({type, value}) => [type, value]));
  const date = `${fields.month}月${fields.day}日`;
  return {year: fields.year, date, time: `${fields.hour}:${fields.minute}`,
    dayNumber: Date.UTC(Number(fields.year), Number(fields.month) - 1, Number(fields.day)) / day};
}

export function formatDate(timestamp: number, now: number | null) {
  if (now !== null && now >= timestamp) {
    const elapsed = now - timestamp;
    if (elapsed < 5 * minute) return '刚刚';
    if (elapsed < hour) return `${Math.floor(elapsed / minute)}分钟前`;
    if (elapsed < 12 * hour) return `${Math.floor(elapsed / hour)}小时前`;
  }
  const date = localParts(timestamp);
  if (now === null) return `${date.year}年${date.date}`;
  const today = localParts(now);
  const recent = ['今天', '昨天', '前天'][today.dayNumber - date.dayNumber];
  if (recent) return `${recent} ${date.time}`;
  return today.year === date.year ? date.date : `${date.year}年${date.date}`;
}

export function exactDate(timestamp: number) {
  const date = localParts(timestamp);
  return `${date.year}年${date.date} ${date.time}`;
}
