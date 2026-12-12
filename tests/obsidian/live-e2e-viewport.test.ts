import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const desktopVerifier = readFileSync(join(ROOT, 'scripts', 'verify-obsidian-live.mjs'), 'utf8');
const styles = readFileSync(join(ROOT, 'obsidian', 'styles.css'), 'utf8');

describe('Live Desktop E2E deterministic viewport (166)', () => {
  it('keeps the compact max-height breakpoint below the pinned desktop viewport height', () => {
    const breakpoint = /@media \(max-height:\s*(\d+)px\)/.exec(styles);
    const pinned = /DESKTOP_VIEWPORT\s*=\s*\{\s*width:\s*(\d+),\s*height:\s*(\d+)\s*\}/.exec(desktopVerifier);
    expect(breakpoint, 'compact max-height breakpoint in obsidian/styles.css').not.toBeNull();
    expect(pinned, 'DESKTOP_VIEWPORT constant in verify-obsidian-live.mjs').not.toBeNull();
    expect(Number(pinned![2])).toBeGreaterThan(Number(breakpoint![1]));
  });

  it('pins the desktop viewport via CDP only when the native viewport is smaller, and always clears it', () => {
    expect(desktopVerifier).toContain("cdp('Emulation.setDeviceMetricsOverride'");
    expect(desktopVerifier).toContain('mobile: false');
    expect(desktopVerifier).toMatch(/nativeViewport\.w < DESKTOP_VIEWPORT\.width \|\| nativeViewport\.h < DESKTOP_VIEWPORT\.height/);

    const clearDefs = desktopVerifier.match(/clearDesktopViewport\(\);/g) ?? [];
    // Called from the signal handler and from the outer `finally` block.
    expect(clearDefs.length).toBeGreaterThanOrEqual(2);
    expect(desktopVerifier).toMatch(/\} finally \{\s*clearDesktopViewport\(\);/);
    expect(desktopVerifier).toContain("cdp('Emulation.clearDeviceMetricsOverride')");
  });

  it('reports a per-element layout delta when the Brain Dump centering invariant fails', () => {
    expect(desktopVerifier).toContain('layoutDelta');
    expect(desktopVerifier).toContain("'.sns-footer'");
  });
});
