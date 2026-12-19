import { workspaceTools } from './workspaces';
import { contentTools } from './content';
import { eventTools } from './events';
import type { Tools } from './core-dispatch';
export const tools:Tools = { ...workspaceTools, ...contentTools, ...eventTools };
