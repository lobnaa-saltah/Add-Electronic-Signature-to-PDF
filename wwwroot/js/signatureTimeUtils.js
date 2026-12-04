export function getCurrentDateTimeLabel() {
  const now = new Date();
  const dateStr = now.toLocaleDateString("en-GB", {
    timeZone: "Africa/Cairo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const timeStr = now.toLocaleTimeString("en-US", {
    timeZone: "Africa/Cairo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
  return `${dateStr} - ${timeStr}`;
}
