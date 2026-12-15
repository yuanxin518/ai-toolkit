import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
let playwright;
try {
  playwright = require('playwright-core');
} catch {
  // 试作阶段复用库内已有的驱动，不复制依赖。
  playwright = require(path.resolve(here, '../../../../资产/原子能力/agent基座/内容/node_modules/playwright-core'));
}
const { chromium } = playwright;

const DEFAULT_CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const SELECTOR = 'button,input,textarea,select,a[href],[role="button"],[role="status"],[role="alert"],output';

export class CapabilityError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = 'CapabilityError';
    this.code = code;
    this.details = details;
  }
}

/**
 * 浏览器操控原子能力的首版试作。
 * 宿主启动独立 Chrome；上层只提交结构化目标，不接触 DOM 或原始 CDP。
 */
export class ChromeCapability {
  constructor({ executablePath = process.env.CHROME_PATH || DEFAULT_CHROME, headless = true, actionTimeoutMs = 2500, verifyTimeoutMs = 1200 } = {}) {
    this.executablePath = executablePath;
    this.headless = headless;
    this.actionTimeoutMs = actionTimeoutMs;
    this.verifyTimeoutMs = verifyTimeoutMs;
    this.tabs = new Map();
    this.nextTab = 0;
    this.context = null;
    this.profileDir = null;
  }

  async launch() {
    if (this.context) {
      let connected = false;
      try { connected = !!this.context.browser()?.isConnected(); } catch { connected = false; }
      if (connected) return this.info;
      // 用户可能关闭了可见 Chrome 窗口；丢弃失效上下文后重新启动。
      await this._discardContext();
    }
    this.profileDir = await mkdtemp(path.join(tmpdir(), 'chrome-capability-demo-'));
    try {
      this.context = await chromium.launchPersistentContext(this.profileDir, {
        executablePath: this.executablePath,
        headless: this.headless,
        viewport: { width: 1120, height: 640 },
        locale: 'zh-CN',
      });
    } catch (error) {
      await rm(this.profileDir, { recursive: true, force: true }).catch(() => {});
      this.profileDir = null;
      throw new CapabilityError('CHROME_LAUNCH_FAILED', `无法启动 Chrome：${error.message.split('\n')[0]}`);
    }
    this.info = {
      engine: 'Playwright',
      protocol: 'Chrome DevTools Protocol',
      browserVersion: this.context.browser()?.version() || 'unknown',
      headless: this.headless,
      isolatedProfile: true,
    };
    return this.info;
  }

  async _discardContext() {
    const old = this.context;
    this.context = null;
    this.info = null;
    this.tabs.clear();
    if (old) { try { await old.close(); } catch { /* 上下文已经关闭。 */ } }
    if (this.profileDir) await rm(this.profileDir, { recursive: true, force: true }).catch(() => {});
    this.profileDir = null;
  }

