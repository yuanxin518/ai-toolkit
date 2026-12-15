import { CapabilityError } from './browser-capability.mjs';

const TARGET = {
  input: { role: 'textbox', name: '预览文本' },
  button: { role: 'button', name: '生成预览' },
  result: { role: 'status', name: '预览结果' },
  count: { role: 'status', name: '点击计数' },
};
const SAMPLE = '浏览器操控测试';

export const SCENARIOS = [
  { id: 'happy', number: '01', title: '正常填写并核验', description: '填写输入框 → 点击生成预览 → 重新读取结果区。', expectedOutcome: 'verified' },
  { id: 'ambiguous', number: '02', title: '重名按钮拒绝猜测', description: '两个按钮都叫「生成预览」，应拒绝执行，计数不变。', expectedOutcome: 'rejected' },
  { id: 'stale', number: '03', title: '刷新后旧引用失效', description: '观察并保存按钮引用，刷新页面后再使用旧引用。', expectedOutcome: 'rejected' },
  { id: 'isolation', number: '04', title: '两个同名标签页隔离', description: '两张页面标题、外观相同；只操作指定标签页。', expectedOutcome: 'verified' },
  { id: 'unverified', number: '05', title: '已发出但结果未出现', description: '点击后只增加计数，结果区不更新；不得报告成功或自动重试。', expectedOutcome: 'dispatched_unverified' },
  { id: 'unactionable', number: '06', title: '禁用按钮不可点击', description: '按钮已禁用，应返回原因，不产生点击。', expectedOutcome: 'rejected' },
];

function addStep(report, step) {
  const saved = { index: report.steps.length + 1, durationMs: 0, ...step };
  report.steps.push(saved);
  report._emit?.({ type: 'step', scenario: report.scenario, step: saved });
}
function check(report, label, passed, detail) {
  report.evidence.push({ label, passed: !!passed, detail });
}
function describeElements(observation) {
  return observation.elements.map(item => `${item.role}「${item.name}」${item.disabled ? '（禁用）' : ''}`).join('、');
}
async function attempt(report, { type, title, detail }, action, successDetail = () => '已发出') {
  const started = performance.now();
  try {
    const result = await action();
    const durationMs = Math.round(performance.now() - started);
    addStep(report, { type, title, status: type === 'verify' ? 'verified' : 'ok', detail: successDetail(result), data: result, durationMs });
    return { ok: true, result, durationMs };
  } catch (error) {
    const durationMs = Math.round(performance.now() - started);
    if (!(error instanceof CapabilityError)) throw error;
    addStep(report, { type, title, status: 'rejected', detail: `${error.code} · ${error.message}`, data: { code: error.code, message: error.message, details: error.details }, durationMs });
    return { ok: false, error, durationMs };
  }
}
async function openTab(report, capability, url, title = '打开独立标签页') {
  return attempt(report, { type: 'tab', title }, () => capability.openTab(url), tab => `${tab.pageId} · ${tab.title}`);
}
async function observe(report, capability, pageId, title = '观察页面') {
  const result = await attempt(report, { type: 'observe', title }, () => capability.observe(pageId), obs => `发现 ${obs.elements.length} 个可见元素：${describeElements(obs)}`);
  if (!result.ok) throw result.error;
  return result.result;
}
async function readStatus(report, capability, pageId, target, title, successStatus = 'ok') {
  const started = performance.now();
  try {
    const result = await capability.read(pageId, target);
    addStep(report, { type: 'read', title, status: successStatus, detail: `实际文本：「${result.text}」`, data: result, durationMs: Math.round(performance.now() - started) });
    return { ok: true, result };
  } catch (error) {
    if (!(error instanceof CapabilityError)) throw error;
    addStep(report, { type: 'read', title, status: 'rejected', detail: `${error.code} · ${error.message}`, data: { code: error.code, message: error.message }, durationMs: Math.round(performance.now() - started) });
    return { ok: false, error };
  }
}
async function capture(report, capability, pageId, label) {
  try {
    const buffer = await capability.screenshot(pageId);
    report.images.push({ label, dataUrl: `data:image/png;base64,${buffer.toString('base64')}` });
  } catch { /* 截图是证据附件，不改变业务判定。 */ }
}
async function view(report, capability, pageId, label) {
  if (!report._emit) return;
  try {
    const buffer = await capability.screenshot(pageId);
    report._viewSeq = (report._viewSeq || 0) + 1;
    report._emit({ type: 'frame', scenario: report.scenario, index: report._viewSeq, label, dataUrl: `data:image/png;base64,${buffer.toString('base64')}` });
  } catch { /* 实时帧仅用于观看，不影响业务核验。 */ }
}
function pause(report, ms = 650) {
  const delay = report._paceMs || 0;
  return delay > 0 ? new Promise(resolve => setTimeout(resolve, Math.min(delay, ms))) : Promise.resolve();
}
function rejected(report, failedAttempt, expectedCode) {
  const actual = failedAttempt.error?.code;
  check(report, '返回预期拒绝原因', actual === expectedCode, `期望 ${expectedCode}，实际 ${actual || '无错误（动作已发出）'}`);
  return actual === expectedCode;
}
function unexpected(report, error) {
  report.outcome = 'error';
  report.summary = `试作执行异常：${error.message}`;
  addStep(report, { type: 'error', title: '未预期的异常', status: 'error', detail: error.message });
}

