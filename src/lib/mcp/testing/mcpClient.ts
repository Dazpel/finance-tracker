import { POST } from '@api/mcp/route';

export const MCP_URL = 'https://app.example.com/api/mcp';

/** Sends one JSON-RPC message through the real route. The test decides what the bearer token stands for. */
export const post = (method: string, params: object = {}, token = 'user-1') =>
  POST(
    new Request(MCP_URL, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
  );

/** Answers come back as JSON or as a single server-sent event. */
export const readResult = async (response: Response) => {
  const text = await response.text();
  const data = text.split('\n').find((line) => line.startsWith('data: '));
  return JSON.parse(data ? data.slice('data: '.length) : text).result;
};

export const listTool = async (name: string) => {
  const { tools } = await readResult(await post('tools/list'));
  return tools.find((tool: { name: string }) => tool.name === name);
};

export const callTool = async (name: string, args: object, token?: string) =>
  readResult(await post('tools/call', { name, arguments: args }, token));
