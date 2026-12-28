import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { setupApp } from './helpers.ts';

const { admin, agents } = await setupApp();
await admin.post('/boards', {
  key: 'WEB',
  name: 'Web',
  agent: 'claude-code',
  repoPath: '/srv/web',
});
const { secret } = (
  await admin.post('/api-keys', { name: 'Claude', agent: 'claude-code', allBoards: 'write' })
).body;
await agents.listen({ host: '127.0.0.1', port: 0 });
const baseUrl = `http://127.0.0.1:${(agents.server.address() as AddressInfo).port}`;

const clients: Client[] = [];
afterAll(() => Promise.all(clients.map((client) => client.close())));

async function connect(transport: Parameters<Client['connect']>[0]) {
  const client = new Client({ name: 'test', version: '1.0.0' });
  clients.push(client);
  await client.connect(transport);
  return {
    client,
    async call(name: string, args: Record<string, unknown> = {}) {
      const result = await client.callTool({ name, arguments: args });
      const [content] = result.content as { text: string }[];
      return { isError: result.isError ?? false, text: content!.text };
    },
  };
}

const http = (token: string) =>
  new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  });
const stdio = () =>
  new StdioClientTransport({
    command: process.execPath,
    args: [
      '--import',
      import.meta.resolve('tsx'),
      fileURLToPath(new URL('../../../packages/mcp/src/cli.ts', import.meta.url)),
    ],
    env: {
      ...(process.env as Record<string, string>),
      ASHLAR_URL: baseUrl,
      ASHLAR_API_KEY: secret,
    },
  });

describe.each([
  ['http', () => http(secret)],
  ['stdio', stdio],
])('MCP over %s', (_name, transport) => {
  it('takes a task from creation to review', async () => {
    const { client, call } = await connect(transport());
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toEqual(expect.arrayContaining(['list_boards', 'claim_task', 'set_task_branch']));

    const created = JSON.parse(
      (await call('create_task', { board: 'WEB', title: 'Desde MCP' })).text,
    );
    const claimed = JSON.parse((await call('claim_task', { task: created.key })).text);
    expect(claimed).toMatchObject({ assignee: 'claude-code', category: 'in_progress' });
    await call('set_task_branch', { task: created.key, branch: claimed.suggestedBranch });
    await call('comment_task', { task: created.key, body: 'Listo' });
    const { version } = JSON.parse((await call('get_task', { task: created.key })).text);
    await call('update_task', { task: created.key, version, priority: 'high' });
    await call('move_task', { task: created.key, status: 'Por revisar' });

    const final = JSON.parse((await call('get_task', { task: created.key })).text);
    expect(final).toMatchObject({
      status: 'Por revisar',
      priority: 'high',
      branch: `task/${created.key}-desde-mcp`,
      comments: [{ author: 'Claude Code', body: 'Listo' }],
    });
    const sprint = JSON.parse((await call('get_sprint', { board: 'WEB' })).text);
    expect(sprint.tasks.map((item: { key: string }) => item.key)).toContain(created.key);
    const list = JSON.parse(
      (await call('list_tasks', { board: 'WEB', category: ['review'] })).text,
    );
    expect(list.items.map((item: { key: string }) => item.key)).toContain(created.key);
  });

  it('returns useful errors to the model', async () => {
    const { call } = await connect(transport());
    const created = JSON.parse((await call('create_task', { board: 'WEB', title: 'x' })).text);
    const result = await call('move_task', { task: created.key, status: 'Nope' });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('Available: Backlog');
    for (const tool of ['set_task_branch', 'update_task']) {
      const { key: task, version } = created;
      const rejected = await call(tool, { task, version, branch: 'refs/heads/main' });
      expect(rejected.isError).toBe(true);
      expect(rejected.text).toContain('Invalid git branch name');
    }
  });

  it('does not overwrite an edit made after the agent read the task', async () => {
    const { call } = await connect(transport());
    const { key } = JSON.parse((await call('create_task', { board: 'WEB', title: 'x' })).text);
    const read = async () => JSON.parse((await call('get_task', { task: key })).text);
    const { version } = await read();
    await admin.patch(`/tasks/${key}`, { description: 'De la persona' });

    const stale = await call('update_task', { task: key, version, description: 'Del agente' });
    expect(stale.isError).toBe(true);
    expect(stale.text).toContain('version_conflict');
    const unversioned = await call('update_task', { task: key, description: 'Del agente' });
    expect(unversioned.isError).toBe(true);
    const current = await read();
    expect(current.description).toBe('De la persona');

    const args = { task: key, version: current.version, description: 'De ambos' };
    const updated = JSON.parse((await call('update_task', args)).text);
    expect(updated.description).toBe('De ambos');
    expect(updated.version).toBeGreaterThan(current.version);
  });
});

it('rejects MCP requests without a valid key', async () => {
  await expect(connect(http('ash_wrong'))).rejects.toThrow();
});

const proxied = await setupApp({ TRUST_PROXY: '10.0.0.1' });
it.each([
  ['behind a trusted proxy', '10.0.0.1', '203.0.113.7'],
  ['with a forged header', '198.51.100.9', '198.51.100.9'],
])('uses the real client IP %s', async (name, remoteAddress, expected) => {
  const key = (await proxied.admin.post('/api-keys', { name, allBoards: 'read' })).body;
  const send = (method: 'GET' | 'POST', url: string, payload?: object) =>
    proxied.agents.inject({
      method,
      url,
      remoteAddress,
      headers: {
        authorization: `Bearer ${key.secret}`,
        accept: 'application/json, text/event-stream',
        'x-forwarded-for': '192.0.2.66, 203.0.113.7',
      },
      payload,
    });
  const response = await send('POST', '/mcp', {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'list_boards', arguments: {} },
  });
  expect(response.statusCode).toBe(200);

  const keys: { name: string; lastUsedIp: string }[] = (await proxied.admin.get('/api-keys')).body;
  expect(keys.find((item) => item.name === name)?.lastUsedIp).toBe(expected);
  // The MCP request, its REST call and this one all count against the same IP.
  const next = await send('GET', '/api/v1/boards');
  expect(next.headers['x-ratelimit-remaining']).toBe('1197');
});
