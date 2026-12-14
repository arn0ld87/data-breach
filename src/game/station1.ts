import { compileScenario } from './scenario/compile.ts';
import { storageBay } from './scenarios/storage-bay.ts';

/** Station 1 is defined as data in scenarios/storage-bay.ts (docs/SCENARIO_FORMAT.md). */
export const station1 = compileScenario(storageBay);
