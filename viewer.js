const select = (selector) => document.querySelector(selector);
const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

let sourceText = '';

const fontSizes = {
  tiny: 0.5,
  scriptsize: 0.7,
  footnotesize: 0.8,
  small: 0.9,
  normalsize: 1,
  large: 1.2,
  Large: 1.44,
  LARGE: 1.73,
  huge: 2.07,
  Huge: 2.49,
};

const fontStyles = {
  bfseries: 'font-weight:700',
  itshape: 'font-style:italic',
  slshape: 'font-style:italic',
  scshape: 'font-variant:small-caps',
  sffamily: 'font-family:var(--sf)',
  ttfamily: 'font-family:monospace',
};

const ignoredCommands = {
  vspace: 1,
  setlength: 2,
  addtolength: 2,
  setcounter: 2,
  pagestyle: 1,
  thispagestyle: 1,
  label: 1,
  hypersetup: 1,
  pagenumbering: 1,
  input: 1,
  include: 1,
  usepackage: 1,
  bibliographystyle: 1,
};

const icons = {
  faEnvelope: '✉',
  faLinkedin: '<b class="ic">in</b>',
  faGithub: '<b class="ic">GH</b>',
  faPhone: '☎',
};

const mathSymbols = {
  bullet: '•',
  cdot: '·',
  times: '×',
  to: '→',
  rightarrow: '→',
  leftarrow: '←',
  leq: '≤',
  le: '≤',
  geq: '≥',
  ge: '≥',
  neq: '≠',
  pm: '±',
  ldots: '…',
  dots: '…',
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  pi: 'π',
  theta: 'θ',
  lambda: 'λ',
  mu: 'μ',
  sigma: 'σ',
  infty: '∞',
  sum: '∑',
  approx: '≈',
  in: '∈',
};

function readGroup(source, index) {
  let depth = 0;
  for (let cursor = index; cursor < source.length; cursor++) {
    const character = source[cursor];
    if (character === '\\') {
      cursor++;
      continue;
    }
    if (character === '{') depth++;
    else if (character === '}') {
      depth--;
      if (!depth) return [source.slice(index + 1, cursor), cursor + 1];
    }
  }
  return [source.slice(index + 1), source.length];
}

function readNextGroup(source, index) {
  let cursor = index;
  while (cursor < source.length && /\s/.test(source[cursor])) cursor++;
  return source[cursor] === '{' ? readGroup(source, cursor) : ['', index];
}

function readOptionalArg(source, index) {
  let cursor = index;
  while (cursor < source.length && /\s/.test(source[cursor])) cursor++;
  if (source[cursor] !== '[') return [null, index];
  const close = source.indexOf(']', cursor);
  return close < 0 ? [null, index] : [source.slice(cursor + 1, close), close + 1];
}

