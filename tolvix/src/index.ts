import { Hono } from 'hono';
import { withOperatorAccess } from './access.mjs';

import { type LanguageModel, type Provider } from 'ai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { AiSdkAgent, AIUISDKMessage } from '@nullshot/agent';
// Instantiate application with Hono
const app = new Hono<{ Bindings: Env & { CHAT_OPERATOR_SECRET?: string } }>();

app.all('/agent/chat/:sessionId?', c =>
  withOperatorAccess(c.req.raw, c.env.CHAT_OPERATOR_SECRET, async () => {
    const sessionId = c.req.param('sessionId') || crypto.randomUUID();
    const { AGENT } = c.env;
    const id = AGENT.idFromName(sessionId);
    // Forward only the content type, never the gateway credential.
    const request = new Request('https://internal.invalid/agent/chat/' + encodeURIComponent(sessionId), {
      method: 'POST',
      headers: { 'Content-Type': c.req.header('Content-Type') || 'application/json' },
      body: c.req.raw.body,
    });
    return AGENT.get(id).fetch(request);
  })
);

export class SimplePromptAgent extends AiSdkAgent<Env> {
	constructor(state: DurableObjectState, env: Env) {
		 let provider: Provider;
		 let model: LanguageModel;

		 // Default to Gemini if not specified (or if AI_PROVIDER is 'google')
         // The user mentioned using Google Gemini
		 if (env.AI_PROVIDER === 'google' || !env.AI_PROVIDER) {
            const google = createGoogleGenerativeAI({
                apiKey: env.AI_PROVIDER_API_KEY,
            });
            model = google(env.MODEL_ID || 'gemini-1.5-pro-latest');
         } else if (env.AI_PROVIDER === 'anthropic') {
			 const anthropic = createAnthropic({
			   apiKey: env.AI_PROVIDER_API_KEY,
			 });
			 model = anthropic(env.MODEL_ID);
		 } else {
            // Fallback or error
             throw new Error(`Unsupported AI provider: ${env.AI_PROVIDER}`);
         }

		 super(state, env, model, []);
	  }

	async processMessage(sessionId: string, messages: AIUISDKMessage): Promise<Response> {
    // An authenticated caller may draft text only. Do not expose delegated
    // account actions until user identity and confirmation are enforced outside
    // the model. No MCP server, wallet, or GitHub tool is installed here.
    const result = await this.streamTextWithMessages(sessionId, messages.messages, {
      system: 'Help the operator draft a clear issue brief and an acceptance checklist. You cannot read repositories, post comments, handle funds or perform any real action. Do not imply otherwise.',
      tools: {},
      onError: () => console.error('Preview response unavailable.'),
    });
    return result.toTextStreamResponse();
  }
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		return app.fetch(request, env, ctx);
	},
};
