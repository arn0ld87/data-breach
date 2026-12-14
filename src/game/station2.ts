import { compileScenario } from './scenario/compile.ts';
import { securityHub } from './scenarios/security-hub.ts';

/** Station 2 is defined as data in scenarios/security-hub.ts (docs/SCENARIO_FORMAT.md). */
export const station2 = compileScenario(securityHub);