function extractDefinitions(source) {
  const definitions = Object.create(null);
  const pattern = /\\(?:re)?newcommand\*?\s*(?:\{\s*\\([a-zA-Z]+)\s*\}|\\([a-zA-Z]+))\s*(?:\[(\d)\])?\s*\{/g;
  let match;
  let output = '';
  let lastIndex = 0;
  while ((match = pattern.exec(source))) {
    const groupStart = match.index + match[0].length - 1;
    const [body, end] = readGroup(source, groupStart);
    definitions[match[1] || match[2]] = { argumentCount: +(match[3] || 0), body };
    output += source.slice(lastIndex, match.index);
    lastIndex = end;
    pattern.lastIndex = end;
  }
  return [definitions, output + source.slice(lastIndex)];
}

function expand(source, definitions) {
  const commandPattern = /\\([a-zA-Z]+)/y;
  for (let pass = 0; pass < 30 && source.length < 2e6; pass++) {
    let output = '';
    let index = 0;
    let changed = false;
    while (index < source.length) {
      if (source[index] === '\\') {
        commandPattern.lastIndex = index;
        const match = commandPattern.exec(source);
        if (match) {
          const definition = definitions[match[1]];
          if (definition) {
            let cursor = index + match[0].length;
            const args = [];
            for (let argumentIndex = 0; argumentIndex < definition.argumentCount; argumentIndex++) {
              while (cursor < source.length && /\s/.test(source[cursor])) cursor++;
              if (source[cursor] === '{') {
                const group = readGroup(source, cursor);
                args.push(group[0]);
                cursor = group[1];
              } else {
                args.push(source[cursor] || '');
                cursor++;
              }
            }
            output += definition.body.replace(/#(\d)/g, (_, number) => args[number - 1] ?? '');
            index = cursor;
            changed = true;
            continue;
          }
          output += match[0];
          index += match[0].length;
          continue;
        }
        output += source.substr(index, 2);
        index += 2;
        continue;
      }
      output += source[index++];
    }
    source = output;
    if (!changed) break;
  }
  return source;
}

function formatText(text) {
  return escapeHtml(text)
    .replace(/\n[ \t]*\n\s*/g, '<div class="pb"></div>')
    .replace(/---/g, '—')
    .replace(/--/g, '–')
    .replace(/``/g, '“')
    .replace(/''/g, '”')
    .replace(/'/g, '’');
}

function renderMath(source) {
  let text = escapeHtml(source)
    .replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '($1)/($2)')
    .replace(/\\([a-zA-Z]+)/g, (_, name) => mathSymbols[name] ?? '');
  text = text
    .replace(/\^\{([^{}]*)\}|\^(\w)/g, (_, grouped, single) => '<sup>' + (grouped || single) + '</sup>')
    .replace(/_\{([^{}]*)\}|_(\w)/g, (_, grouped, single) => '<sub>' + (grouped || single) + '</sub>');
  return text.replace(/[{}]/g, '').replace(/\\\\/g, ' ');
}

function findEnvironmentEnd(source, index, environment) {
  const beginTag = '\\begin{' + environment + '}';
  const endTag = '\\end{' + environment + '}';
  let depth = 1;
  let cursor = index;
  while (depth && cursor < source.length) {
    const nextBegin = source.indexOf(beginTag, cursor);
    const nextEnd = source.indexOf(endTag, cursor);
    if (nextEnd < 0) break;
    if (nextBegin >= 0 && nextBegin < nextEnd) {
      depth++;
      cursor = nextBegin + beginTag.length;
    } else {
      depth--;
      cursor = nextEnd + endTag.length;
      if (!depth) return [nextEnd, cursor];
    }
  }
  return [source.length, source.length];
}

function splitListItems(content) {
  const items = [];
  const pattern = /\\(begin|end)\{(?:itemize|enumerate)\}|\\item(?![a-zA-Z])/g;
  let depth = 0;
  let lastItem = -1;
  let preamble = '';
  let match;
  while ((match = pattern.exec(content))) {
    if (match[1] === 'begin') depth++;
    else if (match[1] === 'end') depth--;
    else if (!depth) {
      if (lastItem < 0) preamble = content.slice(0, match.index);
      else items.push(content.slice(lastItem, match.index));
      lastItem = match.index + match[0].length;
    }
  }
  if (lastItem >= 0) items.push(content.slice(lastItem));
  else preamble = content;
  return { preamble, items };
}

function dropExtraClosingBraces(text) {
  let depth = 0;
  let output = '';
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === '\\') {
      output += character + (text[index + 1] || '');
      index++;
      continue;
    }
    if (character === '{') depth++;
    else if (character === '}') {
      if (!depth) continue;
      depth--;
    }
    output += character;
  }
  return output;
}

function splitAtTopLevel(source, mode) {
  const parts = [];
  let depth = 0;
  let last = 0;
  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    if (character === '\\') {
      if (source[index + 1] === '\\' && mode === 'r' && !depth) {
        parts.push(source.slice(last, index));
        last = index + 2;
      }
      index++;
      continue;
    }
    if (character === '{') depth++;
    else if (character === '}') depth--;
    else if (character === '&' && mode === 'c' && !depth) {
      parts.push(source.slice(last, index));
      last = index + 1;
    }
  }
  parts.push(source.slice(last));
  return parts;
}

function renderTable(environment, content) {
  let cursor = 0;
  if (environment !== 'tabular') cursor = readNextGroup(content, 0)[1];
  const optional = readOptionalArg(content, cursor);
  if (optional[0] !== null) cursor = optional[1];
  const [columnSpec, afterSpec] = readNextGroup(content, cursor);
  content = content.slice(afterSpec);
  const alignments = [];
  for (let index = 0; index < columnSpec.length; index++) {
    const character = columnSpec[index];
    if ('@!pmb'.includes(character)) {
      if (columnSpec[index + 1] === '{') index = readGroup(columnSpec, index + 1)[1] - 1;
      if ('pmb'.includes(character)) alignments.push('l');
    } else if ('lcrX'.includes(character)) alignments.push(character === 'X' ? 'l' : character);
  }
  const hasBorder = /\\hline/.test(content) || columnSpec.includes('|');
  content = content.replace(/\\(hline|toprule|midrule|bottomrule)/g, '');
  const rows = splitAtTopLevel(content, 'r').filter((row) => row.trim());
  const body = rows.map((row) => {
    let columnIndex = 0;
    return '<tr>' + splitAtTopLevel(row, 'c').map((cell) => {
      let span = 1;
      let alignment = alignments[columnIndex] || 'l';
      const multicolumn = /^\s*\\multicolumn\{(\d+)\}\{([^}]*)\}\{([\s\S]*)\}\s*$/.exec(cell);
      if (multicolumn) {
        span = +multicolumn[1];
        alignment = (multicolumn[2].match(/[lcr]/) || ['l'])[0];
        cell = multicolumn[3];
      }
      columnIndex += span;
      return `<td class="${alignment}" colspan="${span}">${renderLatex(cell)}</td>`;
    }).join('') + '</tr>';
  }).join('');
  return `<table class="${environment !== 'tabular' ? 'w ' : ''}${hasBorder ? 'bd' : ''}">${body}</table>`;
}

