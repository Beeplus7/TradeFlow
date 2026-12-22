#!/usr/bin/env node
/**
 * Import Downloads HTML prototypes → public/artifacts (+ design/) with TradeFlow branding.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const downloads = process.env.HOME
  ? join(process.env.HOME, 'Downloads')
  : join(root, '..', 'Downloads');

const PAIRS = [
  {
    from: join(downloads, 'tradeflow-8-marketing-pages.html'),
    public: join(root, 'public/artifacts/tradeflow-8-marketing-pages.html'),
    design: join(root, 'design/Tradeflow-8-Marketing-Pages.html'),
  },
  {
    from: join(downloads, 'Tradeflow-Dashboard-Plug-Play (1).html'),
    public: join(root, 'public/artifacts/tradeflow-dashboard-plug-play.html'),
    design: join(root, 'design/tradeflow-dashboard-plug-play.html'),
  },
];

const REPLACEMENTS = [
  [/Visaguideos Os/g, 'TradeFlow Trader'],
  [/Visaguideos/g, 'TradeFlow'],
  [/Visaguide/g, 'TradeFlow'],
  [/Founder story TradeFlow Trader/g, 'Founder story TradeFlow OS'],
];

function brand(html) {
  let out = html;
  for (const [re, to] of REPLACEMENTS) {
    out = out.replace(re, to);
  }
  return out;
}

function ensureCtaWire(html) {
  if (html.includes('id="tradflow-cta-wire"')) return html;
  const block = `
<script id="tradflow-cta-wire">
(function () {
  var LOGIN = '/app/login';
  var RE = /start\\s*(a\\s*)?£?50\\s*journey|start\\s+your\\s+journey|enter\\s+os|sign\\s*in|log\\s*in|member\\s+login/i;
  function go(e) {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    var w = window.top || window;
    w.location.href = LOGIN;
  }
  function wire(root) {
    (root || document).querySelectorAll('button,a,[role="button"]').forEach(function (el) {
      if (el.dataset && el.dataset.tradflowLogin === '1') return;
      var t = (el.textContent || '').replace(/\\s+/g, ' ').trim();
      if (!RE.test(t)) return;
      el.dataset.tradflowLogin = '1';
      el.addEventListener('click', go, true);
    });
  }
  function boot() {
    var root = document.getElementById('root');
    if (!root) return;
    wire(root);
    new MutationObserver(function () { wire(root); }).observe(root, {
      childList: true,
      subtree: true,
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
</script>
`;
  return html.replace('</body>', `${block}\n</body>`);
}

function ensureGotoWire(html) {
  if (html.includes('id="tradflow-marketing-goto-wire"')) return html;
  const block = `
<script id="tradflow-marketing-goto-wire">
(function () {
  var LABELS = {
    '/': 'Hero',
    '/how-it-works': 'How It Works',
    '/pricing': 'Pricing',
    '/commonwealth': 'Commonwealth',
    '/about': 'About',
    '/manifesto': 'Manifesto',
    '/legal': 'Legal',
    '/assessment-demo': 'Assessment Demo',
  };
  function clickLabel(label) {
    var root = document.getElementById('root');
    if (!root) return false;
    var buttons = root.querySelectorAll('button');
    for (var i = 0; i < buttons.length; i++) {
      var t = (buttons[i].textContent || '').replace(/\\s+/g, ' ').trim();
      if (t === label) {
        buttons[i].click();
        return true;
      }
    }
    return false;
  }
  function goto(path) {
    var label = LABELS[path] || LABELS['/'];
    if (clickLabel(label)) return;
    var tries = 0;
    var iv = setInterval(function () {
      tries++;
      if (clickLabel(label) || tries > 48) clearInterval(iv);
    }, 200);
  }
  window.addEventListener('message', function (ev) {
    if (ev.origin !== window.location.origin) return;
    if (ev.data && ev.data.type === 'tradeflow_marketing_goto' && ev.data.path) {
      goto(String(ev.data.path));
    }
  });
  function signalReady() {
    try {
      window.parent.postMessage({ type: 'tradeflow_marketing_ready' }, window.location.origin);
    } catch (_) { /* ignore */ }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', signalReady);
  } else {
    signalReady();
  }
})();
</script>
`;
  return html.replace('</body>', `${block}\n</body>`);
}

for (const { from, public: pub, design } of PAIRS) {
  let src;
  try {
    src = readFileSync(from, 'utf8');
    console.log('read', from);
  } catch {
    src = readFileSync(pub, 'utf8');
    console.log('keep existing public (missing download)', pub);
  }
  let html = brand(src);
  if (pub.includes('8-marketing')) {
    html = ensureCtaWire(html);
    html = ensureGotoWire(html);
  }
  mkdirSync(dirname(pub), { recursive: true });
  mkdirSync(dirname(design), { recursive: true });
  writeFileSync(pub, html);
  writeFileSync(design, html);
  console.log('wrote', pub);
  console.log('wrote', design);
}

console.log('Done — TradeFlow artifacts synced (no Visaguide / Visaguideos branding).');