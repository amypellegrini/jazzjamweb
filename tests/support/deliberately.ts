import type { Page } from "@playwright/test";

// When the Drills box swaps its controls for the self-assessment, or back, a press in the first
// half-second was aimed at what stood there before, and is ignored (amypellegrini/jazzjamweb#148).
// A student who presses what the box now shows has read it first; so must a test that means to.
// That presses made sooner do nothing is tests/drills-assessment.spec.ts.
export const deliberately = (page: Page) => page.waitForTimeout(600);
