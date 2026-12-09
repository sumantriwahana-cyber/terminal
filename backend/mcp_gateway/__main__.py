from __future__ import annotations

import argparse
import asyncio

from backend.mt5_gateway.config import GatewayConfig
from backend.mt5_gateway.mcp_gateway import McpGatewayHandler, serve_mcp_stdio
from backend.mt5_gateway.mt5_adapter import Mt5GatewayAdapter
from backend.mt5_gateway.server import Mt5GatewayServer


def main() -> None:
    parser = argparse.ArgumentParser(description="Quantum AI MCP Gateway (Stdio or HTTP/SSE/WS)")
    parser.add_argument(
        "--transport",
        choices=("stdio", "http"),
        default="stdio",
        help="Transport mode: 'stdio' for IDE/CLI MCP hosts, 'http' for HTTP+SSE+WebSocket server.",
    )
    args = parser.parse_args()
    config = GatewayConfig.from_env()

    if args.transport == "http":
        server = Mt5GatewayServer(config=config)
        asyncio.run(server.serve_forever())
    else:
        adapter = Mt5GatewayAdapter(config=config)
        handler = McpGatewayHandler(config=config, adapter=adapter)
        asyncio.run(serve_mcp_stdio(handler))


if __name__ == "__main__":
    main()
