import type { AgentCommand, AgentOptions } from './agents.ts';
import type { Api } from './api.ts';
import type { Config } from './config.ts';
import type { PullRequest } from './github.ts';
import type { Log } from './log.ts';
import type { Store } from './state.ts';

export interface Deps {
  config: Config;
  api: Api;
  store: Store;
  log: Log;
  signal: AbortSignal;
  command: (prompt: string, options?: AgentOptions) => AgentCommand;
  reviewCommand: (message: string) => AgentCommand;
  openPullRequest: (repo: string, pr: PullRequest) => Promise<string>;
}