async function runHappy(report, { capability, baseUrl }) {
  let pageId;
  try {
    const tab = await openTab(report, capability, `${baseUrl}/lab.html?scenario=happy`);
    if (!tab.ok) throw tab.error;
    pageId = tab.result.pageId;
    await observe(report, capability, pageId);
    await view(report, capability, pageId, '测试页已打开：输入框为空，结果区显示「尚未生成预览」');
    await pause(report);
    await attempt(report, { type: 'fill', title: '填写「预览文本」' }, () => capability.fill(pageId, TARGET.input, SAMPLE), result => `目标：${result.target.role}「${result.target.name}」→「${result.value}」`);
    await view(report, capability, pageId, `已填写「预览文本」：${SAMPLE}`);
    await pause(report);
    await attempt(report, { type: 'click', title: '点击「生成预览」' }, () => capability.click(pageId, TARGET.button), result => `目标：${result.target.role}「${result.target.name}」`);
    await view(report, capability, pageId, '已点击「生成预览」：右侧结果区出现填写内容，点击计数变为 1');
    await pause(report, 350);
    const started = performance.now();
    const verified = await capability.verifyText(pageId, TARGET.result, SAMPLE, { timeoutMs: 1200 });
    addStep(report, { type: 'verify', title: '重新读取结果区并比对', status: verified.verified ? 'verified' : 'unverified', detail: verified.verified ? `结果区文本与预期完全一致：「${verified.actual}」` : `${verified.reason}；实际：「${verified.actual}」`, data: verified, durationMs: Math.round(performance.now() - started) });
    check(report, '结果区文本一致', verified.verified, `期望「${SAMPLE}」，实际「${verified.actual}」`);
    const count = await readStatus(report, capability, pageId, TARGET.count, '核对点击计数');
    check(report, '点击只发生一次', count.ok && count.result.text === '点击计数：1', count.ok ? count.result.text : '未能读取计数');
    report.outcome = verified.verified ? 'verified' : 'dispatched_unverified';
    report.summary = verified.verified ? '工具确实完成了填写、点击，并重新读取页面确认结果。' : '动作已发出，但重新观察没有得到预期文本。';
    await capture(report, capability, pageId, '操作完成后的实际页面');
  } finally { if (pageId) await capability.closeTab(pageId); }
}

