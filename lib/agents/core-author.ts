import { AsyncLocalStorage } from 'node:async_hooks';
// Keep attribution tied to this invocation, including asynchronous tools.
export const agentAuthor = new AsyncLocalStorage<number>();
