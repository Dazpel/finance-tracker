import { createMcpHandler, withMcpAuth } from 'mcp-handler';
import { MCP_READ_SCOPE } from '@lib/mcp/constants';
import { registerTools } from '@lib/mcp/registerTools';
import { verifyToken } from './_utils/verifyToken';

const mcpHandler = createMcpHandler(registerTools, {
  serverInfo: { name: 'MoneyEye', version: '1.0.0' },
  // The tool list is fixed, so there is nothing to notify clients about.
  capabilities: { tools: { listChanged: false } },
});

const handler = withMcpAuth(mcpHandler, verifyToken, {
  required: true,
  requiredScopes: [MCP_READ_SCOPE],
  resourceMetadataPath: '/.well-known/oauth-protected-resource',
});

export { handler as GET, handler as POST };
