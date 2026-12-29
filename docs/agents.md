# Agent integrations

[Hosting](hosting.md) · [API](api.md) · [Architecture](architecture.md)

Use **Настройки → Администрирование** with an administrator account. Add an adapter, give it a name, supply an HTTPS endpoint and a key, run the connection test, then enable and assign it. New custom adapters start disabled. The test makes a real provider request and can incur a charge.

The router checks a campaign override first, then the platform assignment, then the built-in agent. A selected but disabled agent stops that request. An operator must change the route to use a different provider.

| Task | Expected work |
| --- | --- |
| `chat` | Answer a question or return structured changes and drafts |
| `intake` | Read item details and supported media |
| `research` | Find relevant channels with evidence |
| `correspondence` | Interpret and draft correspondence |
| `mapping` | Match seller data to visible form fields |
| `planner` | Propose an evidence-based next step |

## Adapters

| Adapter | Contract | Limits |
| --- | --- | --- |
| [OpenClaw](stack.md) | Default built-in OpenResponses gateway, one session per request | Dedicated gateway. Search uses a separate provider or supplied sources. |
| Responses | JSON response from a Responses endpoint, including completed status and output text | For the direct OpenAI adapter choose a model with low reasoning effort, JSON mode and web search. Research requests require web search. |
| Compatible chat | Standard chat completions request, output in `choices[0].message.content` | Text and images. No built-in document or web-search translation. |
| Dify | Chat messages API with streaming events | Text only. The Dify app controls its own tools. |
| Webhook | Versioned JSON request and a `result` object | Implement each task you assign, including its expected response shape. |

When `AGENT_PROVIDER=openai`, the direct Responses adapter uses `OPENAI_API_KEY` and `SALE_MODEL` from the process environment. Both must be configured together. Use a provider spending limit. Provider support for tools, documents and formats varies.

### Minimal webhook

The server posts JSON with an Authorization Bearer header. Use a public HTTPS hostname with the standard port, no query string, no embedded credentials and no fragment. A simplified request for a chat task looks like this.

```json
{
  "version": 1,
  "task": "chat",
  "scope": "opaque-scope-identifier",
  "prompt": "Return one JSON object with an answer.",
  "content": [{"type":"input_text","text":"Which item needs a reply?"}],
  "research": false
}
```

For the registry connection test, respond with `{"result":{"ok":true}}`. For an ordinary question, a minimal answer is `{"result":{"answer":"The camera has one unanswered message."}}`. Other tasks have different contracts. Inspect the prompts and validation in [agent.mjs](../server/agent.mjs), [planning.mjs](../server/planning.mjs) and [conversations.mjs](../server/conversations.mjs). See [providers.mjs](../server/providers.mjs) for transport and routing.

## Data sent to providers

A task can include catalog data, message text, selected photographs, documents and website fields. The application treats imported text as untrusted. Restrict providers and remote tools to the permissions required for the selected task. A remote agent with independent send permissions can bypass the application's approval workflow. Use analysis-only credentials for such agents.

Web forms and publications depend on the target website. The browser checks origins, distinguishes uncertain submissions and requires approved listing photos. Login challenges and changed forms can still require manual work. Only use automation where authorized. The application does not handle payments or guarantee a sale.
