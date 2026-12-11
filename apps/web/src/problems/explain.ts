/** What a failure means in plain words, and whether the AI can fix it by editing the app. */
export interface Meaning {
  title: string;
  meaning: string;
  /** True when changing the app (not the realm, wallet or network) can make the problem go away. */
  fixable: boolean;
}

export function explainFailure(raw: string): Meaning {
  if (/UnobservedSend/i.test(raw)) {
    return {
      title: "GNOT sent to an action that takes no payment",
      meaning: 'This action received GNOT but the realm function does not accept payment. Removing the "Send GNOT" amount from the action fixes it.',
      fixable: true,
    };
  }
  if (/InvalidPubKey|insufficient (funds|coins)/i.test(raw)) {
    return {
      title: "The wallet has no GNOT on this network",
      meaning: "The connected Adena account has no GNOT on the Onyx testnet. Fund it from the testnet faucet and make sure Adena is switched to onyx-1.",
      fixable: false,
    };
  }
  if (/failed to fetch|networkerror|network request|timed? ?out|econn|502|503|504|unreachable/i.test(raw)) {
    return {
      title: "The network could not be reached",
      meaning: "The testnet node did not answer. This is usually temporary. Check your connection and try again.",
      fixable: false,
    };
  }
  if (/reject|denied|cancel/i.test(raw)) {
    return { title: "The wallet request was declined", meaning: "The transaction was cancelled in the wallet, so nothing was sent.", fixable: false };
  }
  if (/function .*not found|unknown function|wrong number of arguments|cannot convert|invalid (argument|arg)|expected \d+ args?/i.test(raw)) {
    return {
      title: "The app calls the realm in the wrong way",
      meaning: "The realm did not accept the call: a function name or an argument does not match the realm. Editing the action in the app can fix this.",
      fixable: true,
    };
  }
  return {
    title: "The realm refused the call",
    meaning: "The realm ran the function and stopped it on purpose or hit a bug. This is the realm's rule, not something the app's layout can change.",
    fixable: false,
  };
}
