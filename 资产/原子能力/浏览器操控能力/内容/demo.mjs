import { ChromeCapability } from './browser-capability.mjs';
import { SCENARIOS, runScenario } from './scenarios.mjs';
import { startDemoServer } from './server.mjs';

const cap = new ChromeCapability({ headless: process.env.HEADLESS === '0' ? false : true });
const demo = await startDemoServer({ port: 0, capability: cap });
const { baseUrl } = demo;
let passed = 0;
try {
  for (const scenario of SCENARIOS) {
    const report = await runScenario(scenario.id, { capability: cap, baseUrl });
    console.log(`${report.passed ? '✓' : '✗'} ${scenario.number} ${scenario.title} → ${report.outcome} · ${report.durationMs} ms`);
    for (const evidence of report.evidence) console.log(`   ${evidence.passed ? '✓' : '✗'} ${evidence.label}：${evidence.detail}`);
    if (!report.passed) console.log(`   ${report.summary}`);
    if (report.passed) passed += 1;
  }
  console.log(`\n结果：${passed}/${SCENARIOS.length} 项符合预期。`);
} finally { await demo.close(); }
if (passed !== SCENARIOS.length) process.exitCode = 1;
