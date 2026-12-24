import { cantonName } from '../cantons.ts';
import { PLATFORM_NAMES } from '../careers/platforms.ts';
import type { Platform } from '../careers/platforms.ts';
import { FAILURE_REASONS } from '../store/summary.ts';
import type { Summary } from '../store/summary.ts';

/** The text printed by `summary`, exactly as in cli.md. */
export function formatSummary(summary: Summary): string {
  const share = (count: number) =>
    `${count} (${(summary.inShares ? (count / summary.inShares) * 100 : 0).toFixed(1)}%)`;
  const failures = (
    label: string,
    reasons: Summary['failedWebsiteChecks'],
  ): string[] => {
    const total = Object.values(reasons).reduce((sum, n) => sum + n, 0);
    return [
      `${label}: ${total}`,
      ...FAILURE_REASONS.filter((reason) => (reasons[reason] ?? 0) > 0).map(
        (reason) => `${label} (${reason}): ${reasons[reason]}`,
      ),
    ];
  };
  const lines = [
    `Canton ${summary.canton} (${cantonName(summary.canton)})`,
    `Source: ${summary.source}, read ${summary.registerReadAt.toISOString().slice(0, 10)}`,
    `Companies: ${summary.companies}`,
    `In liquidation, not in the shares: ${summary.inLiquidation}`,
    `Companies in the shares: ${summary.inShares}`,
    `Verified website: ${share(summary.website.verified)}`,
    `Group website: ${share(summary.website.group)}`,
    `Unverified website: ${share(summary.website.unverified)}`,
    `No website found: ${share(summary.website['not-found'])}`,
    `Website not allowed: ${share(summary.website['not-allowed'])}`,
    `Website needs a browser: ${share(summary.website['needs-browser'])}`,
    `Career page: ${share(summary.careerPages)}`,
    ...(Object.keys(PLATFORM_NAMES) as Platform[]).map(
      (platform) =>
        `Career page on ${PLATFORM_NAMES[platform]}: ${share(summary.platforms[platform])}`,
    ),
    `Career page, platform not recognised: ${share(summary.platforms['not-recognised'])}`,
    `Not yet checked: ${summary.notYetChecked}`,
    ...failures('Failed website checks', summary.failedWebsiteChecks),
    ...failures('Failed career page checks', summary.failedCareerChecks),
  ];
  return lines.join('\n') + '\n';
}
