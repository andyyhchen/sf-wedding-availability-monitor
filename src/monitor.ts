import { chromium, type Browser, type Page } from "playwright";
import { CONFIG } from "./config.js";
import type { CheckResult } from "./notify.js";

interface TargetDate {
  month: number;
  day: number;
  year: number;
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export interface MonitorOptions {
  headless?: boolean;
  targetDate?: TargetDate;
}

export async function checkAvailability(
  options: MonitorOptions = {},
): Promise<CheckResult> {
  const {
    headless = true,
    targetDate = CONFIG.TARGET_DATE,
  } = options;

  const targetMonthName = MONTH_NAMES[targetDate.month - 1];
  const targetMonthIdx = targetDate.month - 1;

  let browser: Browser | null = null;

  try {
    browser = await chromium.launch({ headless });
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(CONFIG.PAGE_TIMEOUT_MS);

    console.log(`[monitor] Checking for ${targetDate.month}/${targetDate.day}/${targetDate.year}...`);

    // Step 1: Navigate to the landing page
    await page.goto(CONFIG.LANDING_URL, {
      waitUntil: "networkidle",
      timeout: CONFIG.NAVIGATION_TIMEOUT_MS,
    });

    if (page.url().includes("ErrorHandler")) {
      console.log("[monitor] Site is showing error page");
      return { available: false, services: [], error: "Site error page" };
    }

    // Step 2: Click the combined license + ceremony button
    const serviceBtn = page.getByRole("button", {
      name: CONFIG.SERVICE_BUTTON_TEXT,
    });
    await serviceBtn.waitFor({ state: "visible", timeout: 10_000 });
    await serviceBtn.click();

    // Step 3: Wait for info page, then click Next
    await page.waitForURL("**/ServiceInfo/**", {
      timeout: CONFIG.NAVIGATION_TIMEOUT_MS,
    });
    const nextBtn = page.getByRole("button", { name: CONFIG.NEXT_BUTTON_TEXT });
    await nextBtn.waitFor({ state: "visible", timeout: 10_000 });
    await nextBtn.click();

    // Step 4: Wait for the calendar page to load
    await page.waitForURL("**/SchedulerReservation**", {
      timeout: CONFIG.NAVIGATION_TIMEOUT_MS,
    });
    await waitForCalendarReady(page);

    // Step 5: Navigate as far forward as possible to find the furthest available date
    const furthest = await findFurthestDate(page);
    console.log(`[monitor] Furthest available date on calendar: ${furthest || "unknown"}`);

    // Step 6: Navigate to the target month
    // Re-navigate from scratch since findFurthestDate moved the calendar
    await page.goto(CONFIG.LANDING_URL, { waitUntil: "networkidle", timeout: CONFIG.NAVIGATION_TIMEOUT_MS });
    if (page.url().includes("ErrorHandler")) {
      return {
        available: false,
        services: [],
        furthestDate: furthest ?? undefined,
        error: "Site error page on reload",
      };
    }
    const serviceBtn2 = page.getByRole("button", { name: CONFIG.SERVICE_BUTTON_TEXT });
    await serviceBtn2.waitFor({ state: "visible", timeout: 10_000 });
    await serviceBtn2.click();
    await page.waitForURL("**/ServiceInfo/**", { timeout: CONFIG.NAVIGATION_TIMEOUT_MS });
    const nextBtn2 = page.getByRole("button", { name: CONFIG.NEXT_BUTTON_TEXT });
    await nextBtn2.waitFor({ state: "visible", timeout: 10_000 });
    await nextBtn2.click();
    await page.waitForURL("**/SchedulerReservation**", { timeout: CONFIG.NAVIGATION_TIMEOUT_MS });
    await waitForCalendarReady(page);

    const reached = await navigateToMonth(page, targetMonthIdx, targetDate.year);
    if (!reached) {
      console.log(`[monitor] Could not reach ${targetMonthName} ${targetDate.year} — month not released yet`);
      return {
        available: false,
        services: [],
        furthestDate: furthest ?? undefined,
        error: `Month ${targetMonthName} ${targetDate.year} not reachable`,
      };
    }

    // Step 7: Check if the target day is available
    const available = await checkDayAvailable(page, targetDate.day);

    const services: string[] = [];
    if (available) {
      services.push("Marriage License and Ceremony Appointment");
    }

    console.log(
      `[monitor] ${targetDate.month}/${targetDate.day}: ${available ? "AVAILABLE" : "not available"}`,
    );

    return { available, services, furthestDate: furthest ?? undefined };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[monitor] Error during check: ${msg}`);
    return { available: false, services: [], error: msg };
  } finally {
    if (browser) await browser.close();
  }
}

/**
 * Wait for the LockOn overlay to disappear and the datepicker to render.
 */
async function waitForCalendarReady(page: Page): Promise<void> {
  // Wait for the overlay to go away (it appears during page transitions)
  await page.waitForFunction(
    () => {
      const overlay = document.querySelector<HTMLElement>("#skm_LockPane");
      return !overlay || overlay.style.display === "none" || !overlay.classList.contains("LockOn");
    },
    { timeout: 15_000 },
  ).catch(() => {
    console.log("[monitor] Overlay wait timed out, proceeding anyway");
  });

  // Wait for the jQuery UI datepicker to be present
  await page.waitForSelector(".ui-datepicker", { timeout: 15_000 });
  await page.waitForTimeout(1000);
}

/**
 * Read the current month/year from the jQuery UI datepicker header.
 * Returns { month: 0-11, year: number }.
 */
async function getCurrentCalendarMonth(page: Page): Promise<{ month: number; year: number } | null> {
  return page.evaluate(() => {
    const monthEl = document.querySelector(".ui-datepicker-month");
    const yearEl = document.querySelector(".ui-datepicker-year");
    if (!monthEl || !yearEl) return null;

    const monthText = monthEl.textContent?.trim() || "";
    const yearText = yearEl.textContent?.trim() || "";

    const months = [
      "January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December",
    ];
    const monthIdx = months.indexOf(monthText);
    const year = parseInt(yearText, 10);

    if (monthIdx < 0 || isNaN(year)) return null;
    return { month: monthIdx, year };
  });
}

/**
 * Click the forward arrow to navigate to the target month/year.
 * Returns false if the next button becomes disabled before reaching the target.
 */
async function navigateToMonth(
  page: Page,
  targetMonth: number,
  targetYear: number,
): Promise<boolean> {
  const MAX_CLICKS = 12;

  for (let i = 0; i < MAX_CLICKS; i++) {
    await waitForCalendarReady(page);

    const current = await getCurrentCalendarMonth(page);
    if (!current) {
      console.log("[monitor] Could not read calendar header");
      return false;
    }

    const currentVal = current.year * 12 + current.month;
    const targetVal = targetYear * 12 + targetMonth;
    const label = `${MONTH_NAMES[current.month]} ${current.year}`;
    console.log(`[monitor] Calendar showing: ${label}`);

    if (currentVal === targetVal) return true;
    if (currentVal > targetVal) {
      console.log("[monitor] Passed the target month");
      return false;
    }

    // Check if the Next button is disabled
    const isDisabled = await page.evaluate(() => {
      const next = document.querySelector(".ui-datepicker-next");
      return next?.classList.contains("ui-state-disabled") ?? true;
    });

    if (isDisabled) {
      console.log("[monitor] Next button is disabled — cannot go further forward");
      return false;
    }

    // Use JS click to bypass any overlay issues
    await page.evaluate(() => {
      const next = document.querySelector<HTMLElement>(".ui-datepicker-next");
      next?.click();
    });

    await page.waitForTimeout(1500);
  }

  console.log(`[monitor] Exhausted ${MAX_CLICKS} clicks without reaching target`);
  return false;
}

/**
 * Navigate forward as far as the calendar allows and find the last available date.
 * Returns a string like "6/4/2026" or null if nothing is found.
 */
async function findFurthestDate(page: Page): Promise<string | null> {
  let lastMonth: { month: number; year: number } | null = null;

  for (let i = 0; i < 12; i++) {
    await waitForCalendarReady(page);
    const current = await getCurrentCalendarMonth(page);
    if (!current) break;
    lastMonth = current;

    const isDisabled = await page.evaluate(() => {
      const next = document.querySelector(".ui-datepicker-next");
      return next?.classList.contains("ui-state-disabled") ?? true;
    });

    if (isDisabled) break;

    await page.evaluate(() => {
      document.querySelector<HTMLElement>(".ui-datepicker-next")?.click();
    });
    await page.waitForTimeout(1500);
  }

  if (!lastMonth) return null;

  // Find the highest available day in the last reachable month
  const lastDay = await page.evaluate(() => {
    let max = 0;
    const cells = document.querySelectorAll(".ui-datepicker td");
    for (const cell of cells) {
      const link = cell.querySelector("a.ui-state-default");
      if (link) {
        const day = parseInt(link.textContent?.trim() || "0", 10);
        if (day > max) max = day;
      }
    }
    return max;
  });

  if (lastDay === 0) return null;
  return `${lastMonth.month + 1}/${lastDay}/${lastMonth.year}`;
}

/**
 * Check if a specific day number has an available slot.
 * In jQuery UI datepicker, available days are <td><a class="ui-state-default">26</a></td>
 * while unavailable days are <td class="ui-datepicker-unselectable"><span>26</span></td>.
 */
async function checkDayAvailable(page: Page, day: number): Promise<boolean> {
  return page.evaluate((targetDay) => {
    const cells = document.querySelectorAll(".ui-datepicker td");
    for (const cell of cells) {
      const link = cell.querySelector("a.ui-state-default");
      if (link && link.textContent?.trim() === String(targetDay)) {
        return true;
      }
    }
    return false;
  }, day);
}
