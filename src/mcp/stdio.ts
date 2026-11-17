#!/usr/bin/env node
/**
 * Stdio Transport for LocalPilot Boston MCP Server
 * Conforms to Model Context Protocol (MCP) JSON-RPC 2.0 specification.
 * Connect via Antigravity CLI / IDE, Claude Desktop, or any MCP client.
 */

import readline from 'node:readline';
import { MCPServer } from './server.ts';
import { getMerchant } from '../db/repositories.ts';

const dbPath = process.env.DATABASE_URL || './data/boston.db';
const mcp = new MCPServer(dbPath);

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: false
});

function sendResponse(id: any, result: any): void {
  const message = {
    jsonrpc: '2.0',
    id,
    result
  };
  process.stdout.write(JSON.stringify(message) + '\n');
}

function sendError(id: any, code: number, message: string, data?: any): void {
  const response = {
    jsonrpc: '2.0',
    id,
    error: {
      code,
      message,
      ...(data ? { data } : {})
    }
  };
  process.stdout.write(JSON.stringify(response) + '\n');
}

rl.on('line', async (line: string) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let request: any;
  try {
    request = JSON.parse(trimmed);
  } catch {
    sendError(null, -32700, 'Parse error: invalid JSON');
    return;
  }

  const { id, method, params } = request;

  // Handle MCP Protocol Methods
  switch (method) {
    case 'initialize': {
      sendResponse(id, {
        protocolVersion: '2024-11-05',
        capabilities: {
          tools: {}
        },
        serverInfo: {
          name: 'boston-localpilot-mcp',
          version: '1.0.0'
        }
      });
      break;
    }

    case 'notifications/initialized': {
      // Client confirmation, no response required
      break;
    }

    case 'ping': {
      sendResponse(id, {});
      break;
    }

    case 'tools/list': {
      const tools = mcp.listTools();
      // Add get_merchant_profile tool
      tools.push({
        name: 'get_merchant_profile',
        description: 'Récupère les informations du profil du marchand (nom, emplacement, type d\'activité, instagram)',
        inputSchema: {
          type: 'object',
          properties: {}
        }
      });

      sendResponse(id, { tools });
      break;
    }

    case 'tools/call': {
      if (!params || !params.name) {
        sendError(id, -32602, 'Invalid params: name is required');
        return;
      }

      if (params.name === 'get_merchant_profile') {
        const merchant = getMerchant(mcp.getDb());
        sendResponse(id, {
          content: [
            {
              type: 'text',
              text: JSON.stringify(merchant, null, 2)
            }
          ],
          isError: false
        });
        return;
      }

      const toolResult = await mcp.executeTool(params.name, params.arguments || {});
      if (!toolResult.success) {
        sendResponse(id, {
          content: [
            {
              type: 'text',
              text: toolResult.error || 'Erreur lors de l\'exécution de l\'outil'
            }
          ],
          isError: true
        });
      } else {
        sendResponse(id, {
          content: [
            {
              type: 'text',
              text: typeof toolResult.data === 'string' ? toolResult.data : JSON.stringify(toolResult.data, null, 2)
            }
          ],
          isError: false
        });
      }
      break;
    }

    default: {
      if (id !== undefined) {
        sendError(id, -32601, `Method not found: ${method}`);
      }
    }
  }
});

// Process clean exit
process.on('SIGINT', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));
