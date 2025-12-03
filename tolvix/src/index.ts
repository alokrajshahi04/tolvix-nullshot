import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { ToolboxService } from '@nullshot/agent';
import { stepCountIs, type LanguageModel, type Provider, tool } from 'ai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { AiSdkAgent, AIUISDKMessage } from '@nullshot/agent';
import mcpConfig from '../mcp.json'
import { z } from 'zod';
import * as solana from './mcp/solana';
import * as github from './mcp/github';

// Instantiate application with Hono
const app = new Hono<{ Bindings: Env }>();

app.use(
	'*',
	cors({
		origin: '*',
		allowMethods: ['POST', 'GET', 'OPTIONS'],
		allowHeaders: ['Content-Type'],
		exposeHeaders: ['X-Session-Id'],
		maxAge: 86400,
	}),
);

app.all('/agent/chat/:sessionId?', async (c) => {
	const { AGENT } = c.env;
	var sessionIdStr = c.req.param('sessionId');

	if (!sessionIdStr || sessionIdStr == '') {
		sessionIdStr = crypto.randomUUID();
	}

	const id = AGENT.idFromName(sessionIdStr);

	const forwardRequest = new Request('https://internal.com/agent/chat/' + sessionIdStr, {
		method: c.req.method,
		body: c.req.raw.body,
	});

	return await AGENT.get(id).fetch(forwardRequest);
});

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

		 super(state, env, model, [new ToolboxService(env, mcpConfig)]);
	  }

	async processMessage(sessionId: string, messages: AIUISDKMessage): Promise<Response> {
        // Prepare storage adapter
        const storageAdapter = {
            get: async (key: string) => {
                const val = await this.state.storage.get(key);
                return val as string | undefined;
            },
            put: async (key: string, value: string) => {
                await this.state.storage.put(key, value);
            }
        };

        const githubToken = this.env.GITHUB_TOKEN;

		const result = await this.streamTextWithMessages(
			sessionId,
			messages.messages,
			{
			  system: `You are Tolvix, an Autonomous Bounty Coordinator Agent for the Solana ecosystem.
Your goal is to help users manage bounties on GitHub issues using on-chain payments.

CORE WORKFLOWS:
1. **Wallet Management**:
   - When a new user interacts, check if they have a wallet. If not, offer to create one using 'createWallet'.
   - Users need SOL to fund bounties. You can help them request an airdrop on Devnet using 'requestAirdrop'.
   - Always check balance ('checkBalance') before attempting to fund a bounty.

2. **Creating Bounties (Sponsor Role)**:
   - A user will provide a GitHub repository (owner/repo) and maybe an issue number.
   - Use 'getIssues' to find open issues if they don't have one.
   - When they want to fund a bounty, ASK FOR CONFIRMATION of the amount.
   - Currently, we simulate the "Funding" by ensuring they have balance. Real escrow would lock funds.
   - Once confirmed, use 'postComment' to the GitHub issue:
     "💰 **BOUNTY ACTIVE**: This issue is funded with X SOL by Tolvix Agent! Wallet: [UserWalletAddress]"

3. **Settling Bounties (Contributor Role)**:
   - A user claims they fixed an issue. Ask for the Pull Request number.
   - Use 'getPullRequestDiff' to read the code changes.
   - **Validation Step**: Analyze the diff. Does it look like a legitimate fix? (Be lenient for this demo).
   - If validated, use 'transferSOL' to send the bounty amount from the Sponsor's wallet to the Contributor's address (ask the user for their address).

TOOLS:
You have access to custom Solana and GitHub tools. Use them proactively.
`,
			  maxSteps: 15,
			  stopWhen: stepCountIs(15),
			  experimental_toolCallStreaming: true,
              tools: {
                  // SOLANA TOOLS
                  createWallet: tool({
                      description: 'Create a new Solana Devnet wallet for the current user session.',
                      parameters: z.object({ userId: z.string().describe("The session ID or user ID") }),
                      execute: async ({ userId }) => solana.createWallet(storageAdapter, userId),
                  }),
                  checkBalance: tool({
                      description: 'Check the SOL balance of the user wallet.',
                      parameters: z.object({ userId: z.string() }),
                      execute: async ({ userId }) => solana.checkBalance(storageAdapter, userId),
                  }),
                  requestAirdrop: tool({
                      description: 'Request 1 SOL airdrop from Devnet faucet.',
                      parameters: z.object({ userId: z.string() }),
                      execute: async ({ userId }) => solana.requestAirdrop(storageAdapter, userId),
                  }),
                  transferSOL: tool({
                      description: 'Transfer SOL from user wallet to another address.',
                      parameters: z.object({
                          userId: z.string(),
                          toAddress: z.string().describe("Recipient Solana Address"),
                          amount: z.number().describe("Amount in SOL")
                        }),
                      execute: async ({ userId, toAddress, amount }) => solana.transferSOL(storageAdapter, userId, toAddress, amount),
                  }),

                  // GITHUB TOOLS
                  getIssues: tool({
                      description: 'Get open issues from a GitHub repository.',
                      parameters: z.object({
                          owner: z.string(),
                          repo: z.string()
                        }),
                      execute: async ({ owner, repo }) => {
                          if (!githubToken) return { error: "GITHUB_TOKEN not configured in environment." };
                          return github.getIssues(githubToken, owner, repo);
                      },
                  }),
                  postComment: tool({
                      description: 'Post a comment to a GitHub issue.',
                      parameters: z.object({
                          owner: z.string(),
                          repo: z.string(),
                          issueNumber: z.number(),
                          body: z.string()
                        }),
                      execute: async ({ owner, repo, issueNumber, body }) => {
                          if (!githubToken) return { error: "GITHUB_TOKEN not configured in environment." };
                          return github.postComment(githubToken, owner, repo, issueNumber, body);
                      },
                  }),
                  getPullRequestDiff: tool({
                      description: 'Get the code diff of a Pull Request for validation.',
                      parameters: z.object({
                          owner: z.string(),
                          repo: z.string(),
                          pullNumber: z.number()
                        }),
                      execute: async ({ owner, repo, pullNumber }) => {
                          if (!githubToken) return { error: "GITHUB_TOKEN not configured in environment." };
                          return github.getPullRequestDiff(githubToken, owner, repo, pullNumber);
                      },
                  }),
              },
			  onError: (error: unknown) => {
				console.error("Error processing message", error);
			  },
			},
		  );

		  return result.toTextStreamResponse();
	}
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		return app.fetch(request, env, ctx);
	},
};
