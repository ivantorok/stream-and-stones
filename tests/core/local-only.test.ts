import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// USER_WANTS: minimalism — strictly local files, no telemetry / external tracking.
const ROOT = process.cwd();

function walk(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full, exts));
    else if (exts.some((e) => name.endsWith(e))) out.push(full);
  }
  return out;
}

const SHIPPED = [
  ...walk(join(ROOT, 'src'), ['.ts']),
  ...walk(join(ROOT, 'demo'), ['.js', '.html', '.css']),
  ...walk(join(ROOT, 'obsidian'), ['.json', '.css']),
];

describe('Local-only invariant (no telemetry, no network)', () => {
  it('scans a non-trivial set of shipped files', () => {
    expect(SHIPPED.length).toBeGreaterThan(10);
  });

  it('uses no network APIs or modules in shipped code', () => {
    const forbidden = [
      /\bfetch\s*\(/,
      /\bXMLHttpRequest\b/,
      /\bWebSocket\b/,
      /\bEventSource\b/,
      /\bsendBeacon\b/,
      /\brequestUrl\b/,
      /\bfrom\s+['"](?:node:)?(?:https?|net|tls|dgram|dns|http2)['"]/,
    ];
    for (const file of SHIPPED) {
      const content = readFileSync(file, 'utf8');
      for (const p of forbidden) {
        expect(content, `${p} found in ${file}`).not.toMatch(p);
      }
    }
  });

  it('references no external URLs or observability/tracking services', () => {
    const urlRe = /https?:\/\/(?!127\.0\.0\.1|localhost|www\.w3\.org)[^\s"'`)]+/g;
    const trackers = /telemetry|kibana|elasticsearch|sentry|analytics|segment\.io|mixpanel|datadog|posthog|amplitude|google-analytics/i;
    for (const file of SHIPPED) {
      const content = readFileSync(file, 'utf8');
      expect(content.match(urlRe) ?? [], `external URL in ${file}`).toEqual([]);
      expect(content, `tracker keyword in ${file}`).not.toMatch(trackers);
    }
  });

  it('declares no runtime dependencies', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    expect(Object.keys(pkg.dependencies ?? {})).toEqual([]);
  });
});