function renderEnvironment(environment, content) {
  switch (environment) {
    case 'itemize':
    case 'enumerate': {
      const [options, afterOptions] = readOptionalArg(content, 0);
      if (options !== null) content = content.slice(afterOptions);
      const noBullets = options && /label\s*=\s*\{\s*\}/.test(options);
      const list = splitListItems(content);
      const tag = environment === 'itemize' ? 'ul' : 'ol';
      const sizeMatch = /\\(small|footnotesize|large)\b/.exec(list.preamble);
      return `<${tag} class="${noBullets ? 'nb' : ''}"${sizeMatch ? ` style="font-size:${fontSizes[sizeMatch[1]]}em"` : ''}>`
        + list.items.map((item) => '<li>' + renderLatex(dropExtraClosingBraces(item)) + '</li>').join('')
        + `</${tag}>`;
    }
    case 'center':
      return `<div class="c">${renderLatex(content)}</div>`;
    case 'flushright':
      return `<div style="text-align:right">${renderLatex(content)}</div>`;
    case 'verbatim':
    case 'lstlisting':
      return '<pre>' + escapeHtml(content) + '</pre>';
    case 'tabular':
    case 'tabular*':
    case 'tabularx':
      return renderTable(environment, content);
    case 'abstract':
      return `<div class="ab"><b>Abstract</b><div>${renderLatex(content)}</div></div>`;
    case 'equation':
    case 'equation*':
    case 'align':
    case 'align*':
    case 'displaymath':
      return `<div class="c"><i>${renderMath(content)}</i></div>`;
    default:
      return `<div>${renderLatex(content)}</div>`;
  }
}

function renderTitle() {
  const commandBody = (name) => {
    const match = new RegExp('\\\\' + name + '\\s*\\{').exec(sourceText);
    return match ? readGroup(sourceText, match.index + match[0].length - 1)[0] : '';
  };
  return `<div class="c"><div class="tt">${renderLatex(commandBody('title'))}</div><div>${renderLatex(commandBody('author'))}</div><div>${renderLatex(commandBody('date') || '\\today')}</div></div><div class="pb"></div>`;
}

