// Studio workflow lint: static checks for .github/workflows/*.yml.
// Node 20+, no dependencies. Same file is used in every studio repo; keep it generic.
// This is a LINT that catches common mistakes, NOT a security boundary: line-based regexes
// can miss other YAML spellings (flow maps, anchors) and indirect execution (a script that
// publishes). The real controls are repo settings (read-only default token, environments
// with required reviewers, who may push tags) plus human/independent review of workflow diffs.
//
//   node tools/ci-guard.mjs [repo-root]
//
// Fails on:
//  - third-party actions not pinned to a full 40-character commit SHA
//  - a workflow without a top-level `permissions:` block (default token is too broad)
//  - `pull_request_target` or `workflow_run` triggers (run untrusted code with secrets)
//  - untrusted event text (${{ github.event.*.title/body/... }}, github.head_ref) inside run: lines
//  - publishing commands (gh release create/upload, butler push, pages deploy actions)
//    in a workflow not listed in .github/publishing-allowlist.txt (one file name per line)
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(process.argv[2] || '.');
const dir = join(root, '.github', 'workflows');
const allowFile = join(root, '.github', 'publishing-allowlist.txt');
const allow = existsSync(allowFile)
  ? readFileSync(allowFile, 'utf8').split('\n').map(s => s.replace(/#.*/, '').trim()).filter(Boolean) : [];
const problems = [];
const files = existsSync(dir) ? readdirSync(dir).filter(f => /\.ya?ml$/.test(f)).sort() : [];

const UNTRUSTED = /\$\{\{\s*(github\.head_ref|github\.event\.(?:issue|pull_request|comment|review|review_comment|discussion|head_commit|commits|pages)[^}]*\.(?:title|body|message|name|email|ref|label|head_ref|default_branch)|github\.event\.inputs\.[^}]*|inputs\.[^}]*)\s*\}\}/;
const PUBLISH = /\bgh\s+release\s+(create|upload|edit)\b|\bbutler\s+push\b|actions\/deploy-pages@|peaceiris\/actions-gh-pages@|softprops\/action-gh-release@|\bgh-pages\b.*\bpush\b/;

for (const f of files) {
  const text = readFileSync(join(dir, f), 'utf8');
  const lines = text.split('\n');
  if (!/^permissions:/m.test(text)) problems.push(`${f}: no top-level permissions: block`);
  if (/^\s*(pull_request_target|workflow_run)\s*:/m.test(text) || /^on:\s*\[?[^\n]*\b(pull_request_target|workflow_run)\b/m.test(text))
    problems.push(`${f}: uses pull_request_target/workflow_run trigger`);
  let inRun = false, runIndent = 0;
  lines.forEach((line, i) => {
    const at = `${f}:${i + 1}`;
    const u = line.match(/^\s*-?\s*uses:\s*['"]?([^'"\s#]+)/);
    if (u) {
      const ref = u[1];
      if (!ref.startsWith('./') && !ref.startsWith('docker://') && !/@[0-9a-f]{40}$/.test(ref))
        problems.push(`${at}: action not pinned to a commit SHA: ${ref}`);
    }
    const ind = line.search(/\S/);
    const r = line.match(/^(\s*)-?\s*run:\s*(.*)$/);
    if (r) { inRun = true; runIndent = r[1].length; }
    else if (inRun && ind >= 0 && ind <= runIndent && line.trim()) inRun = false;
    if ((inRun || r) && UNTRUSTED.test(line)) problems.push(`${at}: untrusted input interpolated into run: (pass it through env: instead)`);
    if (PUBLISH.test(line) && !allow.includes(f)) problems.push(`${at}: publishing command in a workflow that is not in .github/publishing-allowlist.txt`);
  });
}

const md = [`### Workflow lint ${problems.length ? '❌ FAILED' : '✅ OK'}`, '',
  `- Workflows checked: ${files.join(', ') || 'none'}`,
  `- Publishing allowed in: ${allow.join(', ') || 'none'}`,
  ...problems.map(p => `- ❌ ${p}`), ''].join('\n');
console.log(md);
process.exit(problems.length ? 1 : 0);
