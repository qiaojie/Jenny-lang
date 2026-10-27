#!/usr/bin/env python3
"""V-9 corpus scan: list candidate hits per scan item (docs/plan/v9_corpus_scan_plan.md).

Static pattern matching only; every hit must be judged by hand.
Usage: python3 -I tools/v9_corpus_scan.py [--item S-4] [--context 3]
"""
import argparse
import glob
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def spec_units():
    for path in sorted(glob.glob(os.path.join(ROOT, "docs/design/specs/**/*.md"), recursive=True)):
        rel = os.path.relpath(path, ROOT)
        if "/archive/" in rel or "/tests/" in rel:
            continue
        lines = open(path, encoding="utf-8").read().split("\n")
        i, idx = 0, 0
        while i < len(lines):
            m = re.match(r"^\s*```(jenny[^\s`]*)", lines[i])
            if m:
                start = i + 1
                j = start
                while j < len(lines) and not lines[j].strip().startswith("```"):
                    j += 1
                idx += 1
                yield ("spec", f"{rel}#block{idx}", start + 1, lines[start:j])
                i = j
            i += 1


def file_units(pattern, kind):
    for path in sorted(glob.glob(os.path.join(ROOT, pattern), recursive=True)):
        rel = os.path.relpath(path, ROOT)
        yield (kind, rel, 1, open(path, encoding="utf-8").read().split("\n"))


def all_units():
    yield from spec_units()
    for ext in ("jn", "jni"):
        yield from file_units(f"benchmarks/seed_10/**/*.{ext}", "seed")
    for ext in ("jn", "jni"):
        yield from file_units(f"library/std/**/*.{ext}", "std")


VIEW_T = r"(?:str|\[\][\w<>]+)"

# Line-level patterns: item -> list of regexes
LINE_ITEMS = {
    "S-1": [r"new\s+arena\s*\(\s*mut\b", r"\bmut\s+\w+\s*:\s*BumpArena\b"],
    "S-2": [rf"fn\s+\w+\s*\([^)]*\barena\b[^)]*\)\s*->\s*{VIEW_T}\b"],
    "S-3": [rf"fn\s+\w+\s*\([^)]*:\s*\[\d+\]\w+[^)]*\)\s*->\s*{VIEW_T}\b"],
    "S-6": [r"=\s*[\w.]+\s*\([^)]*\bmut\s+\w+[^)]*\)\s*$"],
    "S-7": [r"LocalChannel\s*<"],
    "S-8": [r"ThreadLocal\s*<\s*heap\s+(?:dyn|fn)"],
    "S-9": [r"\bFiberLocal\b"],
    "S-10": [r"\bgc\b.*\.(?:as_str|as_slice|slice)\s*\("],
    "S-11": [r"^\s*\w+(?:\.\w+)+\s*=\s*.*(?:\.as_str\(\)|\.slice\(|\.as_slice\(\)|\[[^\]]*\.\.[^\]]*\])"],
    "S-12": [rf"(?:dyn\s+\w+|fn\s*\([^)]*\)\s*->\s*{VIEW_T})"],
    "S-13": [r"async\s+fn\s+\w+\s*\([^)]*\bmut\s+\w+", r"\(\s*[^)]*\bmut\s+\w+[^)]*\)\s*\.await"],
    "S-14": [r"\bmut\s+[A-Z][A-Z0-9_]+\b"],
}


def scan_s4(kind, name, base, lines):
    """async fn bodies that both derive a view and contain .await after it."""
    hits = []
    text = "\n".join(lines)
    for m in re.finditer(r"async\s+fn\s+\w+[^{]*\{", text):
        start = m.end()
        depth, k = 1, start
        while k < len(text) and depth:
            depth += {"{": 1, "}": -1}.get(text[k], 0)
            k += 1
        body = text[start:k]
        view = re.search(rf"(?:\.as_str\(\)|\.slice\(|\.as_slice\(\)|:\s*{VIEW_T}\s*=)", body)
        if view and ".await" in body[view.end():]:
            ln = base + text[: start + view.start()].count("\n")
            hits.append((ln, text.split("\n")[ln - base].strip()))
    return hits


def scan_s5(kind, name, base, lines, view_structs):
    hits = []
    for i, l in enumerate(lines):
        for m in re.finditer(r"(?:new\s+arena\s*\([^)]*\)\s*|arena\s*(?:\([^)]*\))?\s+)(\w+)", l):
            if m.group(1) in view_structs:
                hits.append((base + i, l.strip()))
    return hits


def collect_view_structs(units):
    names = set()
    for _, _, _, lines in units:
        text = "\n".join(lines)
        for m in re.finditer(r"struct\s+(\w+)[^{]*\{([^}]*)\}", text, re.S):
            if re.search(rf":\s*{VIEW_T}\b", m.group(2)):
                names.add(m.group(1))
    return names


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--item")
    ap.add_argument("--context", type=int, default=0)
    args = ap.parse_args()
    units = list(all_units())
    view_structs = collect_view_structs(units)
    counts = {"spec": 0, "seed": 0, "std": 0}
    for kind, _, _, _ in units:
        counts[kind] += 1
    print(f"# units: spec blocks={counts['spec']} seed files={counts['seed']} std files={counts['std']}")
    print(f"# structs with view fields: {sorted(view_structs)}")
    items = list(LINE_ITEMS) + ["S-4", "S-5"]
    for item in sorted(items, key=lambda s: int(s.split('-')[1])):
        if args.item and item != args.item:
            continue
        print(f"\n## {item}")
        for kind, name, base, lines in units:
            if item == "S-4":
                hits = scan_s4(kind, name, base, lines)
            elif item == "S-5":
                hits = scan_s5(kind, name, base, lines, view_structs)
            else:
                hits = [(base + i, l.strip()) for i, l in enumerate(lines)
                        if any(re.search(p, l) for p in LINE_ITEMS[item])]
            for ln, src in hits:
                print(f"[{kind}] {name}:{ln}: {src[:160]}")
                if args.context:
                    off = ln - base
                    for c in lines[max(0, off - args.context): off + args.context + 1]:
                        print(f"      | {c[:160]}")


if __name__ == "__main__":
    sys.exit(main())
