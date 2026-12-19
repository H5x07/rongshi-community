import 'dotenv/config';
import { setTimeout as sleep } from 'node:timers/promises';
import { processEvents } from '../lib/agents/event-worker';

async function main() {
  const watch=process.argv.includes('--watch');
  let stop=false;
  for (const signal of ['SIGINT','SIGTERM'] as const) process.once(signal,()=>{stop=true;});
  do {
    const count=await processEvents();
    if (count || !watch) console.log(`agent events processed: ${count}`);
    if (watch && !stop && count<50) await sleep(2000);
  } while (watch && !stop);
}
main().catch(()=>{console.error('事件 worker 失败，请检查数据库迁移和配置'); process.exitCode=1;});
