#!/usr/bin/env bash
# S2.8-1 验收留出探针（claude-acceptance，2026-12-03）
# 用法：bash docs/tests/2026-12-02_s2_8_1_audit_next07_probes/run_probes.sh <仓库根（可写临时副本）>
# 第二组探针会临时改写 <仓库根>/docs/design/specs/next/07 并在每格后恢复——务必传 /tmp 下的副本，不要传工作区。
set -u
ROOT=${1:?需要仓库根（临时副本）}
C=$ROOT/compiler
FX=$(mktemp -d)
trap 'rm -rf "$FX"' EXIT
fx() { # name expect_exit content
  printf '%b' "$3" > "$FX/$1.md"
  (cd "$C" && node tools/spec_audit.ts --check-file "$FX/$1.md" --zero-debt --json >/dev/null 2>&1); local c=$?
  [ "$c" = "$2" ] && echo "ok   $1 exit=$c" || echo "FAIL $1 exit=$c want=$2"
}
# 一、--check-file 夹具（围栏属性边界）
fx H04_crlf          0 '```jenny expect=E0345\r\nfn bad() -> i64 { return true }\r\n```\r\n'
fx H05_dup_codes     0 '```jenny expect=E0345,E0345\nfn bad() -> i64 { return true }\n```\n'
fx H07_list_indent   0 '- item\n\n   ```jenny expect=E0345\n   fn bad() -> i64 { return true }\n   ```\n'
fx H08_tab_upper     0 '```JENNY\texpect=E0345\nfn bad() -> i64 { return true }\n```\n'
fx H09_warn_expect   0 '```jenny expect=W0303\nfn f() -> isize {\n  val s: []u8 = new stack [256]u8 { fill: 0 }\n  return s.len()\n}\n```\n'
fx H09b_warn_extra   1 '```jenny expect=-\nfn f() -> isize {\n  val s: []u8 = new stack [256]u8 { fill: 0 }\n  return s.len()\n}\n```\n'
fx H10_m6_await      0 '```jenny skip=m6\nasync fn g() -> i64 { return 1 }\nasync fn f() -> i64 {\n  val x = g().await\n  return x\n}\n```\n'
fx H11_lower_code    1 '```jenny expect=e0345\nfn bad() -> i64 { return true }\n```\n'
fx H12_decl_fence    0 '```jenny_decl expect=-\nfn f() -> i64\n```\n'
fx H13_trailing_comma 1 '```jenny expect=E0345,\nfn bad() -> i64 { return true }\n```\n'
fx H14_skip_upper    0 '```jenny skip=M6\nasync fn f() -> i64 { return 1 }\n```\n'
fx H15_blocks_sema   0 '```jenny expect=E0105\nfn f( -> i64 { return 1 }\n```\n'
fx H16_conflict_rev  1 '```jenny expect=- fragment\nfn f() -> i64 { return 1 }\n```\n'
fx H17_nonjenny_attr 0 '```text foo=bar baz\nnot jenny\n```\n'
# 二、真实仓库入口（无 --check-file）对 next/07 的零债门禁
F=$ROOT/docs/design/specs/next/07_stack_dynamic_alloc.md
cp "$F" "$FX/07.orig"
real() { # name expect_exit
  (cd "$C" && node tools/spec_audit.ts >/dev/null 2>&1); local c=$?
  cp "$FX/07.orig" "$F"
  [ "$c" = "$2" ] && echo "ok   $1 exit=$c" || echo "FAIL $1 exit=$c want=$2"
}
(cd "$ROOT" && node compiler/tools/spec_audit.ts >/dev/null 2>&1) && echo "ok   H20_repo_root_cwd exit=0" || echo "FAIL H20_repo_root_cwd"
(cd "$C" && node tools/spec_audit.ts --bogus >/dev/null 2>&1); [ $? = 2 ] && echo "ok   H21_unknown_flag exit=2" || echo "FAIL H21"
(cd "$C" && node tools/spec_audit.ts --zero-debt >/dev/null 2>&1); [ $? = 2 ] && echo "ok   H23_lone_zero_debt exit=2" || echo "FAIL H23"
echo '见 [坏链](./no_such_file.md)。' >> "$F"; real H24_D1_broken_link 1
echo '新码 `E0999_NOT_REGISTERED_CODE` 见此。' >> "$F"; real H25_D2_unregistered 1
mv "$F" "$F.bak"; (cd "$C" && node tools/spec_audit.ts --json >/dev/null 2>&1); c=$?; mv "$F.bak" "$F"; [ $c = 1 ] && echo "ok   H26_volume_missing exit=1" || echo "FAIL H26 exit=$c"
sed -i 's/fill_scratch(mut scratch, req.body)?/fill_scratch(scratch, req.body)?/' "$F"; real H28_drop_mut_arg 1
sed -i 's/待 `S2.8-Z` 统一验收升格现行）/待 dry-run 复核）/' "$F"; real H29_dry_run_marker 1
real H30_restored_clean 0
