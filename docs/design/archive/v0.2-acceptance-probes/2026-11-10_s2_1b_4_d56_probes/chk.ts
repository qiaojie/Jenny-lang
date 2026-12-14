// usage: node chk.ts <compiler-dir> <case.jn>...  → 每行：单元 码@行 | 放行
const [dir, ...files] = process.argv.slice(2);
const { checkFile } = await import(`${dir}/src/check_file.ts`);
const { resetSkips, skipEvents } = await import(`${dir}/src/verify/skip_audit.ts`);
for (const file of files) {
  resetSkips();
  let out: string;
  try {
    const r = checkFile(file, false);
    const ds: string[] = [];
    JSON.stringify(r, (k, v) => {
      if (v && typeof v === "object" && typeof v.code === "string" && /^E\d{4}/.test(v.code) && v.span) ds.push(`${v.code.slice(0, 5)}@${v.span.startLine ?? v.span.start?.line ?? "?"}`);
      return k === "ast" ? undefined : v;
    });
    const sk = skipEvents().map((e: any) => `${e.rule}/${e.category}`);
    out = `${[...new Set(ds)].sort().join(",") || "ACCEPT"} | skips: ${[...new Set(sk)].sort().join(",") || "-"}`;
  } catch (e: any) { out = `CRASH ${e?.constructor?.name}: ${String(e?.message).slice(0, 100)}`; }
  console.log(`${file.split("/").slice(-2, -1)[0]}\t${out}`);
}
