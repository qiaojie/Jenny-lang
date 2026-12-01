const root = process.argv[2]!;
const c = await import(`${root}/compiler/src/backend/js/corpus.ts`);
const fake = [{ name: "main", kind: "violation", detail: "[GC_AUDIT_MISSED_ROOT] fake @x:1:1" }];
for (const v of ["accepted", "rejected"]) for (const kg of [false, true]) console.log(v, "knownGap=" + kg, c.classifyRefExecUnit(v, kg, ["E0201"], fake));
console.log("neg", JSON.stringify(c.classifyNegOutcomes(fake, new Set(["UAF", "GC_AUDIT_MISSED_ROOT"]))));
console.log("isBad-like rejectedBad?", c.classifyRefExecUnit("rejected", false, ["E0201"], [{ name: "m", kind: "violation", detail: "[UAF] x" }]));
