import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { App } from './app.js';
import { consistencyCheck } from './consistency.js';
import { reportToCsv } from './reports.js';

const PORT = process.env.PORT || 8080;
const ROOT = new URL('..', import.meta.url).pathname;
const app = new App(join(ROOT, 'data'));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function send(res, code, body, headers = {}) {
  const isObj = typeof body === 'object' && body !== null && !Buffer.isBuffer(body);
  const payload = isObj ? JSON.stringify(body) : body;
  res.writeHead(code, {
    'Content-Type': isObj ? 'application/json; charset=utf-8' : headers['Content-Type'] || 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store', // 看板数据必须当次实算，禁止任何缓存
    ...headers,
  });
  res.end(payload);
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const routes = {
  'GET /api/health': () => ({ ok: true }),
  'GET /api/exam': () => ({
    examId: app.exam.examId,
    title: app.exam.title,
    examHash: app.examHash,
    questionCount: app.exam.questions.length,
    questions: app.exam.questions,
    institutions: app.institutions,
  }),
  'POST /api/exam/import': () => {
    // 固定试卷随项目自带，导入即重新装载并校验
    app.reset();
    return { imported: true, examId: app.exam.examId, examHash: app.examHash, questionCount: app.exam.questions.length };
  },
  'POST /api/reset': () => {
    app.reset();
    return { reset: true };
  },
  'GET /api/institutions': () =>
    app.institutions.map((i) => ({
      ...i,
      docCount: app.collections[i.code].docs.length,
      collectionVersion: app.collections[i.code].version,
    })),
  'GET /api/query': (q) => app.querySingle(q.get('inst'), q.get('text') || app.questionText(q.get('qid'))),
  'POST /api/batch': async (q, body) => app.queryBatch(body.items || []),
  'POST /api/consistency': async (q, body) =>
    consistencyCheck(app.indexes, app.exam, app.institutions, body.seed ?? 20261209),
  'POST /api/evaluate': async (q, body) => app.evaluate(body),
  'POST /api/demo/resubmit': () => app.runResubmitScenario(),
  'GET /api/state': () => ({
    seq: app.store.seq,
    currentAnswers: app.store.current.size,
    logSize: app.store.log.length,
    recentLog: app.store.log.slice(-30),
  }),
  'GET /api/results': (q) => app.resultsAt(q.get('at') ? Number(q.get('at')) : undefined),
  'GET /api/results/detail': (q) =>
    app.detailAt(q.get('at') ? Number(q.get('at')) : undefined, {
      inst: q.get('inst') || undefined,
      qid: q.get('qid') || undefined,
      status: q.get('status') || undefined,
    }),
  'GET /api/results/hierarchy': (q) => app.hierarchyAt(q.get('at') ? Number(q.get('at')) : undefined),
  'POST /api/reports': async (q, body) => app.issueReport(body.at ?? undefined),
  'GET /api/reports': () => app.reports.list(),
  'POST /api/reconcile': async (q, body) => app.reconcileReport(body.reportId),
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const path = url.pathname;

    // 成绩单取回与导出（原成绩单永久可取）
    const reportMatch = path.match(/^\/api\/reports\/([A-Za-z0-9-]+)(\/export)?$/);
    if (req.method === 'GET' && reportMatch) {
      const report = app.reports.get(reportMatch[1]);
      if (!report) return send(res, 404, { error: 'report not found' });
      if (reportMatch[2]) {
        const format = url.searchParams.get('format') || 'json';
        if (format === 'csv') {
          return send(res, 200, reportToCsv(report), {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="${report.reportId}.csv"`,
          });
        }
        return send(res, 200, JSON.stringify(report, null, 2), {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="${report.reportId}.json"`,
        });
      }
      return send(res, 200, report);
    }

    const route = routes[`${req.method} ${path}`];
    if (route) {
      const body = req.method === 'POST' ? await readBody(req) : undefined;
      return send(res, 200, await route(url.searchParams, body));
    }

    if (req.method === 'GET' && !path.startsWith('/api/')) {
      const rel = normalize(path === '/' ? '/index.html' : path).replace(/^([/\\])+/, '');
      const file = join(ROOT, 'public', rel);
      if (!file.startsWith(join(ROOT, 'public'))) return send(res, 403, 'forbidden');
      try {
        const data = await readFile(file);
        return send(res, 200, data, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
      } catch {
        return send(res, 404, 'not found');
      }
    }
    send(res, 404, { error: 'not found' });
  } catch (err) {
    send(res, 400, { error: String(err.message || err) });
  }
});

if (process.argv[1] && process.argv[1].endsWith('server.js')) {
  server.listen(PORT, () => console.log(`评测看板已启动: http://localhost:${PORT}`));
}

export { server, app };
