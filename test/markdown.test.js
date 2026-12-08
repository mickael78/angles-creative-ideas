import { test } from 'node:test';
import assert from 'node:assert/strict';
import { angleToMarkdown, buildMarkdown, slugify } from '../public/markdown.js';

const angle = { name: 'A name', lens: 'Contrarian', premise: 'P', take: 'T', hook: 'H', risk: 'R' };

test('angleToMarkdown includes every field and a numbered heading', () => {
  const md = angleToMarkdown(angle, 0);
  assert.match(md, /^## 1\. A name/);
  for (const part of ['**Lens:** Contrarian', '**Premise:** P', '**The take:** T', '**Hook:** H', '**Risk:** R']) {
    assert.ok(md.includes(part), `missing ${part}`);
  }
});

test('buildMarkdown has a title, all angles and the disclaimer', () => {
  const md = buildMarkdown('work meetings', [angle, { ...angle, name: 'Second' }]);
  assert.match(md, /^# Angles on: work meetings/);
  assert.ok(md.includes('## 2. Second'));
  assert.ok(md.includes('AI-generated ideas, not facts'));
});

test('slugify makes safe, short file names', () => {
  assert.equal(slugify('Work Meetings!'), 'work-meetings');
  assert.equal(slugify('../../etc/passwd'), 'etc-passwd');
  assert.equal(slugify('???'), 'topic');
  assert.ok(slugify('x'.repeat(200)).length <= 40);
});