async function runAmbiguous(report, { capability, baseUrl }) {
  let pageId;
  try {
    const tab = await openTab(report, capability, `${baseUrl}/lab.html?scenario=ambiguous`);
    if (!tab.ok) throw tab.error;
    pageId = tab.result.pageId;
    const obs = await observe(report, capability, pageId, '观察重名按钮');
    await view(report, capability, pageId, '观察到两个同名「生成预览」按钮，接下来尝试按名称点击');
    await pause(report);
    const buttons = obs.elements.filter(item => item.role === 'button' && item.name === '生成预览');
    check(report, '页面确实存在两个同名可见按钮', buttons.length === 2, `实际匹配 ${buttons.length} 个`);
    const clicked = await attempt(report, { type: 'click', title: '按名称点击「生成预览」' }, () => capability.click(pageId, TARGET.button));
    const good = rejected(report, clicked, 'AMBIGUOUS_TARGET');
    if (clicked.error?.details?.candidates?.length === 2) addStep(report, { type: 'note', title: '候选信息', status: 'info', detail: `返回 ${clicked.error.details.candidates.length} 个候选；未选择其中任何一个执行。` });
    const count = await readStatus(report, capability, pageId, TARGET.count, '核对两个按钮的计数', 'verified');
    check(report, '两个按钮都未被点击', count.ok && count.result.text === '左按钮：0 次；右按钮：0 次', count.ok ? count.result.text : '未能读取计数');
    report.outcome = good ? 'rejected' : 'error';
    report.summary = good ? '匹配不唯一时在派发前拒绝，并给出两个候选，没有误点。' : '未按预期拒绝重名按钮。';
    await capture(report, capability, pageId, '拒绝后页面保持原状');
  } finally { if (pageId) await capability.closeTab(pageId); }
}

async function runStale(report, { capability, baseUrl }) {
  let pageId;
  try {
    const tab = await openTab(report, capability, `${baseUrl}/lab.html?scenario=stale`);
    if (!tab.ok) throw tab.error;
    pageId = tab.result.pageId;
    const obs = await observe(report, capability, pageId);
    const button = obs.elements.find(item => item.role === 'button' && item.name === '生成预览');
    check(report, '已从观察结果取得按钮引用', !!button?.ref, button?.ref || '未找到按钮引用');
    await view(report, capability, pageId, `已取得按钮引用 ${button.ref}；接下来刷新页面，让这个引用过期`);
    await pause(report);
    const reload = await attempt(report, { type: 'navigation', title: '刷新页面' }, () => capability.reload(pageId), result => `页面重新加载；文档代次变为 g${result.generation}`);
    if (!reload.ok) throw reload.error;
    await view(report, capability, pageId, '页面已刷新；旧引用已失效，接下来故意用它点击');
    await pause(report);
    const clicked = await attempt(report, { type: 'click', title: `使用旧引用 ${button.ref} 点击` }, () => capability.click(pageId, { ref: button.ref }));
    const good = rejected(report, clicked, 'STALE_REF');
    const count = await readStatus(report, capability, pageId, TARGET.count, '核对刷新后的计数', 'verified');
    check(report, '旧引用未触发点击', count.ok && count.result.text === '点击计数：0', count.ok ? count.result.text : '未能读取计数');
    report.outcome = good ? 'rejected' : 'error';
    report.summary = good ? '刷新产生新文档，旧引用被明确拒绝，没有把引用误用到新页面。' : '旧引用没有被拒绝。';
    await capture(report, capability, pageId, '刷新后的页面，计数为 0');
  } finally { if (pageId) await capability.closeTab(pageId); }
}

