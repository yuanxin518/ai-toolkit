// 在仓库内同步样式。交付的 ui.css 可离线独立使用，不在运行时跨目录加载。
import {readFileSync as read,writeFileSync as write} from 'node:fs';
const path=n=>new URL(n,import.meta.url);
const source=read(path('../../../原子能力/agent基座/内容/ui.css'),'utf8');
write(path('ui.css'),source+'\n/* 原生控件与业务插槽适配 */\n'+read(path('controls.css'),'utf8'));
