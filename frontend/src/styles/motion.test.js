// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..', '..');
const src = join(root, 'src');
const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
const rel = (p) => relative(root, p).split(sep).join('/');
const css = readFileSync(join(src, 'styles', 'motion.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const components = walk(src).filter((p) => /\.jsx$/.test(p) && !/\.test\./.test(p));

/** Every rule of the stylesheet with the at-rules around it (keyframe steps left out). */
function rulesOf(text) {
  const rules = [];
  const stack = [];
  let buffer = '';
  for (const char of text) {
    if (char === '{') {
      stack.push(buffer.trim());
      buffer = '';
    } else if (char === '}') {
      const selector = stack.pop();
      if (buffer.trim() !== '' && !stack.some((outer) => outer.startsWith('@keyframes'))) rules.push({ selector, body: buffer.trim(), around: [...stack] });
      buffer = '';
    } else {
      buffer += char;
    }
  }
  return rules;
}
const rules = rulesOf(css);
const moving = rules.filter((rule) => /(^|;|\s)(animation|transition)\s*:/.test(rule.body));

describe('motion.css: reduced motion is the baseline', () => {
  it('reads the rules of the file (a check of the check)', () => {
    expect(rules.length).toBeGreaterThan(20);
    expect(moving.length).toBeGreaterThan(12);
  });

  it('every transition and animation is inside the no-preference media query and yields to data-motion="reduce"', () => {
    for (const rule of moving) {
      expect(rule.around.some((outer) => outer.includes('(prefers-reduced-motion: no-preference)')), rule.selector).toBe(true);
      expect(rule.selector, rule.selector).toMatch(/^:root:not\(\[data-motion='reduce'\]\)(\[data-blend='words'\])?( |::view-transition-)/);
    }
  });

  it('nothing runs for ever but the watchlist strip, which rests under the pointer, on focus and with its button; nothing transitions "all" or the size of a box, and no rule keeps will-change', () => {
    expect(rules.filter((rule) => /infinite/.test(rule.body)).map((rule) => rule.selector)).toEqual([":root:not([data-motion='reduce']) .mo-run"]);
    expect(css).toMatch(/:is\(\.mo-run-box:hover, \.mo-run-box\[data-paused='true'\]\) \.mo-run \{ animation-play-state: paused; \}/);
    expect(css).toMatch(/\.mo-run-box:has\(:focus-visible\) \.mo-run \{ animation: none; \}/);
    expect(css).not.toMatch(/will-change|transition:\s*all|transition:[^;]*\b(width|height|margin|padding|top|left|box-shadow|outline)\b/);
  });

  it('hover decoration is only for a pointer that can hover', () => {
    for (const rule of rules.filter((r) => /:hover/.test(r.selector) && !/mo-run/.test(r.selector))) expect(rule.around.join(' '), rule.selector).toMatch(/\(hover: hover\) and \(pointer: fine\)/);
  });
});

describe('the app moves through motion.css only', () => {
  it('no component uses a Tailwind animation or transition utility, or a style of its own for it (those would ignore reduced motion)', () => {
    for (const file of components) expect(readFileSync(file, 'utf8'), rel(file)).not.toMatch(/\banimate-[a-z[]|(?<![\w-])transition(-[a-z]+|-\[[^\]]*\])?(?=[\s'"`])|\bduration-\d|style=\{\{[^}]*\b(animation|transition)\b/);
  });

  it('no component waits for an animation: nothing listens to animation or transition events', () => {
    for (const file of components) expect(readFileSync(file, 'utf8'), rel(file)).not.toMatch(/onAnimation|onTransition|animationend|transitionend/);
  });

  it('every mo- class a component uses is defined, and the stylesheet is loaded after index.css', () => {
    for (const file of components) {
      for (const [name] of readFileSync(file, 'utf8').matchAll(/(?<![\w-])mo-[a-z-]+/g)) {
        if (name === 'mo-offset' || name === 'mo-control') continue; // a variable; a hook for the press rule (checked below)
        expect(css.includes(`.${name}`), `${rel(file)}: ${name}`).toBe(true);
      }
    }
    expect(css).toContain('.mo-control:active');
    expect(readFileSync(join(src, 'main.jsx'), 'utf8')).toMatch(/index\.css'\r?\nimport '\.\/styles\/motion\.css'/);
  });
});
