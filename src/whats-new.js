import { translate } from "../viewer-beta/i18n.js";

const REMEMBERED = 2000;
const LINES = [
  ["panels", "Pages and layers on the left", "Each page shows all of its screens on one canvas."],
  ["details", "Details and prototype on the right", "Pick a screen to approve it, compare it or play its flow."],
  ["code", "Dev Mode", "See the measurements and code of each piece on the canvas."],
  ["shapes", "A richer board", "More shapes, tables, code blocks and lists."],
];
const ICON = (body) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICONS = {
  panels: ICON('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M5.5 8h1M5.5 11h1M5.5 14h1"/>'),
  details: ICON('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16M8 9.5v5l4-2.5z"/>'),
  code: ICON('<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5.5l-3 13"/>'),
  shapes: ICON('<rect x="13" y="13" width="7" height="7" rx="1"/><circle cx="7.5" cy="16.5" r="3.5"/><path d="m12 3.5 4 6.5H8z"/>'),
};

function frame(x, y, w, h, body) {
  return `<g transform="translate(${x} ${y})"><rect width="${w}" height="${h}" rx="3" class="iv-screen"/>${body}</g>`;
}

const ART = `<svg class="invite-art" viewBox="0 0 480 190" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
  <rect width="480" height="190" class="iv-back"/>
  <g transform="translate(40 24)">
    <rect width="400" height="190" rx="8" class="iv-window"/>
    <path d="M0 22h400" class="iv-line"/>
    <rect x="28" y="5" width="66" height="17" rx="3" class="iv-tab"/><rect x="36" y="11" width="6" height="6" rx="1.5" class="iv-accent"/><rect x="46" y="12" width="36" height="4" rx="2" class="iv-text"/><rect x="104" y="12" width="32" height="4" rx="2" class="iv-dim"/><rect x="10" y="10" width="8" height="8" rx="2" class="iv-dim"/>
    <rect y="22" width="88" height="168" class="iv-window"/><path d="M88 22v168M312 22v168" class="iv-line"/>
    <rect x="10" y="33" width="36" height="5" rx="2.5" class="iv-text"/>
    <rect x="6" y="46" width="76" height="14" rx="3" class="iv-on"/><rect x="12" y="50" width="6" height="6" rx="1.5" class="iv-accent"/><rect x="23" y="51" width="40" height="4" rx="2" class="iv-text"/>
    <rect x="12" y="67" width="6" height="6" rx="1.5" class="iv-dim"/><rect x="23" y="68" width="32" height="4" rx="2" class="iv-dim"/>
    <rect x="12" y="83" width="6" height="6" rx="1.5" class="iv-dim"/><rect x="23" y="84" width="46" height="4" rx="2" class="iv-dim"/>
    <path d="M0 100h88" class="iv-line"/><rect x="10" y="109" width="28" height="5" rx="2.5" class="iv-text"/>
    <circle cx="15" cy="126" r="2.5" class="iv-live"/><rect x="23" y="124" width="44" height="4" rx="2" class="iv-dim"/>
    <circle cx="15" cy="141" r="2.5" class="iv-live"/><rect x="23" y="139" width="34" height="4" rx="2" class="iv-dim"/>
    <circle cx="15" cy="156" r="2.5" class="iv-accent"/><rect x="23" y="154" width="50" height="4" rx="2" class="iv-dim"/>
    <rect x="88.5" y="22.5" width="223" height="168" class="iv-canvas"/>
    <rect x="102" y="38" width="196" height="118" rx="4" class="iv-section"/>
    ${frame(112, 50, 52, 36, '<rect width="52" height="8" class="iv-art-a"/><rect x="6" y="14" width="26" height="4" rx="2" class="iv-dim"/><rect x="6" y="22" width="38" height="4" rx="2" class="iv-dim"/>')}
    ${frame(174, 50, 52, 36, '<rect width="14" height="36" class="iv-art-b"/><rect x="20" y="7" width="24" height="4" rx="2" class="iv-dim"/><rect x="20" y="15" width="26" height="14" rx="2" class="iv-soft"/>')}
    ${frame(236, 50, 52, 36, '<rect x="5" y="6" width="12" height="17" rx="1.5" class="iv-art-c"/><rect x="20" y="6" width="12" height="17" rx="1.5" class="iv-art-a"/><rect x="35" y="6" width="12" height="17" rx="1.5" class="iv-art-b"/><rect x="5" y="27" width="24" height="4" rx="2" class="iv-dim"/>')}
    ${frame(112, 100, 52, 46, '<rect x="6" y="8" width="26" height="4" rx="2" class="iv-dim"/><rect x="6" y="17" width="40" height="20" rx="2" class="iv-soft"/>')}
    ${frame(174, 100, 52, 46, '<rect width="52" height="10" class="iv-art-c"/><rect x="6" y="16" width="30" height="4" rx="2" class="iv-dim"/><rect x="6" y="25" width="40" height="12" rx="2" class="iv-soft"/>')}
    <rect x="173" y="99" width="54" height="48" rx="3" class="iv-picked"/>
    <rect x="322" y="33" width="34" height="11" rx="3" class="iv-on"/><rect x="328" y="36.5" width="22" height="4" rx="2" class="iv-text"/><rect x="362" y="36.5" width="26" height="4" rx="2" class="iv-dim"/><path d="M312 52h88" class="iv-line"/>
    <rect x="322" y="62" width="46" height="5" rx="2.5" class="iv-text"/><rect x="322" y="73" width="60" height="4" rx="2" class="iv-dim"/>
    <rect x="322" y="86" width="68" height="15" rx="3" class="iv-accent"/><rect x="340" y="91.5" width="32" height="4" rx="2" class="iv-on-accent"/>
    <path d="M312 112h88" class="iv-line"/><rect x="322" y="121" width="32" height="5" rx="2.5" class="iv-text"/><rect x="322" y="132" width="60" height="4" rx="2" class="iv-dim"/><rect x="322" y="142" width="48" height="4" rx="2" class="iv-dim"/>
  </g>
</svg>`;

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

