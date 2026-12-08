import { test } from 'node:test';
import assert from 'node:assert/strict';
import { angleToMarkdown, buildMarkdown, slugify } from '../public/markdown.js';

const angle = { name: 'A name', lens: 'Benefit-led', audience: 'A', idea: 'I', headline: 'H', format: 'F', proof: 'P' };

test('angleToMarkdown includes every field and a numbered heading', () => {
  const md = angleToMarkdown(angle, 0);
  assert.match(md, /^## 1\. A name/);
  for (const part of ['**Angle type:** Benefit-led', '**Headline:** H', '**The idea:** I', "**Who it's for:** A", '**Format:** F', '**Objection and proof:** P']) {
    assert.ok(md.includes(part), `missing ${part}`);
  }
});

test('buildMarkdown has a title, all angles and the disclaimer', () => {
  const md = buildMarkdown('work meetings', [angle, { ...angle, name: 'Second' }]);
  assert.match(md, /^# Marketing angles for: work meetings/);
  assert.ok(md.includes('## 2. Second'));
  assert.ok(md.includes('AI-generated ideas, not facts'));
});

test('slugify makes safe, short file names', () => {
  assert.equal(slugify('Work Meetings!'), 'work-meetings');
  assert.equal(slugify('../../etc/passwd'), 'etc-passwd');
  assert.equal(slugify('???'), 'topic');
  assert.ok(slugify('x'.repeat(200)).length <= 40);
});