function renderLatex(source) {
  let output = '';
  let index = 0;
  const length = source.length;
  while (index < length) {
    const character = source[index];
    if (character === '\\') {
      const match = /^\\([a-zA-Z]+)\*?/.exec(source.slice(index, index + 40));
      if (!match) {
        const escaped = source[index + 1];
        index += 2;
        if (escaped === '\\') {
          output += '<br>';
          if (source[index] === '[') {
            const close = source.indexOf(']', index);
            if (close > 0) index = close + 1;
          }
        } else if ('%$#_{}'.includes(escaped)) output += escaped;
        else if (escaped === '&') output += '&amp;';
        else if (escaped === ' ') output += ' ';
        else if (escaped === ',' || escaped === ';') output += '&thinsp;';
        continue;
      }
      const name = match[1];
      index += match[0].length;
      if (!/^(LaTeX|TeX|today)$/.test(name)) {
        while (source[index] === ' ' || source[index] === '\n') index++;
      }
      if (fontSizes[name] || fontStyles[name]) {
        return output + `<span style="${fontSizes[name] ? 'font-size:' + fontSizes[name] + 'em' : fontStyles[name]}">${renderLatex(source.slice(index))}</span>`;
      }
      const readArgument = () => {
        const group = readNextGroup(source, index);
        index = group[1];
        return group[0];
      };
      switch (name) {
        case 'textbf':
          output += '<b>' + renderLatex(readArgument()) + '</b>';
          break;
        case 'textit':
        case 'emph':
        case 'textsl':
          output += '<i>' + renderLatex(readArgument()) + '</i>';
          break;
        case 'underline':
          output += '<u>' + renderLatex(readArgument()) + '</u>';
          break;
        case 'textsc':
          output += '<span style="font-variant:small-caps">' + renderLatex(readArgument()) + '</span>';
          break;
        case 'texttt':
          output += '<code>' + renderLatex(readArgument()) + '</code>';
          break;
        case 'textsf':
          output += '<span style="font-family:var(--sf)">' + renderLatex(readArgument()) + '</span>';
          break;
        case 'href': {
          const url = readArgument();
          output += `<a href="${escapeHtml(url).replace(/"/g, '&quot;')}" target="_blank" rel="noopener">${renderLatex(readArgument())}</a>`;
          break;
        }
        case 'url': {
          const url = readArgument();
          output += `<a href="${escapeHtml(url).replace(/"/g, '&quot;')}" target="_blank" rel="noopener">${escapeHtml(url)}</a>`;
          break;
        }
        case 'section':
        case 'subsection':
        case 'subsubsection': {
          const optional = readOptionalArg(source, index);
          if (optional[0] !== null) index = optional[1];
          output += `<h2>${renderLatex(readArgument())}</h2>`;
          break;
        }
        case 'hspace': {
          const width = readArgument().trim();
          if (/^[\d.]+(pt|em|in|cm|mm|ex)$/.test(width)) {
            output += `<span style="display:inline-block;width:${width}"></span>`;
          }
          break;
        }
        case 'par':
        case 'bigskip':
        case 'medskip':
          output += '<div class="pb"></div>';
          break;
        case 'newline':
          output += '<br>';
          break;
        case 'maketitle':
          output += renderTitle();
          break;
        case 'LaTeX':
          output += 'LaTeX';
          break;
        case 'TeX':
          output += 'TeX';
          break;
        case 'today':
          output += new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
          break;
        case 'cite':
          readArgument();
          output += '[?]';
          break;
        case 'ref':
          readArgument();
          output += '?';
          break;
        case 'end':
          readArgument();
          break;
        case 'begin': {
          const environment = readArgument();
          const [end, next] = findEnvironmentEnd(source, index, environment);
          output += renderEnvironment(environment, source.slice(index, end));
          index = next;
          break;
        }
        default:
          if (icons[name] !== undefined) output += icons[name];
          else if (ignoredCommands[name]) {
            const optional = readOptionalArg(source, index);
            if (optional[0] !== null) index = optional[1];
            for (let count = 0; count < ignoredCommands[name]; count++) readArgument();
          }
      }
    } else if (character === '{') {
      const group = readGroup(source, index);
      output += renderLatex(group[0]);
      index = group[1];
    } else if (character === '}') index++;
    else if (character === '$') {
      const display = source[index + 1] === '$';
      const markerLength = display ? 2 : 1;
      const close = source.indexOf(display ? '$$' : '$', index + markerLength);
      if (close < 0) {
        index++;
        continue;
      }
      output += `<i>${renderMath(source.slice(index + markerLength, close))}</i>`;
      index = close + markerLength;
    } else if (character === '~') {
      output += '&nbsp;';
      index++;
    } else if (character === '&') {
      output += '&amp;';
      index++;
    } else {
      let end = index;
      while (end < length && !'\\{}$~&'.includes(source[end])) end++;
      output += formatText(source.slice(index, end));
      index = end;
    }
  }
  return output;
}

function build() {
  const sheet = select('#sheet');
  const raw = select('#src').value;
  if (!raw.trim()) {
    sheet.className = 'sheet';
    sheet.innerHTML = '<div class="empty">Upload a .tex file or paste LaTeX on the left to preview it.</div>';
    return;
  }
  try {
    const withoutComments = raw.replace(/(^|[^\\])%.*$/gm, '$1');
    sourceText = withoutComments;
    const [definitions, content] = extractDefinitions(withoutComments);
    const documentStart = content.indexOf('\\begin{document}');
    let body = documentStart < 0 ? content : content.slice(documentStart + 16);
    body = body.replace(/\\end\{document\}[\s\S]*/, '');
    const titleFormat = /\\titleformat\s*\{\\section\}\s*\{([\s\S]*?)\}\s*\{/.exec(withoutComments);
    sheet.className = 'sheet'
      + (/\\titleformat/.test(withoutComments) ? ' rs' : '')
      + (titleFormat && /scshape/.test(titleFormat[1]) ? ' sc' : '')
      + (/lato|helvet|sfdefault|arial/i.test(withoutComments) ? ' sf' : '');
    const documentClass = /\\documentclass\[([^\]]*)\]/.exec(withoutComments);
    const pointSize = documentClass && /(\d+)pt/.exec(documentClass[1]);
    sheet.style.fontSize = (pointSize ? pointSize[1] : 10) + 'pt';
    sheet.innerHTML = renderLatex(expand(body, definitions));
  } catch (error) {
    sheet.innerHTML = '<div class="err">Could not render this file: ' + escapeHtml(String(error)) + '</div>';
  }
  applyMargins();
}

