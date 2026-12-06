import net from 'node:net';
import tls from 'node:tls';
import type { SmtpTestConnectionResult } from '@mail/shared-types';

export interface SmtpTestConnectionInput {
  host: string;
  connectHost: string;
  port: number;
  displayPort: number;
  encryption: 'starttls' | 'tls';
  rejectUnauthorized: boolean;
  username: string;
  password: string;
  serverName?: string | undefined;
  fromEmail?: string | undefined;
  testRecipientEmail?: string | undefined;
  sendTestEmail?: boolean | undefined;
  timeoutMs?: number | undefined;
}

function sanitizeTranscriptLine(line: string, password: string): string {
  if (!password) return line;
  const b64Plain = Buffer.from(`\0${password}`, 'utf8').toString('base64');
  const b64Pw = Buffer.from(password, 'utf8').toString('base64');
  return line
    .replaceAll(password, '[REDACTED]')
    .replaceAll(b64Pw, '[REDACTED_BASE64]')
    .replaceAll(b64Plain, '[REDACTED_BASE64]');
}

class BufferedSmtpSocket {
  private buffer = '';
  private closed = false;
  private socketError: Error | null = null;
  private pendingLineResolve: ((line: string) => void) | null = null;
  private pendingLineReject: ((err: Error) => void) | null = null;
  private lines: string[] = [];

  constructor(private socket: net.Socket | tls.TLSSocket) {
    this.attachListeners(socket);
  }

  private attachListeners(sock: net.Socket | tls.TLSSocket) {
    sock.setEncoding('utf8');
    sock.on('data', (chunk: string) => {
      this.buffer += chunk;
      let idx: number;
      while ((idx = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, idx).replace(/\r$/, '');
        this.buffer = this.buffer.slice(idx + 1);
        if (this.pendingLineResolve) {
          const resolve = this.pendingLineResolve;
          this.pendingLineResolve = null;
          this.pendingLineReject = null;
          resolve(line);
        } else {
          this.lines.push(line);
        }
      }
    });
    sock.on('error', (err) => {
      this.socketError = err;
      if (this.pendingLineReject) {
        const reject = this.pendingLineReject;
        this.pendingLineResolve = null;
        this.pendingLineReject = null;
        reject(err);
      }
    });
    sock.on('close', () => {
      this.closed = true;
      if (this.pendingLineReject) {
        const reject = this.pendingLineReject;
        this.pendingLineResolve = null;
        this.pendingLineReject = null;
        reject(this.socketError ?? new Error('SMTP connection closed unexpectedly'));
      }
    });
  }

  replaceSocket(nextSocket: tls.TLSSocket) {
    this.socket.removeAllListeners();
    this.socket = nextSocket;
    this.buffer = '';
    this.lines = [];
    this.attachListeners(nextSocket);
  }

  getSocket(): net.Socket | tls.TLSSocket {
    return this.socket;
  }

  async readLine(timeoutMs: number): Promise<string> {
    if (this.lines.length > 0) {
      return this.lines.shift()!;
    }
    if (this.socketError) throw this.socketError;
    if (this.closed) throw new Error('SMTP connection closed');
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pendingLineResolve === resolve) {
          this.pendingLineResolve = null;
          this.pendingLineReject = null;
          reject(new Error(`SMTP response timed out after ${timeoutMs}ms`));
        }
      }, timeoutMs);
      this.pendingLineResolve = (line) => {
        clearTimeout(timer);
        resolve(line);
      };
      this.pendingLineReject = (err) => {
        clearTimeout(timer);
        reject(err);
      };
    });
  }

  async readResponse(timeoutMs: number): Promise<{ code: number; lines: string[]; text: string }> {
    const out: string[] = [];
    let code = 0;
    while (true) {
      const line = await this.readLine(timeoutMs);
      out.push(line);
      const match = /^(\d{3})([ -])(.*)$/.exec(line);
      if (match) {
        code = Number(match[1]);
        if (match[2] === ' ') {
          return { code, lines: out, text: out.join(' | ') };
        }
      } else {
        return { code, lines: out, text: out.join(' | ') };
      }
    }
  }

  async sendCommand(
    cmd: string,
    timeoutMs: number,
    transcript: string[],
    secretPassword: string
  ): Promise<{ code: number; lines: string[]; text: string }> {
    transcript.push(`C: ${sanitizeTranscriptLine(cmd, secretPassword)}`);
    await new Promise<void>((resolve, reject) => {
      this.socket.write(`${cmd}\r\n`, 'utf8', (err) => (err ? reject(err) : resolve()));
    });
    const res = await this.readResponse(timeoutMs);
    for (const l of res.lines) {
      transcript.push(`S: ${sanitizeTranscriptLine(l, secretPassword)}`);
    }
    return res;
  }

  destroy() {
    this.socket.destroy();
  }
}

