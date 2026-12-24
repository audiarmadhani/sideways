/** 83.456 becomes "1:23.45". Cut off, not rounded, the way timing screens do it. */
export function formatTime(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return "-:--.--";
  const hundredths = Math.floor(Math.max(0, seconds) * 100 + 1e-6);
  const minutes = Math.floor(hundredths / 6000);
  const rest = hundredths % 6000;
  return `${minutes}:${pad(Math.floor(rest / 100))}.${pad(rest % 100)}`;
}

/** Whole seconds as "1:05", rounded up so 0:00 really is the end. */
export function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds - 1e-6));
  return `${Math.floor(whole / 60)}:${pad(whole % 60)}`;
}

/** Seconds ahead or behind, always signed, with a real minus sign. */
export function formatDelta(seconds: number, digits: 1 | 2): string {
  const size = Math.abs(seconds).toFixed(digits);
  if (Number(size) === 0) return `±${size}`;
  return `${seconds < 0 ? "−" : "+"}${size}`;
}

/** A change such as "+12" or "−0.3", or nothing at all when it rounds to zero. */
export function formatSigned(by: number, digits: 0 | 1 | 2): string {
  const size = Math.abs(by).toFixed(digits);
  return Number(size) === 0 ? "" : `${by < 0 ? "−" : "+"}${size}`;
}

export function ordinalSuffix(n: number): "st" | "nd" | "rd" | "th" {
  const teens = n % 100;
  if (teens >= 11 && teens <= 13) return "th";
  if (n % 10 === 1) return "st";
  if (n % 10 === 2) return "nd";
  if (n % 10 === 3) return "rd";
  return "th";
}

/** 12400 becomes "12,400". */
export function formatNumber(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ",");
}

export function formatCash(n: number): string {
  return `$${formatNumber(n)}`;
}

/** Metres in steps that don't flicker: tens when far away, ones up close. */
export function formatDistance(metres: number): string {
  const step = metres > 100 ? 10 : 1;
  return `${formatNumber(Math.max(0, Math.round(metres / step) * step))} m`;
}

const pad = (n: number) => String(n).padStart(2, "0");