  async openTab(url) {
    await this.launch();
    let parsed;
    try { parsed = new URL(url); } catch { throw new CapabilityError('INVALID_URL', '打开标签页需要完整的 HTTP(S) 地址。'); }
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new CapabilityError('INVALID_URL', '只允许打开 HTTP(S) 页面。');
    let page;
    try {
      page = await this.context.newPage();
    } catch (error) {
      // 窗口可能在启动与新建标签页之间被关闭：仅重建一次，不重放任何业务动作。
      if (!/closed|Target page|browser has been closed/i.test(error.message)) throw new CapabilityError('TAB_OPEN_FAILED', `无法新建标签页：${error.message.split('\n')[0]}`);
      await this._discardContext();
      await this.launch();
      try { page = await this.context.newPage(); }
      catch (retryError) { throw new CapabilityError('TAB_OPEN_FAILED', `无法新建标签页：${retryError.message.split('\n')[0]}`); }
    }
    const pageId = `tab-${++this.nextTab}`;
    const state = { id: pageId, page, generation: 0, refs: new Map() };
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) state.generation += 1; });
    page.on('close', () => this.tabs.delete(pageId));
    this.tabs.set(pageId, state);
    try {
      await page.goto(parsed.href, { waitUntil: 'domcontentloaded', timeout: 6000 });
    } catch (error) {
      await page.close().catch(() => {});
      throw new CapabilityError('NAVIGATION_FAILED', `打开页面失败：${error.message.split('\n')[0]}`);
    }
    return { pageId, title: await page.title(), url: page.url() };
  }

  _state(pageId) {
    const state = this.tabs.get(pageId);
    if (!state) throw new CapabilityError('TAB_NOT_FOUND', `找不到标签页 ${pageId}，请重新打开或选择标签页。`);
    if (state.page.isClosed()) { this.tabs.delete(pageId); throw new CapabilityError('TAB_CLOSED', `标签页 ${pageId} 已关闭。`); }
    return state;
  }

  async _scan(page) {
    return page.evaluate(({ selector }) => {
      const norm = value => String(value ?? '').replace(/\s+/g, ' ').trim();
      const visible = el => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
      };
      const labelOf = el => {
        const labelledby = el.getAttribute('aria-labelledby');
        if (labelledby) {
          const text = labelledby.split(/\s+/).map(id => document.getElementById(id)?.innerText || '').join(' ');
          if (norm(text)) return norm(text);
        }
        if (el.getAttribute('aria-label')) return norm(el.getAttribute('aria-label'));
        if (el.labels && el.labels.length) return norm([...el.labels].map(label => label.innerText).join(' '));
        if (el.placeholder) return norm(el.placeholder);
        return norm(el.innerText || el.value || el.getAttribute('title') || '');
      };
      const controls = [];
      [...document.querySelectorAll(selector)].forEach((el, index) => {
        if (!visible(el)) return;
        const tag = el.tagName.toLowerCase();
        let role;
        if (tag === 'button') role = 'button';
        else if (tag === 'input') {
          const type = (el.type || 'text').toLowerCase();
          if (['button', 'submit', 'reset'].includes(type)) role = 'button';
          else if (['text', 'search', 'email', 'url', 'tel', 'password', 'number'].includes(type)) role = 'textbox';
          else return;
        } else if (tag === 'textarea') role = 'textbox';
        else if (tag === 'select') role = 'combobox';
        else if (tag === 'a') role = 'link';
        else if (tag === 'output') role = 'status';
        else role = el.getAttribute('role');
        if (!['button', 'textbox', 'combobox', 'link', 'status', 'alert'].includes(role)) return;
        const descriptor = {
          role,
          name: labelOf(el),
          tag,
          disabled: !!el.disabled || el.getAttribute('aria-disabled') === 'true',
          _index: index,
        };
        if (role === 'status' || role === 'alert') descriptor.text = norm(el.innerText || el.textContent || '');
        if (role === 'textbox') {
          const type = (el.type || 'text').toLowerCase();
          descriptor.sensitive = type === 'password';
          descriptor.value = descriptor.sensitive ? '[已隐藏]' : String(el.value ?? '');
        }
        controls.push(descriptor);
      });
      return { title: document.title, url: location.href, controls };
    }, { selector: SELECTOR });
  }

  async observe(pageId) {
    const state = this._state(pageId);
    let scan;
    try { scan = await this._scan(state.page); }
    catch (error) { throw new CapabilityError('PAGE_CHANGING', `页面正在变化，暂时无法观察：${error.message.split('\n')[0]}`); }
    const handles = await state.page.$$(SELECTOR);
    const refs = new Map();
    const elements = scan.controls.map((raw, i) => {
      const { _index, ...descriptor } = raw;
      const ref = `g${state.generation}-e${i + 1}`;
      refs.set(ref, { handle: handles[_index], generation: state.generation, descriptor });
      return { ref, ...descriptor };
    });
    state.refs = refs;
    return { pageId, title: scan.title, url: scan.url, generation: state.generation, elements };
  }

  async _resolveTarget(state, target) {
    if (!target || typeof target !== 'object') throw new CapabilityError('INVALID_TARGET', '目标必须是元素引用或 { role, name }。');
    if (typeof target.ref === 'string') {
      const entry = state.refs.get(target.ref);
      if (!entry) {
        const generation = /^g(\d+)-/.exec(target.ref)?.[1];
        if (generation !== undefined && Number(generation) !== state.generation) throw new CapabilityError('STALE_REF', '页面已经刷新或导航，旧元素引用已失效，请重新观察。');
        throw new CapabilityError('REF_EXPIRED', '该元素引用不属于最近一次观察，请重新观察。');
      }
      if (entry.generation !== state.generation) throw new CapabilityError('STALE_REF', '页面已经刷新或导航，旧元素引用已失效，请重新观察。');
      let connected = false;
      try { connected = await entry.handle.evaluate(el => el.isConnected && el.ownerDocument === document); } catch { connected = false; }
      if (!connected) throw new CapabilityError('STALE_REF', '元素已被页面移除或替换，旧引用已失效，请重新观察。');
      return { handle: entry.handle, descriptor: entry.descriptor, ref: target.ref };
    }
    if (typeof target.role === 'string' && typeof target.name === 'string') {
      const scan = await this._scan(state.page);
      const matches = scan.controls.filter(item => item.role === target.role && item.name === target.name);
      if (!matches.length) throw new CapabilityError('NOT_FOUND', `找不到角色为 ${target.role}、名称为「${target.name}」的可见元素。`);
      if (matches.length > 1) {
        throw new CapabilityError('AMBIGUOUS_TARGET', `「${target.name}」匹配到 ${matches.length} 个元素，未执行动作；请缩小目标范围。`, {
          candidates: matches.map(({ role, name, tag, disabled }) => ({ role, name, tag, disabled })),
        });
      }
      const handles = await state.page.$$(SELECTOR);
      return { handle: handles[matches[0]._index], descriptor: matches[0], ref: null };
    }
    throw new CapabilityError('INVALID_TARGET', '目标必须提供 ref，或同时提供 role 和 name。');
  }

  async _preflight(handle, { editable = false } = {}) {
    const facts = await handle.evaluate((el, { editable }) => {
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const visible = rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
      const disabled = !!el.disabled || el.getAttribute('aria-disabled') === 'true';
      let covered = false;
      if (visible && !disabled) {
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        covered = !(hit && (hit === el || el.contains(hit)));
      }
      const editableNow = !el.disabled && !el.readOnly && (el.tagName === 'TEXTAREA' || el.isContentEditable || 'value' in el);
      return { visible, disabled, covered, editable: editableNow };
    }, { editable });
    if (!facts.visible) throw new CapabilityError('NOT_ACTIONABLE', '元素不可见，未执行动作。');
    if (facts.disabled) throw new CapabilityError('NOT_ACTIONABLE', '元素已禁用，未执行动作。');
    if (facts.covered) throw new CapabilityError('NOT_ACTIONABLE', '元素被其他内容遮挡，未执行动作。');
    if (editable && !facts.editable) throw new CapabilityError('NOT_ACTIONABLE', '元素当前不可编辑，未执行动作。');
  }

  async fill(pageId, target, value) {
    const state = this._state(pageId);
    if (typeof value !== 'string') throw new CapabilityError('INVALID_ARGUMENT', '填写内容必须是文本。');
    const { handle, descriptor, ref } = await this._resolveTarget(state, target);
    if (descriptor.role !== 'textbox') throw new CapabilityError('INVALID_TARGET', 'fill 只接受 textbox 元素。');
    await this._preflight(handle, { editable: true });
    try { await handle.fill(value, { timeout: this.actionTimeoutMs }); }
    catch (error) { throw new CapabilityError('ACTION_FAILED', `填写未完成：${error.message.split('\n')[0]}`); }
    return { ok: true, action: 'fill', pageId, status: 'dispatched', target: { role: descriptor.role, name: descriptor.name, ...(ref ? { ref } : {}) }, value: descriptor.sensitive ? '[已隐藏]' : value };
  }

  async click(pageId, target) {
    const state = this._state(pageId);
    const { handle, descriptor, ref } = await this._resolveTarget(state, target);
    if (!['button', 'link'].includes(descriptor.role)) throw new CapabilityError('INVALID_TARGET', 'click 只接受 button 或 link 元素。');
    await this._preflight(handle);
    try { await handle.click({ timeout: this.actionTimeoutMs }); }
    catch (error) { throw new CapabilityError('ACTION_FAILED', `点击未完成，结果未知：${error.message.split('\n')[0]}`); }
    return { ok: true, action: 'click', pageId, status: 'dispatched', target: { role: descriptor.role, name: descriptor.name, ...(ref ? { ref } : {}) } };
  }

  async read(pageId, target) {
    const state = this._state(pageId);
    const { handle, descriptor } = await this._resolveTarget(state, target);
    const text = await handle.evaluate(el => {
      const tag = el.tagName.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return el.type === 'password' ? '[已隐藏]' : String(el.value ?? '');
      return String(el.innerText ?? el.textContent ?? '').trim();
    });
    return { pageId, role: descriptor.role, name: descriptor.name, text };
  }

  async verifyText(pageId, target, expected, { timeoutMs = this.verifyTimeoutMs, pollMs = 50 } = {}) {
    const deadline = Date.now() + timeoutMs;
    let actual = '';
    let lastError = null;
    while (true) {
      try {
        const result = await this.read(pageId, target);
        actual = result.text;
        lastError = null;
        if (actual === expected) return { verified: true, actual, expected };
      } catch (error) {
        lastError = error;
        if (!['NOT_FOUND', 'PAGE_CHANGING'].includes(error.code)) throw error;
      }
      if (Date.now() >= deadline) break;
      await new Promise(resolve => setTimeout(resolve, pollMs));
    }
    return { verified: false, actual, expected, reason: lastError?.message || '结果文本与预期不一致' };
  }

  async reload(pageId) {
    const state = this._state(pageId);
    try { await state.page.reload({ waitUntil: 'domcontentloaded', timeout: 5000 }); }
    catch (error) { throw new CapabilityError('NAVIGATION_FAILED', `刷新失败：${error.message.split('\n')[0]}`); }
    return { pageId, title: await state.page.title(), url: state.page.url(), generation: state.generation };
  }

  async screenshot(pageId) {
    const state = this._state(pageId);
    return state.page.screenshot({ type: 'png' });
  }

  async closeTab(pageId) {
    const state = this.tabs.get(pageId);
    if (state && !state.page.isClosed()) await state.page.close().catch(() => {});
    this.tabs.delete(pageId);
  }

  async close() {
    for (const pageId of [...this.tabs.keys()]) await this.closeTab(pageId);
    await this._discardContext();
  }
}
