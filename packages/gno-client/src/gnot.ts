/** GNOT amounts are exact: 1 GNOT = 1,000,000 ugnot, and no floating point is ever involved. */

export const UGNOT_PER_GNOT = 1_000_000n;
const MAX_UGNOT = 2n ** 63n - 1n;

/** "1.5" becomes 1500000n. Rejects zero, negatives, exponents and more than six decimals. */
export function parseGnot(input: string): bigint {
  const text = input.trim();
  const match = /^(\d{1,12})(?:\.(\d{1,6}))?$/.exec(text);
  if (!match) throw new RangeError("Enter an amount like 1 or 0.5 (at most 6 decimal places).");
  const whole = BigInt(match[1] as string);
  const fraction = BigInt((match[2] ?? "").padEnd(6, "0") || "0");
  const ugnot = whole * UGNOT_PER_GNOT + fraction;
  if (ugnot <= 0n) throw new RangeError("The amount must be greater than zero.");
  if (ugnot > MAX_UGNOT) throw new RangeError("That amount is too large.");
  return ugnot;
}

/** 1500000n becomes "1.5". Mirrors the formatting in the crowdfund realm. */
export function formatGnot(ugnot: bigint | number | string): string {
  const value = BigInt(ugnot);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / UGNOT_PER_GNOT;
  const fraction = (abs % UGNOT_PER_GNOT).toString().padStart(6, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

/** Parses a coin string such as "1000000ugnot" and returns the ugnot amount, or 0 if it holds none. */
export function ugnotFromCoins(coins: string): bigint {
  const match = /(?:^|,)(\d+)ugnot(?:,|$)/.exec(coins.trim());
  return match ? BigInt(match[1] as string) : 0n;
}
