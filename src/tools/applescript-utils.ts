export async function runAppleScript(script: string): Promise<string> {
  const proc = Bun.spawn(["osascript", "-e", script], {
    stdout: "pipe",
    stderr: "pipe",
  });

  const stdout = await new Response(proc.stdout).text();
  const stderr = await new Response(proc.stderr).text();
  const exitCode = await proc.exited;

  if (exitCode !== 0) {
    throw new Error(`AppleScript error: ${stderr.trim()}`);
  }

  return stdout.trim();
}

/**
 * Returns AppleScript lines that construct a date variable from components.
 * Uses `time` property (seconds since midnight) — completely locale-independent,
 * avoids the AM/PM parsing bug on 24-hour systems.
 */
export function buildAppleScriptDate(varName: string, isoDate: string): string {
  const tz = "Europe/Bucharest";
  const dt = new Date(isoDate);
  const year = Number(dt.toLocaleString("en-US", { timeZone: tz, year: "numeric" }));
  const month = Number(dt.toLocaleString("en-US", { timeZone: tz, month: "numeric" }));
  const day = Number(dt.toLocaleString("en-US", { timeZone: tz, day: "numeric" }));
  const hours = Number(dt.toLocaleString("en-US", { timeZone: tz, hour: "numeric", hour12: false })) % 24;
  const minutes = Number(dt.toLocaleString("en-US", { timeZone: tz, minute: "numeric" }));
  const seconds = Number(dt.toLocaleString("en-US", { timeZone: tz, second: "numeric" }));
  const timeInSeconds = hours * 3600 + minutes * 60 + seconds;

  return [
    `copy (current date) to ${varName}`,
    `set year of ${varName} to ${year}`,
    `set month of ${varName} to ${month}`,
    `set day of ${varName} to ${day}`,
    `set time of ${varName} to ${timeInSeconds}`,
  ].join("\n");
}

// Escape double quotes in strings for AppleScript
export function esc(str: string): string {
  return str.replace(/"/g, '\\"');
}
