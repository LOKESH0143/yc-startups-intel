import { Actor, log } from 'apify';
import { runYcStartupsIntel } from './runner.js';
import type { ActorInput } from './types.js';

await Actor.init();

try {
  const rawInput = (await Actor.getInput<Partial<ActorInput>>()) ?? {};

  const stats = await runYcStartupsIntel(rawInput, {
    chargeFn: async ({ eventName, count }) => {
      const res = await Actor.charge({ eventName, count });
      return {
        eventChargeLimitReached: Boolean(res?.eventChargeLimitReached),
        chargedCount: typeof res?.chargedCount === 'number' ? res.chargedCount : 0,
      };
    },
    pushDataFn: async (data) => {
      await Actor.pushData(data);
    },
    log: {
      info: (msg) => log.info(msg),
      warning: (msg) => log.warning(msg),
    },
  });

  const msg = `Scanned ${stats.catalogTotal} YC startups, matched ${stats.matchedCount}, emitted ${stats.emittedCount} (websites enriched: ${stats.websitesEnriched}, charged: ${stats.eventsCharged}${stats.chargeLimitReached ? ', max charge limit reached' : ''})`;
  log.info(msg);
  await Actor.exit({ statusMessage: msg });
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  log.error(`Actor failed: ${message}`);
  await Actor.fail(message);
}