export function whatsNewDialog(language) {
  const tr = (text) => escapeHtml(translate(language, text));
  const lines = LINES.map(([icon, name, about]) => `<li>${ICONS[icon]}<div><b>${tr(name)}</b><span>${tr(about)}</span></div></li>`).join("");
  return `<dialog class="invite" id="whats-new" tabindex="-1" aria-labelledby="whats-new-title" aria-describedby="whats-new-lead">${ART}<div class="invite-body"><h2 id="whats-new-title">${tr("This is the new Screenbook")}<em>${tr("Beta")}</em></h2><p id="whats-new-lead">${tr("The same products, screens and comments, organized like Figma. Large products open faster.")}</p><ul>${lines}</ul></div><div class="invite-foot"><p>${tr("Prefer the old version? Use “Go back to the old version” in the menu.")}</p><div class="invite-actions"><button type="button" class="btn primary" id="whats-new-close">${tr("Close")}</button></div></div></dialog>`;
}

export function withWhatsNew(html, language) {
  return html
    .replace("</head>", `<link rel="stylesheet" href="/whats-new.css"></head>`)
    .replace("</body>", `${whatsNewDialog(language)}<script type="module" src="/whats-new.js"></script></body>`);
}

export function createWhatsNew({ store }) {
  const known = new Set();
  const pathOf = (login) => `_invites/whats-new/${encodeURIComponent(String(login).toLowerCase())}.json`;

  function remember(login) {
    if (known.size >= REMEMBERED) known.clear();
    known.add(String(login).toLowerCase());
  }

  return {
    async pending(login) {
      if (known.has(String(login).toLowerCase())) return false;
      const answered = await store.read(pathOf(login));
      if (answered) remember(login);
      return !answered;
    },

    async seen(login) {
      if (!(await this.pending(login))) return;
      await store.write(pathOf(login), `${JSON.stringify({ at: new Date().toISOString() })}\n`);
      remember(login);
    },
  };
}
