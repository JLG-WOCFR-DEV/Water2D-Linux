"""Execute a reviewed local modelling script through the official Blender MCP."""
import asyncio, pathlib, sys
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
async def main():
    params = StdioServerParameters(command=str(pathlib.Path.home()/'.local/share/blender-mcp-official/venv/bin/blender-mcp'), env={'BLENDER_MCP_HOST':'127.0.0.1','BLENDER_MCP_PORT':'9876'})
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write) as session:
            await session.initialize()
            response = await session.call_tool('execute_blender_code', {'code':pathlib.Path(sys.argv[1]).read_text()})
            print(response.model_dump_json())
            if response.isError: raise RuntimeError('Blender MCP execution failed')
asyncio.run(main())
