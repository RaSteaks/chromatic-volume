import './style.css';
import './topics.css';
import './presentation.css';
import { button, el } from './dom';
import { requestedFigure } from './shell';

const root = document.querySelector<HTMLDivElement>('#app')!;
const path = location.pathname.replace(/\/+$/, '') || '/';
const preview = path === '/preview' || path === '/preview/index.html';

function showFailure() {
  document.title = '页面加载失败 · Chromatic Volume';
  root.replaceChildren(
    el(
      'main',
      { class: 'startup startup-error', role: 'alert' },
      el('img', {
        src: '/cover.png',
        width: 1600,
        height: 1000,
        alt: 'ACEScg 与 Rec.709 监看信号对比',
      }),
      el('h1', {}, preview ? '动态预览暂不可用' : '页面未能加载'),
      el('p', {}, '请检查网络或浏览器的 Canvas 支持，然后重试。'),
      el(
        'div',
        { class: 'startup-actions' },
        button('重新加载', () => location.reload()),
        el(
          'a',
          { href: '/', target: '_blank', rel: 'noopener', class: 'button' },
          '在新窗口打开',
        ),
      ),
    ),
  );
}

if (path === '/' || preview) {
  // Bound module loading so an interrupted connection cannot leave an endless loading state.
  let timedOut = false;
  const timeout = window.setTimeout(() => {
    timedOut = true;
    showFailure();
  }, 12000);
  try {
    if (preview) {
      const { mountPreviewPage } = await import('./preview');
      if (!timedOut) mountPreviewPage(root);
    } else {
      const params = new URLSearchParams(location.search);
      // A shared workbench state (`?state=`) always opens the workbench.
      const figure = params.has('state') ? null : requestedFigure(params);
      if (figure && figure.module !== 'volume') {
        // Only the shell and the requested figure's module block first paint.
        const { loadFigures, mountFigures } = await import('./figures/page');
        const defs = await loadFigures(figure.module);
        if (!timedOut) mountFigures(figure.stage, figure.id, defs);
      } else {
        const { mountLab } = await import('./main');
        const pipeline = params.get('pipe');
        if (figure && pipeline) {
          // Links from the production workflow carry a validated profile.
          // A shared 3D state always owns its settings, including old Looks.
          const { volumeDefaults } = await import('./science/pipeline');
          if (!timedOut) mountLab(figure.id, volumeDefaults(pipeline));
        } else if (!timedOut) mountLab(figure?.id ?? null);
      }
    }
  } catch {
    showFailure();
  } finally {
    window.clearTimeout(timeout);
  }
} else {
  document.title = '页面未找到 · Chromatic Volume';
  root.replaceChildren(
    el(
      'main',
      { class: 'not-found' },
      el('h1', {}, '页面未找到'),
      el('a', { href: '/', class: 'button primary' }, '返回首页'),
    ),
  );
}
