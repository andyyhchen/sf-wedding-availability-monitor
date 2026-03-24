/**
 * When the scrape reports the target date as bookable, log and exit the process.
 * Injected `exitImpl` allows tests to avoid calling real `process.exit`.
 */
export function exitWhenTargetBookable(
  available: boolean,
  targetDateRaw: string,
  targetLabel: string,
  exitImpl: (code: number) => void,
): void {
  if (!available) return;
  console.log(
    `[main] Target ${targetDateRaw} (${targetLabel}) is bookable — stopping process.`,
  );
  exitImpl(0);
}
