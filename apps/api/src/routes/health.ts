import { type NextFunction, type Request, type Response, Router } from 'express';

export interface ReadinessDeps {
  checkPostgres: () => Promise<boolean>;
  checkRedis?: () => Promise<boolean>;
  checkRabbitMq?: () => Promise<boolean>;
  checkMailEngine?: () => Promise<boolean>;
}

const LATENCY_BUCKETS_SEC = [0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0];

export class ApiMetricsCollector {
  private readonly bootTimeMs = Date.now();
  private activeRequests = 0;
  private readonly statusCounts = new Map<string, number>();
  private readonly bucketCounts = new Array<number>(LATENCY_BUCKETS_SEC.length).fill(0);
  private totalCount = 0;
  private totalDurationSec = 0;

  recordStart(): () => void {
    this.activeRequests += 1;
    const startNs = process.hrtime.bigint();
    let recorded = false;
    return () => {
      if (recorded) return;
      recorded = true;
      this.activeRequests = Math.max(0, this.activeRequests - 1);
      const elapsedSec = Number(process.hrtime.bigint() - startNs) / 1e9;
      this.totalCount += 1;
      this.totalDurationSec += elapsedSec;
      for (let i = 0; i < LATENCY_BUCKETS_SEC.length; i += 1) {
        if (elapsedSec <= LATENCY_BUCKETS_SEC[i]!) {
          this.bucketCounts[i] = (this.bucketCounts[i] ?? 0) + 1;
        }
      }
    };
  }

  recordStatus(statusCode: number): void {
    const cls = `${Math.floor(statusCode / 100)}xx`;
    this.statusCounts.set(cls, (this.statusCounts.get(cls) ?? 0) + 1);
  }

  toPrometheusText(): string {
    const mem = process.memoryUsage();
    const uptimeSeconds = Math.floor((Date.now() - this.bootTimeMs) / 1000);
    const lines = [
      '# HELP mailplat_api_uptime_seconds Node.js API process uptime in seconds',
      '# TYPE mailplat_api_uptime_seconds gauge',
      `mailplat_api_uptime_seconds ${uptimeSeconds}`,
      '# HELP process_resident_memory_bytes Resident memory size in bytes',
      '# TYPE process_resident_memory_bytes gauge',
      `process_resident_memory_bytes ${mem.rss}`,
      '# HELP nodejs_heap_used_bytes Node.js heap used in bytes',
      '# TYPE nodejs_heap_used_bytes gauge',
      `nodejs_heap_used_bytes ${mem.heapUsed}`,
      '# HELP mailplat_http_active_requests Currently in-flight HTTP requests',
      '# TYPE mailplat_http_active_requests gauge',
      `mailplat_http_active_requests ${this.activeRequests}`,
      '# HELP mailplat_http_requests_total Total HTTP requests by status class',
      '# TYPE mailplat_http_requests_total counter',
    ];

    for (const cls of ['2xx', '3xx', '4xx', '5xx']) {
      lines.push(`mailplat_http_requests_total{status_class="${cls}"} ${this.statusCounts.get(cls) ?? 0}`);
    }

    lines.push(
      '# HELP mailplat_http_request_duration_seconds HTTP request latency histogram',
      '# TYPE mailplat_http_request_duration_seconds histogram'
    );
    for (let i = 0; i < LATENCY_BUCKETS_SEC.length; i += 1) {
      lines.push(`mailplat_http_request_duration_seconds_bucket{le="${LATENCY_BUCKETS_SEC[i]}"} ${this.bucketCounts[i] ?? 0}`);
    }
    lines.push(
      `mailplat_http_request_duration_seconds_bucket{le="+Inf"} ${this.totalCount}`,
      `mailplat_http_request_duration_seconds_sum ${this.totalDurationSec.toFixed(6)}`,
      `mailplat_http_request_duration_seconds_count ${this.totalCount}`,
      ''
    );

    return lines.join('\n');
  }
}

export function createHttpMetricsMiddleware(collector: ApiMetricsCollector) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.path === '/metrics' || req.path === '/healthz') {
      next();
      return;
    }
    const done = collector.recordStart();
    res.on('finish', () => {
      collector.recordStatus(res.statusCode);
      done();
    });
    res.on('close', done);
    next();
  };
}

export function createHealthRouter(
  deps: ReadinessDeps,
  collector: ApiMetricsCollector = new ApiMetricsCollector()
): Router {
  const router = Router();
  const releaseTag = process.env.RELEASE_TAG || process.env.GIT_SHA || 'dev';

  router.get('/healthz', (_req, res) => {
    res.status(200).json({ status: 'ok', service: 'api', version: releaseTag });
  });

  router.get('/metrics', (_req, res) => {
    res.status(200).type('text/plain; version=0.0.4').send(collector.toPrometheusText());
  });

  router.get('/readyz', async (_req, res) => {
    const [postgres, redis, rabbitmq, mailEngine] = await Promise.all([
      deps.checkPostgres().catch(() => false),
      deps.checkRedis ? deps.checkRedis().catch(() => false) : Promise.resolve(true),
      deps.checkRabbitMq ? deps.checkRabbitMq().catch(() => false) : Promise.resolve(true),
      deps.checkMailEngine ? deps.checkMailEngine().catch(() => false) : Promise.resolve(true),
    ]);

    const ready = postgres && redis && rabbitmq;
    res.status(ready ? 200 : 503).json({
      status: ready ? 'ready' : 'degraded',
      version: releaseTag,
      checks: {
        postgres,
        redis,
        rabbitmq,
        ...(deps.checkMailEngine ? { mailEngine } : {}),
      },
    });
  });

  return router;
}