function applyMargins() {
  let margin = select('#mg').value;
  if (margin === 'auto') margin = /fullpage|oddsidemargin|geometry/.test(select('#src').value) ? '0.5' : '1';
  select('#sheet').style.padding = margin + 'in';
  select('#pg').textContent = '@page{size:letter;margin:' + margin + 'in}';
  fitSheet();
}

function fitSheet() {
  const width = select('#view').clientWidth;
  if (!width) return; /* preview hidden (phone Edit view): keep the last zoom */
  const actualSize = document.body.classList.contains('zoom-full');
  select('#sheet').style.zoom = actualSize ? 1 : Math.min(1, (width - 24) / 816);
}

async function loadFile(file) {
  if (!file) return;
  select('#src').value = await file.text();
  select('#fn').textContent = file.name;
  build();
}

let rebuildTimer;
select('#src').addEventListener('input', () => {
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(build, 250);
});
select('#up').onclick = () => select('#file').click();
select('#file').onchange = (event) => loadFile(event.target.files[0]);
select('#mg').onchange = applyMargins;
select('#tg').onclick = () => {
  select('#wrap').classList.toggle('noed');
  fitSheet();
};
select('#pr').onclick = () => {
  try {
    window.print();
  } catch (error) {
    alert('Printing is blocked here. Open this page in its own tab and try again.');
  }
};
select('#smp').onclick = () => {
  select('#src').value = String.raw`\documentclass[11pt]{article}
\title{Sample Document}
\author{Your Name}
\begin{document}
\maketitle
\section{Introduction}
This is a \textbf{quick} sample with \emph{inline} formatting and math $x^2 + y^2 = z^2$.
\section{Lists}
\begin{itemize}
\item First point
\item Second point
\end{itemize}
\begin{tabular}{|l|r|}
\hline Item & Cost \\ \hline
Tea & 3 \\ Coffee & 4 \\ \hline
\end{tabular}
\end{document}`;
  select('#fn').textContent = 'sample.tex';
  build();
};
document.addEventListener('dragover', (event) => {
  event.preventDefault();
  document.body.classList.add('drag');
});
document.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) document.body.classList.remove('drag');
});
document.addEventListener('drop', (event) => {
  event.preventDefault();
  document.body.classList.remove('drag');
  const file = event.dataTransfer.files[0];
  /* an image dropped anywhere on the page goes to "Import from image" */
  if (file && file.type.startsWith('image/') && window.openImageImport) window.openImageImport(file);
  else loadFile(file);
});
window.addEventListener('resize', fitSheet);

/* ---- phones: Edit / Preview switcher, "More" menu, preview zoom ---- */
function showMobileView(preview) {
  document.body.classList.toggle('m-preview', preview);
  select('#m-edit').classList.toggle('on', !preview);
  select('#m-view').classList.toggle('on', preview);
  select('#m-edit').setAttribute('aria-pressed', String(!preview));
  select('#m-view').setAttribute('aria-pressed', String(preview));
  if (preview) fitSheet();
}
select('#m-edit').onclick = () => showMobileView(false);
select('#m-view').onclick = () => showMobileView(true);

const moreMenu = select('#more');
const moreButton = select('#mo');
function setMoreOpen(open) {
  moreMenu.classList.toggle('open', open);
  moreButton.setAttribute('aria-expanded', String(open));
}
moreButton.onclick = (event) => {
  event.stopPropagation();
  setMoreOpen(!moreMenu.classList.contains('open'));
};
/* close the menu after choosing an action, tapping elsewhere, or pressing Escape */
moreMenu.addEventListener('click', (event) => {
  if (event.target.closest('button')) setMoreOpen(false);
});
moreMenu.addEventListener('change', () => setMoreOpen(false));
document.addEventListener('click', (event) => {
  if (moreMenu.classList.contains('open') && !moreMenu.contains(event.target)) setMoreOpen(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') setMoreOpen(false);
});

select('#zm').onclick = () => {
  const actualSize = document.body.classList.toggle('zoom-full');
  select('#zm').textContent = actualSize ? 'Fit' : '100%';
  select('#zm').setAttribute('aria-pressed', String(actualSize));
  fitSheet();
};

build();
