import { runS28BypassTests } from "./tests/runtime/s2_8_bypass_tests.ts";
import { runSpecAuditTests } from "./tests/surface/spec_audit_tests.ts";
const which = process.argv[2];
let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL", name, "::", String((e as Error).message).split("\n")[0].slice(0, 260)); } };
if (which === "bypass") runS28BypassTests(t); else runSpecAuditTests(t);
console.log(`${which}: pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
