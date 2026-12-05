import fs from 'node:fs';
import path from 'node:path';

import { Router, type Request, type Response } from 'express';
import { parse as parseYaml } from 'yaml';

import { escapeHtml } from '../utils/html.js';

function resolveOpenApiYamlPath(): string {
  const candidates = [
    path.resolve(process.cwd(), 'docs/openapi.yaml'),
    path.resolve(process.cwd(), '../docs/openapi.yaml'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0] ?? path.resolve(process.cwd(), 'docs/openapi.yaml');
}

function loadOpenApiSpec(): { rawYaml: string; parsed: Record<string, unknown> } {
  const specPath = resolveOpenApiYamlPath();
  if (!fs.existsSync(specPath)) {
    const fallback = {
      openapi: '3.0.3',
      info: { title: 'Heron Referrals Public & Platform API', version: '0.6.0' },
      paths: {},
    };
    return { rawYaml: 'openapi: 3.0.3\n', parsed: fallback };
  }
  const rawYaml = fs.readFileSync(specPath, 'utf8');
  const parsed = parseYaml(rawYaml) as Record<string, unknown>;
  return { rawYaml, parsed };
}

export function createDocsRouter(): Router {
  const router = Router();

  router.get('/openapi.yaml', (_req: Request, res: Response) => {
    const { rawYaml } = loadOpenApiSpec();
    res.setHeader('Content-Type', 'application/yaml; charset=utf-8');
    res.status(200).send(rawYaml);
  });

  router.get('/openapi.json', (_req: Request, res: Response) => {
    const { parsed } = loadOpenApiSpec();
    res.status(200).json(parsed);
  });

  router.get('/docs', (_req: Request, res: Response) => {
    const { parsed } = loadOpenApiSpec();
    const info = (parsed.info ?? {}) as { title?: string; version?: string; description?: string };
    const pathsObj = (parsed.paths ?? {}) as Record<string, Record<string, unknown>>;

    const rowsHtml = Object.entries(pathsObj)
      .map(([routePath, methods]) => {
        const methodBadges = Object.entries(methods)
          .filter(([m]) => ['get', 'post', 'patch', 'put', 'delete'].includes(m))
          .map(([method, op]) => {
            const operation = op as { summary?: string; description?: string };
            return `<div class="op">
              <span class="badge badge-${escapeHtml(method)}">${escapeHtml(method.toUpperCase())}</span>
              <code>${escapeHtml(routePath)}</code>
              <span class="summary">${escapeHtml(operation.summary ?? '')}</span>
            </div>`;
          })
          .join('');
        return methodBadges;
      })
      .join('');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(info.title ?? 'Heron Referrals API Docs')}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 2rem auto; max-width: 980px; padding: 0 1rem; color: #0f172a; background: #f8fafc; }
    h1 { margin-bottom: 0.25rem; }
    .meta { color: #475569; margin-bottom: 1.5rem; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 1.25rem; margin-bottom: 1rem; }
    .op { display: flex; gap: 0.75rem; align-items: baseline; padding: 0.5rem 0; border-bottom: 1px solid #f1f5f9; }
    .op:last-child { border-bottom: none; }
    .badge { font-size: 0.75rem; font-weight: 700; padding: 0.2rem 0.5rem; border-radius: 4px; color: #fff; min-width: 56px; text-align: center; }
    .badge-get { background: #0284c7; }
    .badge-post { background: #16a34a; }
    .badge-patch { background: #d97706; }
    .badge-delete { background: #dc2626; }
    code { font-weight: 600; color: #1e293b; }
    .summary { color: #475569; font-size: 0.9rem; }
    a { color: #0284c7; }
  </style>
</head>
<body>
  <h1>${escapeHtml(info.title ?? 'Heron Referrals API')}</h1>
  <p class="meta">Version ${escapeHtml(info.version ?? '0.6.0')} — <a href="./openapi.json">OpenAPI JSON</a> | <a href="./openapi.yaml">OpenAPI YAML</a></p>
  <div class="card">
    <h2>Public API Authentication &amp; Rate Limiting</h2>
    <p>Authenticate external API requests using <code>X-API-Key: hrn_ro_...</code> or <code>Authorization: Bearer hrn_rw_...</code>. Rate limits are enforced per API key in Redis across API instances and exposed via <code>X-RateLimit-Limit</code>, <code>X-RateLimit-Remaining</code>, <code>X-RateLimit-Reset</code>, and HTTP <code>429</code>.</p>
  </div>
  <div class="card">
    <h2>API Endpoints</h2>
    ${rowsHtml}
  </div>
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(200).send(html);
  });

  return router;
}