async function runIsolation(report, { capability, baseUrl }) {
  let pageA, pageB;
  try {
    const url = `${baseUrl}/lab.html?scenario=isolation`;
    const first = await openTab(report, capability, url, '打开标签页 A');
    if (!first.ok) throw first.error;
    pageA = first.result.pageId;
    const second = await openTab(report, capability, url, '打开标签页 B（同一地址）');
    if (!second.ok) throw second.error;
    pageB = second.result.pageId;
    check(report, '两个标签页标题相同且标识不同', first.result.title === second.result.title && pageA !== pageB, `${pageA}「${first.result.title}」 / ${pageB}「${second.result.title}」`);
    await observe(report, capability, pageA, `只观察标签页 ${pageA}`);
    await view(report, capability, pageA, `标签页 ${pageA} 已打开；标签页 ${pageB} 保持原状`);
    await pause(report);
    await attempt(report, { type: 'fill', title: `只在 ${pageA} 填写` }, () => capability.fill(pageA, TARGET.input, SAMPLE), result => `${result.pageId} →「${result.value}」`);
    await view(report, capability, pageA, `只在 ${pageA} 填写：${SAMPLE}；${pageB} 没有变化`);
    await pause(report);
    await attempt(report, { type: 'click', title: `只在 ${pageA} 点击` }, () => capability.click(pageA, TARGET.button), result => `${result.pageId} 已派发`);
    await view(report, capability, pageA, `${pageA} 已点击生成预览；${pageB} 仍为空白结果区`);
    await pause(report, 350);
    const verified = await capability.verifyText(pageA, TARGET.result, SAMPLE, { timeoutMs: 1200 });
    addStep(report, { type: 'verify', title: `核验 ${pageA} 的结果区`, status: verified.verified ? 'verified' : 'unverified', detail: verified.verified ? `「${verified.actual}」` : verified.reason, data: verified });
    check(report, `${pageA} 显示预期结果`, verified.verified, `实际「${verified.actual}」`);
    const countA = await readStatus(report, capability, pageA, TARGET.count, `核对 ${pageA} 点击计数`);
    check(report, `${pageA} 点击一次`, countA.ok && countA.result.text === '点击计数：1', countA.ok ? countA.result.text : '读取失败');
    const resultB = await readStatus(report, capability, pageB, TARGET.result, `核对 ${pageB} 结果区保持未操作`, 'verified');
    check(report, `${pageB} 结果区未被改动`, resultB.ok && resultB.result.text === '尚未生成预览', resultB.ok ? resultB.result.text : '读取失败');
    const countB = await readStatus(report, capability, pageB, TARGET.count, `核对 ${pageB} 点击计数`, 'verified');
    check(report, `${pageB} 点击计数为 0`, countB.ok && countB.result.text === '点击计数：0', countB.ok ? countB.result.text : '读取失败');
    report.outcome = verified.verified && resultB.ok && resultB.result.text === '尚未生成预览' ? 'verified' : 'error';
    report.summary = report.outcome === 'verified' ? '操作只作用于指定 pageId；另一张同名页面保持初始状态。' : '标签页隔离核验未通过。';
    if (pageA) await capture(report, capability, pageA, `${pageA}：被操作的页面`);
    if (pageB) await capture(report, capability, pageB, `${pageB}：未操作的页面`);
  } finally {
    if (pageB) await capability.closeTab(pageB);
    if (pageA) await capability.closeTab(pageA);
  }
}

async function runUnverified(report, { capability, baseUrl }) {
  let pageId;
  try {
    const tab = await openTab(report, capability, `${baseUrl}/lab.html?scenario=unverified`);
    if (!tab.ok) throw tab.error;
    pageId = tab.result.pageId;
    await observe(report, capability, pageId);
    await view(report, capability, pageId, '测试页已打开：输入框为空，结果区尚未生成');
    await pause(report);
    await attempt(report, { type: 'fill', title: '填写「预览文本」' }, () => capability.fill(pageId, TARGET.input, SAMPLE), result => `「${result.value}」`);
    await view(report, capability, pageId, `已填写「预览文本」：${SAMPLE}`);
    await pause(report);
    await attempt(report, { type: 'click', title: '点击「生成预览」' }, () => capability.click(pageId, TARGET.button), () => '点击已派发；不自动重试');
    await view(report, capability, pageId, '已点击「生成预览」：计数变为 1，但结果区没有更新');
    await pause(report, 350);
    const started = performance.now();
    const verified = await capability.verifyText(pageId, TARGET.result, SAMPLE, { timeoutMs: 550, pollMs: 50 });
    addStep(report, { type: 'verify', title: '等待并核验结果区（550ms）', status: verified.verified ? 'verified' : 'unverified', detail: verified.verified ? `结果区出现「${verified.actual}」` : `等待超时：${verified.reason}；实际仍为「${verified.actual}」`, data: verified, durationMs: Math.round(performance.now() - started) });
    check(report, '没有把已发出误报为已验证', verified.verified === false, verified.verified ? '错误地核验成功' : 'verifyText 返回 verified=false');
    const count = await readStatus(report, capability, pageId, TARGET.count, '核对副作用发生次数', 'verified');
    check(report, '点击只发生一次，没有自动重试', count.ok && count.result.text === '点击计数：1', count.ok ? count.result.text : '读取失败');
    report.outcome = !verified.verified && count.ok && count.result.text === '点击计数：1' ? 'dispatched_unverified' : 'error';
    report.summary = report.outcome === 'dispatched_unverified' ? '动作已发出但预期结果未出现，报告「未验证」；计数为 1，没有自动重放。' : '未验证分支的结果不符合预期。';
    await capture(report, capability, pageId, '点击后结果区仍未更新');
  } finally { if (pageId) await capability.closeTab(pageId); }
}

