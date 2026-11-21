import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const CORE_DIR = join(process.cwd(), 'src', 'core');

function listTsFiles(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('Core purity invariant (Checkpoint v1 Section 4)', () => {
  it('contains zero Obsidian, Node fs, or browser/Node global dependencies in src/core/', () => {
    const files = listTsFiles(CORE_DIR);
    expect(files.length).toBeGreaterThan(0);

    const forbiddenPatterns = [
      /\bfrom\s+['"]obsidian['"]/,
      /\bfrom\s+['"](?:node:)?fs(?:\/promises)?['"]/,
      /\bfrom\s+['"](?:node:)?path['"]/,
      /\brequire\s*\(/,
      /\bwindow\b/,
      /\bdocument\b/,
      /\bprocess\b/,
      /\bBuffer\b/,
    ];

    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      for (const pattern of forbiddenPatterns) {
        expect(content, `Forbidden pattern ${pattern} found in ${file}`).not.toMatch(pattern);
      }
    }
  });
});
