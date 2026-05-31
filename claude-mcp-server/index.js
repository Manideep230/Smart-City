import Anthropic from "@anthropic-ai/sdk";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const server = new Server(
    { name: "claude-anthropic", version: "1.0.0" },
    { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [{
        name: "ask_claude",
        description: "Send a prompt to Claude and get a response",
        inputSchema: {
            type: "object",
            properties: {
                prompt: { type: "string", description: "Your prompt for Claude" }
            },
            required: ["prompt"]
        }
    }]
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
    if (request.params.name === "ask_claude") {
        const response = await anthropic.messages.create({
            model: "claude-sonnet-4-6",
            max_tokens: 1024,
            messages: [{ role: "user", content: request.params.arguments.prompt }]
        });
        return {
            content: [{ type: "text", text: response.content[0].text }]
        };
    }
});

const transport = new StdioServerTransport();
await server.connect(transport);