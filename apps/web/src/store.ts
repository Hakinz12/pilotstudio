import { createCrowdfundBlueprint, parseBlueprint, serializeBlueprint, type Blueprint } from "@pilotstudio/blueprint";
import { useCallback, useEffect, useState } from "react";
import { DEFAULT_REALM_PATH } from "./config";

const KEY = "pilotstudio.blueprint.v1";

function fresh(): Blueprint {
  return createCrowdfundBlueprint({ realmPath: DEFAULT_REALM_PATH, name: "Crowdfund" });
}

function load(): Blueprint {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return parseBlueprint(JSON.parse(saved));
  } catch {
    /* storage unavailable or the saved blueprint is unreadable: start fresh */
  }
  return fresh();
}

/** The one shared Blueprint. Every view reads and replaces it through this hook. */
export function useBlueprint() {
  const [blueprint, setBlueprint] = useState<Blueprint>(load);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, serializeBlueprint(blueprint));
    } catch {
      /* private mode: the blueprint just won't survive a reload */
    }
  }, [blueprint]);

  const reset = useCallback(() => setBlueprint(fresh()), []);
  return { blueprint, setBlueprint, reset };
}
