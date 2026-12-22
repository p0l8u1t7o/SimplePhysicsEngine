// 快速檢查：machine.json 裡的動作和重新規劃的結果相同（改了設備位置卻忘了重跑 plan-machine.mjs 會在這裡擋下）
process.argv.push('--check');
await import('./plan-machine.mjs');
