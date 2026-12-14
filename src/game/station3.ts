import { compileScenario } from './scenario/compile.ts';
import { coreReactor } from './scenarios/core-reactor.ts';

/** Station 3 is defined as data in scenarios/core-reactor.ts (docs/SCENARIO_FORMAT.md). */
export const station3 = compileScenario(coreReactor);