/**
 * Executes a live TCP -> TLS/STARTTLS -> AUTH PLAIN -> MAIL FROM diagnostic test
 * against the configured FastConnect SMTP submission endpoint.
 */
export async function runLiveSmtpConnectionTest(
  input: SmtpTestConnectionInput
): Promise<SmtpTestConnectionResult> {
  const startedAt = Date.now();
  const timeoutMs = input.timeoutMs ?? 8_000;
  const transcript: string[] = [];
  const steps: SmtpTestConnectionResult['steps'] = [];
  let banner: string | null = null;
  let tlsProtocol: string | null = null;
  let tlsCipher: string | null = null;
  let authVerified = false;
  let senderAuthorized: boolean | null = null;
  let deliveryQueued = false;
  let reader: BufferedSmtpSocket | null = null;

  const failResult = (errorMessage: string): SmtpTestConnectionResult => ({
    ok: false,
    host: input.host,
    port: input.displayPort,
    encryption: input.encryption,
    durationMs: Date.now() - startedAt,
    steps,
    banner,
    tlsProtocol,
    tlsCipher,
    authVerified,
    senderAuthorized,
    deliveryQueued,
    queuedMessageId: null,
    transcript,
    errorMessage,
  });

  try {
    // 1. TCP or Implicit TLS connect
    if (input.encryption === 'tls') {
      const tlsSock = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const sock = tls.connect(
          {
            host: input.connectHost,
            port: input.port,
            servername: input.serverName ?? input.host,
            rejectUnauthorized: input.rejectUnauthorized,
          },
          () => resolve(sock)
        );
        sock.setTimeout(timeoutMs, () => sock.destroy(new Error(`Connection timed out (${input.connectHost}:${input.port})`)));
        sock.once('error', reject);
      });
      tlsSock.setTimeout(0);
      const cipher = tlsSock.getCipher();
      tlsProtocol = tlsSock.getProtocol() ?? null;
      tlsCipher = cipher?.name ?? null;
      reader = new BufferedSmtpSocket(tlsSock);
      const greet = await reader.readResponse(timeoutMs);
      banner = greet.text;
      for (const l of greet.lines) transcript.push(`S: ${l}`);
      if (greet.code !== 220) {
        steps.push({ step: 'tcp_connect', label: 'TCP & Banner', status: 'failed', detail: greet.text });
        steps.push({ step: 'tls_negotiation', label: 'Implicit TLS', status: 'passed', detail: `${tlsProtocol ?? 'TLS'} (${tlsCipher ?? 'negotiated'})` });
        return failResult(`Unexpected SMTP banner: ${greet.text}`);
      }
      steps.push({ step: 'tcp_connect', label: 'TCP & SMTP Banner', status: 'passed', detail: greet.text });
      steps.push({
        step: 'tls_negotiation',
        label: 'Implicit TLS (465)',
        status: 'passed',
        detail: `${tlsProtocol ?? 'TLS'} • ${tlsCipher ?? 'negotiated'}`,
      });
    } else {
      const tcpSock = await new Promise<net.Socket>((resolve, reject) => {
        const sock = net.createConnection({ host: input.connectHost, port: input.port }, () => resolve(sock));
        sock.setTimeout(timeoutMs, () => sock.destroy(new Error(`TCP connection timed out (${input.connectHost}:${input.port})`)));
        sock.once('error', reject);
      });
      tcpSock.setTimeout(0);
      reader = new BufferedSmtpSocket(tcpSock);
      const greet = await reader.readResponse(timeoutMs);
      banner = greet.text;
      for (const l of greet.lines) transcript.push(`S: ${l}`);
      if (greet.code !== 220) {
        steps.push({ step: 'tcp_connect', label: 'TCP & SMTP Banner', status: 'failed', detail: greet.text });
        return failResult(`Unexpected SMTP greeting: ${greet.text}`);
      }
      steps.push({ step: 'tcp_connect', label: 'TCP & SMTP Banner', status: 'passed', detail: greet.text });

      const ehlo = await reader.sendCommand('EHLO fastconnect-probe.local', timeoutMs, transcript, input.password);
      if (ehlo.code !== 250 || !ehlo.lines.some((l) => l.toUpperCase().includes('STARTTLS'))) {
        steps.push({
          step: 'tls_negotiation',
          label: 'STARTTLS Upgrade (587)',
          status: 'failed',
          detail: 'Server did not advertise STARTTLS capability',
        });
        return failResult('SMTP server did not advertise STARTTLS');
      }

      const startTlsRes = await reader.sendCommand('STARTTLS', timeoutMs, transcript, input.password);
      if (startTlsRes.code !== 220) {
        steps.push({
          step: 'tls_negotiation',
          label: 'STARTTLS Upgrade (587)',
          status: 'failed',
          detail: startTlsRes.text,
        });
        return failResult(`STARTTLS rejected: ${startTlsRes.text}`);
      }

      const rawSock = reader.getSocket();
      const upgraded = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const tlsSock = tls.connect(
          {
            socket: rawSock,
            servername: input.serverName ?? input.host,
            rejectUnauthorized: input.rejectUnauthorized,
          },
          () => resolve(tlsSock)
        );
        tlsSock.setTimeout(timeoutMs, () => tlsSock.destroy(new Error('STARTTLS handshake timed out')));
        tlsSock.once('error', reject);
      });
      upgraded.setTimeout(0);
      const cipher = upgraded.getCipher();
      tlsProtocol = upgraded.getProtocol() ?? null;
      tlsCipher = cipher?.name ?? null;
      reader.replaceSocket(upgraded);

      steps.push({
        step: 'tls_negotiation',
        label: 'STARTTLS Upgrade (587)',
        status: 'passed',
        detail: `${tlsProtocol ?? 'TLS'} • ${tlsCipher ?? 'negotiated'}`,
      });
    }

    // 2. Post-TLS EHLO + AUTH PLAIN
    const postTlsEhlo = await reader.sendCommand('EHLO fastconnect-probe.local', timeoutMs, transcript, input.password);
    if (postTlsEhlo.code !== 250) {
      steps.push({ step: 'smtp_auth', label: 'SMTP Authentication', status: 'failed', detail: postTlsEhlo.text });
      return failResult(`EHLO failed after TLS: ${postTlsEhlo.text}`);
    }

    const plainToken = Buffer.from(`\0${input.username}\0${input.password}`, 'utf8').toString('base64');
    transcript.push(`C: AUTH PLAIN [REDACTED]`);
    await new Promise<void>((resolve, reject) => {
      reader!.getSocket().write(`AUTH PLAIN ${plainToken}\r\n`, 'utf8', (err) => (err ? reject(err) : resolve()));
    });
    const authRes = await reader.readResponse(timeoutMs);
    for (const l of authRes.lines) {
      transcript.push(`S: ${sanitizeTranscriptLine(l, input.password)}`);
    }

    if (authRes.code !== 235) {
      steps.push({
        step: 'smtp_auth',
        label: 'SMTP Authentication (Argon2id)',
        status: 'failed',
        detail: authRes.text,
      });
      await reader.sendCommand('QUIT', timeoutMs, transcript, input.password).catch(() => undefined);
      return failResult(`Authentication failed: ${authRes.text}`);
    }

    authVerified = true;
    steps.push({
      step: 'smtp_auth',
      label: 'SMTP Authentication (Argon2id)',
      status: 'passed',
      detail: authRes.text,
    });

    // 3. Sender authorization check (MAIL FROM)
    let queuedMessageId: string | null = null;
    if (input.fromEmail) {
      const mailFromRes = await reader.sendCommand(
        `MAIL FROM:<${input.fromEmail}>`,
        timeoutMs,
        transcript,
        input.password
      );
      if (mailFromRes.code !== 250) {
        senderAuthorized = false;
        steps.push({
          step: 'sender_authorization',
          label: 'Sender Authorization (MAIL FROM)',
          status: 'failed',
          detail: mailFromRes.text,
        });
        await reader.sendCommand('QUIT', timeoutMs, transcript, input.password).catch(() => undefined);
        return failResult(`Sender address ${input.fromEmail} rejected: ${mailFromRes.text}`);
      }
      senderAuthorized = true;
      steps.push({
        step: 'sender_authorization',
        label: 'Sender Authorization (MAIL FROM)',
        status: 'passed',
        detail: mailFromRes.text,
      });

      // 4. Optional live test delivery
      if (input.sendTestEmail && input.testRecipientEmail) {
        const rcptRes = await reader.sendCommand(
          `RCPT TO:<${input.testRecipientEmail}>`,
          timeoutMs,
          transcript,
          input.password
        );
        if (rcptRes.code !== 250) {
          steps.push({
            step: 'test_delivery',
            label: 'Test Email Submission',
            status: 'failed',
            detail: rcptRes.text,
          });
          await reader.sendCommand('QUIT', timeoutMs, transcript, input.password).catch(() => undefined);
          return failResult(`Recipient rejected: ${rcptRes.text}`);
        }

        const dataRes = await reader.sendCommand('DATA', timeoutMs, transcript, input.password);
        if (dataRes.code !== 354) {
          steps.push({
            step: 'test_delivery',
            label: 'Test Email Submission',
            status: 'failed',
            detail: dataRes.text,
          });
          await reader.sendCommand('QUIT', timeoutMs, transcript, input.password).catch(() => undefined);
          return failResult(`DATA command rejected: ${dataRes.text}`);
        }

        const mimeLines = [
          `From: ${input.fromEmail}`,
          `To: ${input.testRecipientEmail}`,
          `Subject: FastConnect SMTP Connection Verification Test`,
          `Date: ${new Date().toUTCString()}`,
          `Content-Type: text/plain; charset=utf-8`,
          ``,
          `Your FastConnect SMTP relay credential (${input.username}) successfully authenticated via ${input.encryption.toUpperCase()} on port ${input.displayPort} and queued this verification email.`,
          `.`,
        ];
        transcript.push('C: <RFC 5322 verification message body>');
        await new Promise<void>((resolve, reject) => {
          reader!.getSocket().write(`${mimeLines.join('\r\n')}\r\n`, 'utf8', (err) => (err ? reject(err) : resolve()));
        });
        const queueRes = await reader.readResponse(timeoutMs);
        for (const l of queueRes.lines) transcript.push(`S: ${l}`);
        if (queueRes.code !== 250) {
          steps.push({
            step: 'test_delivery',
            label: 'Test Email Submission',
            status: 'failed',
            detail: queueRes.text,
          });
          await reader.sendCommand('QUIT', timeoutMs, transcript, input.password).catch(() => undefined);
          return failResult(`MTA refused test payload: ${queueRes.text}`);
        }
        deliveryQueued = true;
        const queuedMatch = /Queued\s+([a-zA-Z0-9-]+)/i.exec(queueRes.text);
        queuedMessageId = queuedMatch?.[1] ?? null;
        steps.push({
          step: 'test_delivery',
          label: 'Test Email Submission (MTA Queued)',
          status: 'passed',
          detail: queueRes.text,
        });
      } else {
        await reader.sendCommand('RSET', timeoutMs, transcript, input.password).catch(() => undefined);
        steps.push({
          step: 'test_delivery',
          label: 'Test Email Submission',
          status: 'skipped',
          detail: 'Skipped (connection & authentication test only — no email sent)',
        });
      }
    } else {
      steps.push({
        step: 'sender_authorization',
        label: 'Sender Authorization (MAIL FROM)',
        status: 'skipped',
        detail: 'No test From email supplied',
      });
      steps.push({
        step: 'test_delivery',
        label: 'Test Email Submission',
        status: 'skipped',
        detail: 'Skipped',
      });
    }

    await reader.sendCommand('QUIT', timeoutMs, transcript, input.password).catch(() => undefined);
    return {
      ok: true,
      host: input.host,
      port: input.displayPort,
      encryption: input.encryption,
      durationMs: Date.now() - startedAt,
      steps,
      banner,
      tlsProtocol,
      tlsCipher,
      authVerified,
      senderAuthorized,
      deliveryQueued,
      queuedMessageId,
      transcript,
      errorMessage: null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'SMTP connection test failed';
    if (steps.length === 0) {
      steps.push({ step: 'tcp_connect', label: 'TCP Connection', status: 'failed', detail: msg });
    }
    return failResult(msg);
  } finally {
    reader?.destroy();
  }
}
