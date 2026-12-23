#!/usr/bin/env node
/**
 * netsware-mcp: the Netsware MCP server over stdio. stdout carries only MCP messages; every
 * human line goes to stderr. Settings come from environment variables (see README).
 */
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { ConfigError, loadConfig } from './config.js';
import { MCP_VERSION, createServer } from './server.js';

function main(): void {
  let config;
  try {
    config = loadConfig(process.env);
  } catch (err) {
    if (err instanceof ConfigError) {
      process.stderr.write(`netsware-mcp: ${err.message}\n`);
      process.exit(1);
    }
    throw err;
  }
  if (config.dev) process.stderr.write(`netsware-mcp: DEV mode, API address ${config.apiOrigin} (not production)\n`);
  if (config.log) process.stderr.write(`netsware-mcp ${MCP_VERSION} started, mode ${config.mode}\n`);
  const cfg = config;
  serveStdio(() => createServer({ config: cfg }), {
    onerror: () => process.stderr.write('netsware-mcp: connection error\n'),
  });
}

main();
