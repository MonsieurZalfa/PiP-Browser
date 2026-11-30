const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createVideoDiagnostics } = require('../src/video-diagnostics');

test('diagnostics are opt-in and remove credentials, URL parameters and sensitive fields', () => {
  const d = createVideoDiagnostics();
  d.record('ignored', { value: 1 });
  assert.equal(d.hasData, false);
  d.start();
  d.ingest({ events: [{ at: Date.now(), type: 'media.pause', details: { url: 'https://user:private@example.test/post?signature=private#secret', cookie: 'private', accessToken: 'private', paused: true } }],
    snapshot: { url: 'https://example.test/post?session=private', video: { paused: true, muted: true, volume: 0 } } });
  const text = d.report({ url: 'https://example.test/post?auth=private' });
  assert.ok(!text.includes('private'));
  const report = JSON.parse(text);
  assert.equal(report.latest.url, 'https://example.test/post');
  assert.equal(report.latest.video.volume, 0);
  assert.equal(report.events.find(e => e.type === 'media.pause').details.paused, true);
});

test('copiable diagnostics remain bounded and report discarded events', () => {
  const d = createVideoDiagnostics(); d.start();
  for (let i = 0; i < 1000; i++) d.record('event', { i, fields: Array.from({ length: 20 }, () => 'x'.repeat(1000)) });
  const text = d.report({ version: 'test' });
  const report = JSON.parse(text);
  assert.ok(text.length <= 64000);
  assert.ok(report.events.length <= 160);
  assert.ok(report.droppedEvents > 0);
  assert.equal(report.events.at(-1).details.i, 999);
});

test('stopping preserves the last report and clearing starts a new recording', () => {
  const d = createVideoDiagnostics(); d.start(); d.record('before', {}); d.stop();
  d.ingest({ events: [{ type: 'after', details: {} }], snapshot: { value: 'after' } });
  let report = JSON.parse(d.report({}));
  assert.equal(report.enabled, false);
  assert.ok(report.events.some(e => e.type === 'before'));
  assert.ok(!report.events.some(e => e.type === 'after'));
  d.clear(); assert.equal(d.hasData, false);
  d.start(); report = JSON.parse(d.report({}));
  assert.ok(!report.events.some(e => e.type === 'before'));
});