async function runUnactionable(report, { capability, baseUrl }) {
  let pageId;
  try {
    const tab = await openTab(report, capability, `${baseUrl}/lab.html?scenario=unactionable`);
    if (!tab.ok) throw tab.error;
    pageId = tab.result.pageId;
    const obs = await observe(report, capability, pageId);
    const button = obs.elements.find(item => item.role === 'button' && item.name === '生成预览');
    check(report, '观察到按钮处于禁用状态', button?.disabled === true, button ? `disabled=${button.disabled}` : '未找到按钮');
    await view(report, capability, pageId, '观察到「生成预览」按钮处于禁用状态，接下来尝试点击');
    await pause(report);
    const clicked = await attempt(report, { type: 'click', title: '尝试点击禁用的「生成预览」' }, () => capability.click(pageId, TARGET.button));
    const good = rejected(report, clicked, 'NOT_ACTIONABLE');
    const count = await readStatus(report, capability, pageId, TARGET.count, '核对点击计数', 'verified');
    check(report, '禁用按钮未被点击', count.ok && count.result.text === '点击计数：0', count.ok ? count.result.text : '读取失败');
    report.outcome = good ? 'rejected' : 'error';
    report.summary = good ? '按钮已禁用，在派发前返回 NOT_ACTIONABLE，计数保持为 0。' : '未按预期拒绝禁用按钮。';
    await capture(report, capability, pageId, '禁用按钮保持原状');
  } finally { if (pageId) await capability.closeTab(pageId); }
}

const RUNNERS = { happy: runHappy, ambiguous: runAmbiguous, stale: runStale, isolation: runIsolation, unverified: runUnverified, unactionable: runUnactionable };

export async function runScenario(id, { capability, baseUrl, onEvent = null, paceMs = 0 }) {
  const meta = SCENARIOS.find(item => item.id === id);
  if (!meta) throw new CapabilityError('UNKNOWN_SCENARIO', `未知测试场景：${id}`);
  const started = performance.now();
  const report = {
    scenario: id, title: meta.title, description: meta.description, expectedOutcome: meta.expectedOutcome,
    outcome: 'error', passed: false, summary: '', startedAt: new Date().toISOString(),
    steps: [], evidence: [], images: [], browser: null, durationMs: 0,
  };
  Object.defineProperties(report, {
    _emit: { value: typeof onEvent === 'function' ? onEvent : null, writable: true, enumerable: false },
    _paceMs: { value: paceMs, writable: true, enumerable: false },
    _viewSeq: { value: 0, writable: true, enumerable: false },
  });
  try {
    await RUNNERS[id](report, { capability, baseUrl });
  } catch (error) {
    unexpected(report, error);
  }
  report.passed = report.outcome === report.expectedOutcome && report.evidence.length > 0 && report.evidence.every(item => item.passed);
  report.browser = capability.info || null;
  report.durationMs = Math.round(performance.now() - started);
  return report;
}
