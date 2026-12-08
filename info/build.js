// Zet documentatie.md om naar html/index.html.
// Gebruik: npm install && npm run build
const fs = require('fs');
const path = require('path');
const { marked } = require('marked');

const SRC = path.join(__dirname, 'documentatie.md');
const DIAGRAM = path.join(__dirname, 'diagram.svg');
const OUT = path.join(__dirname, 'html', 'index.html');

const TITLE = 'Mijn self-hosted setup';
const SUBTITLE = 'DevOps-project, AP Hogeschool. Alle configuratie en code staat in Git; ' +
  'de omgeving draait als Docker Compose-stack achter een reverse proxy met single sign-on.';

const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const svg = fs.readFileSync(DIAGRAM, 'utf8').replace(/<\?xml[^>]*\?>\s*/, '').trim();
const tokens = marked.lexer(fs.readFileSync(SRC, 'utf8'));

// Het marker-alinea [[diagram]] vervangen door het diagram
for (let i = 0; i < tokens.length; i++) {
  if (tokens[i].type === 'paragraph' && tokens[i].text.trim() === '[[diagram]]') {
    const html = `<figure class="diagram">${svg}</figure>\n`;
    tokens[i] = { type: 'html', block: true, raw: tokens[i].raw, text: html };
  }
}

// Koppen: md h1 -> h2, h2 -> h3, h3 -> h4, met unieke id's
let currentH2 = '';
marked.use({
  renderer: {
    heading(token) {
      const inner = this.parser.parseInline(token.tokens);
      let id;
      if (token.depth <= 2) {
        id = slug(token.text);
        if (token.depth === 2) currentH2 = id;
      } else {
        id = `${currentH2}-${slug(token.text)}`;
      }
      const level = Math.min(token.depth + 1, 6);
      return `<h${level} id="${id}">${inner}</h${level}>\n`;
    },
  },
});

// Groeperen per h1 en h2 voor de opmaak en de inhoudsopgave
const parts = []; // { title, id, sections: [{ title, id, tokens }], intro: [] }
let part = null;
let section = null;
for (const t of tokens) {
  if (t.type === 'heading' && t.depth === 1) {
    part = { title: t.text, id: slug(t.text), head: t, intro: [], sections: [] };
    parts.push(part);
    section = null;
  } else if (t.type === 'heading' && t.depth === 2) {
    section = { title: t.text, id: slug(t.text), tokens: [t] };
    part.sections.push(section);
  } else if (section) {
    section.tokens.push(t);
  } else if (part) {
    part.intro.push(t);
  }
}

const render = (toks) => {
  const list = Object.assign([...toks], { links: tokens.links });
  return marked.parser(list);
};

let body = '';
let nav = '';
for (const p of parts) {
  const card = p.title.toLowerCase() === 'diensten';
  body += `<h2 class="part" id="${p.id}">${esc(p.title)}</h2>\n`;
  currentH2 = '';
  if (p.intro.length) body += render(p.intro);
  nav += `<li><a href="#${p.id}"><strong>${esc(p.title)}</strong></a><ul>`;
  for (const s of p.sections) {
    nav += `<li><a href="#${s.id}">${esc(s.title)}</a></li>`;
    body += `<section class="${card ? 'service' : 'plain'}">\n${render(s.tokens)}</section>\n`;
  }
  nav += '</ul></li>';
}

const page = `<!DOCTYPE html>
<html lang="nl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(TITLE)}</title>
<style>
  :root { --bg:#ffffff; --fg:#1a1a1a; --muted:#5c6370; --card:#f5f6f8; --line:#c9ced6; --accent:#1d4ed8; }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#14161a; --fg:#e6e8eb; --muted:#9aa3af; --card:#1e2128; --line:#3a3f4a; --accent:#7aa2ff; }
  }
  * { box-sizing: border-box; }
  body { font-family: system-ui, sans-serif; background: var(--bg); color: var(--fg);
         max-width: 900px; margin: 0 auto; padding: 1.5rem 1rem 4rem; line-height: 1.65; }
  h1 { margin-bottom: .25rem; }
  .sub { color: var(--muted); margin-top: 0; }
  h2.part { margin-top: 3rem; border-bottom: 2px solid var(--line); padding-bottom: .3rem; }
  h3 { margin: 1.4rem 0 .3rem; }
  section > h3:first-child { margin-top: .9rem; }
  h4 { margin: 1.1rem 0 .2rem; color: var(--muted); text-transform: uppercase;
       font-size: .78rem; letter-spacing: .06em; }
  a { color: var(--accent); }
  code { background: var(--card); padding: .1rem .35rem; border-radius: 4px; font-size: .9em; }
  pre { background: var(--card); padding: .8rem 1rem; border-radius: 6px; overflow-x: auto; line-height: 1.45; }
  pre code { background: none; padding: 0; }
  ul, ol { padding-left: 1.4rem; }
  li { margin: .25rem 0; }
  section.service { background: var(--card); border: 1px solid var(--line); border-radius: 8px;
                    padding: .3rem 1.3rem 1rem; margin: 1.3rem 0; }
  section.service code { background: var(--bg); }
  section.service pre { background: var(--bg); }
  table { border-collapse: collapse; width: 100%; display: block; overflow-x: auto; }
  th, td { text-align: left; padding: .4rem .6rem; border-bottom: 1px solid var(--line); vertical-align: top; }
  figure.diagram { margin: 1rem 0; padding: .5rem; border: 1px solid var(--line); border-radius: 8px; }
  figure.diagram svg { width: 100%; height: auto; display: block; }
  nav.toc { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: .5rem 1.2rem; margin: 1.5rem 0; }
  nav.toc ul { margin: .2rem 0; }
  nav.toc > ul { list-style: none; padding-left: 0; columns: 2; column-gap: 2rem; }
  nav.toc > ul > li { break-inside: avoid; margin-bottom: .6rem; }
  @media (max-width: 640px) { nav.toc > ul { columns: 1; } }
</style>
</head>
<body>
<h1>${esc(TITLE)}</h1>
<p class="sub">${esc(SUBTITLE)}</p>
<nav class="toc" aria-label="Inhoud"><ul>${nav}</ul></nav>
${body}
<p class="sub">Alle broncode en configuratie staat in de Git-repository. Deze pagina wordt gegenereerd uit <code>info/documentatie.md</code>.</p>
</body>
</html>
`;

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, page);
console.log(`geschreven: ${path.relative(process.cwd(), OUT)} (${page.length} bytes)`);
