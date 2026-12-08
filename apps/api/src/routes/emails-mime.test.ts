import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildBasicRfc5322Mime,
  encodeQuotedPrintable,
  extractBareEmailAddress,
  extractEmailDomain,
  formatRfc5322AddressHeader,
} from './emails.js';

describe('RFC 5322 MIME builder & DKIM safety', () => {
  it('extracts domain and builds valid single-bracket Message-ID when From includes a display name', () => {
    assert.equal(extractBareEmailAddress('fast <fast@fastconnect.in>'), 'fast@fastconnect.in');
    assert.equal(extractEmailDomain('fast <fast@fastconnect.in>'), 'fastconnect.in');
    assert.equal(
      formatRfc5322AddressHeader('fast@fastconnect.in', 'Fast, Inc.'),
      '"Fast, Inc." <fast@fastconnect.in>'
    );

    const buf = buildBasicRfc5322Mime({
      from: 'fast <fast@fastconnect.in>',
      to: ['aayushkandhwe3689@gmail.com'],
      replyTo: 'Support Desk <support@fastconnect.in>',
      subject: 'This week at a glance',
      text: 'Hello world.\nLine 2.\n.Dot line.',
      html: `<!doctype html><html><body><p>${'long '.repeat(300)}</p></body></html>`,
    });

    const mimeStr = buf.toString('utf8');
    const msgIdLine = mimeStr.split('\r\n').find((l) => l.startsWith('Message-ID:'));
    assert.ok(msgIdLine);
    assert.match(msgIdLine, /^Message-ID: <[0-9a-f-]+@fastconnect\.in>$/);
    assert.ok(!msgIdLine.endsWith('>>'));

    // Every line on the wire must be CRLF-terminated and well below SMTP 998-byte limit
    assert.ok(!/(?<!\r)\n/.test(mimeStr), 'MIME must contain zero bare LF characters');
    assert.ok(mimeStr.endsWith('\r\n'));
    const lines = mimeStr.split('\r\n');
    for (const line of lines) {
      assert.ok(
        Buffer.byteLength(line, 'utf8') <= 256,
        `Line exceeds safe length (${line.length}): ${line.slice(0, 80)}`
      );
    }

    assert.ok(mimeStr.includes('Content-Transfer-Encoding: quoted-printable'));
    assert.ok(mimeStr.includes('=2EDot line.'));
  });

  it('encodes trailing whitespace, equals signs, and leading dots in quoted-printable', () => {
    const qp = encodeQuotedPrintable('a=b \n.dot\r\nplain');
    assert.equal(qp, 'a=3Db=20\r\n=2Edot\r\nplain');
  });
});
