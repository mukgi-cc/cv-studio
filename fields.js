(function () {
  const select = (selector) => document.querySelector(selector);
  const sourceBox = () => select('#src');
  let model = [];
  let updatingFromForm = false;
  let previewTimer;

  /* find the {...} group starting at/after index; returns the inner range */
  function readBraceGroup(text, index) {
    let cursor = index;
    while (cursor < text.length && /\s/.test(text[cursor])) cursor++;
    if (text[cursor] !== '{') return null;
    let depth = 0;
    for (let position = cursor; position < text.length; position++) {
      const character = text[position];
      if (character === '\\') {
        position++;
        continue;
      }
      if (character === '{') depth++;
      else if (character === '}') {
        depth--;
        if (!depth) return { start: cursor + 1, end: position, next: position + 1 };
      }
    }
    return null;
  }

  function commandAt(text, index, name) {
    if (text[index] !== '\\') return null;
    if (!text.startsWith(name, index + 1)) return null;
    const nextCharacter = text[index + 1 + name.length];
    if (nextCharacter && /[a-zA-Z]/.test(nextCharacter)) return null;
    let cursor = index + 1 + name.length;
    if (text[cursor] === '*') cursor++;
    return cursor;
  }

  const skipHorizontalSpace = (text) => (index) => {
    while (index < text.length && (text[index] === ' ' || text[index] === '\t')) index++;
    return index;
  };

  const skipWhitespace = (text, index) => {
    while (index < text.length && /\s/.test(text[index])) index++;
    return index;
  };

  function visibleInner(text, start, end) {
    let index = start;
    while (index < end && /\s/.test(text[index])) index++;
    for (const name of ['underline', 'uline', 'textbf', 'textit', 'emph']) {
      const commandEnd = commandAt(text, index, name);
      if (commandEnd != null) {
        const group = readBraceGroup(text, commandEnd);
        if (group && text.slice(group.next, end).trim() === '') return visibleInner(text, group.start, group.end);
      }
    }
    let trimmedEnd = end;
    while (trimmedEnd > index && /\s/.test(text[trimmedEnd - 1])) trimmedEnd--;
    return { start: index, end: trimmedEnd };
  }

  function readLink(text, index, limit) {
    while (index < limit && /\s/.test(text[index])) index++;
    const hrefEnd = commandAt(text, index, 'href');
    if (hrefEnd != null) {
      const urlGroup = readBraceGroup(text, hrefEnd);
      if (!urlGroup || urlGroup.next > limit) return null;
      const textGroup = readBraceGroup(text, urlGroup.next);
      if (!textGroup || textGroup.next > limit) return null;
      const visible = visibleInner(text, textGroup.start, textGroup.end);
      return {
        start: visible.start,
        end: visible.end,
        next: textGroup.next,
        link: true,
        url: { start: urlGroup.start, end: urlGroup.end },
        mail: /^\s*mailto:/.test(text.slice(urlGroup.start, urlGroup.end)),
      };
    }
    const underlineEnd = commandAt(text, index, 'underline') ?? commandAt(text, index, 'uline');
    if (underlineEnd != null) {
      const group = readBraceGroup(text, underlineEnd);
      if (!group || group.next > limit) return null;
      return { start: group.start, end: group.end, next: group.next, link: false };
    }
    return null;
  }

  /* \textbf{name} \hfill \textit{tech} \hfill Source Code */
  function readProjectLine(text, index) {
    const boldEnd = commandAt(text, index, 'textbf');
    if (boldEnd == null) return null;
    const name = readBraceGroup(text, boldEnd);
    if (!name) return null;
    let cursor = skipHorizontalSpace(text)(name.next);
    const firstFill = commandAt(text, cursor, 'hfill');
    if (firstFill == null) return null;
    cursor = skipHorizontalSpace(text)(firstFill);
    const italicEnd = commandAt(text, cursor, 'textit') ?? commandAt(text, cursor, 'emph');
    if (italicEnd == null) return null;
    const tech = readBraceGroup(text, italicEnd);
    if (!tech) return null;
    cursor = skipHorizontalSpace(text)(tech.next);
    const secondFill = commandAt(text, cursor, 'hfill');
    if (secondFill == null) return null;
    cursor = skipHorizontalSpace(text)(secondFill);
    const lineEnd = text.indexOf('\n', cursor);
    const limit = lineEnd < 0 ? text.length : lineEnd;
    const link = readLink(text, cursor, limit);
    if (!link) return null;
    const rest = text.slice(link.next, limit).trim();
    if (rest && rest !== '\\\\' && !/^\\(\\|par)\b/.test(rest)) return null;
    return {
      name: visibleInner(text, name.start, name.end),
      tech: { start: tech.start, end: tech.end },
      link,
      next: link.next,
    };
  }

  function skipVerticalGap(text, index) {
    let cursor = index;
    for (let guard = 0; guard < 8; guard++) {
      while (cursor < text.length && /[ \t]/.test(text[cursor])) cursor++;
      if (text[cursor] === '\n' || text[cursor] === '\r') {
        cursor++;
        continue;
      }
      if (text.startsWith('\\\\', cursor)) {
        cursor += 2;
        if (text[cursor] === '[') {
          const close = text.indexOf(']', cursor);
          if (close > 0) cursor = close + 1;
        }
        continue;
      }
      const commandEnd = commandAt(text, cursor, 'vspace') ?? commandAt(text, cursor, 'par');
      if (commandEnd != null) {
        if (text[cursor + 1] === 'p' && text[cursor + 2] === 'a') {
          cursor = commandEnd;
          continue;
        }
        const group = readBraceGroup(text, commandEnd);
        cursor = group ? group.next : commandEnd;
        continue;
      }
      break;
    }
    return cursor;
  }

  /* the text after \hfill on an entry line: \textbf{x}, \textit{x}, \emph{x} or plain text to the end of the line */
  function readRightSide(text, cursor) {
    const styled = commandAt(text, cursor, 'textbf') ?? commandAt(text, cursor, 'textit') ?? commandAt(text, cursor, 'emph');
    if (styled != null) {
      const group = readBraceGroup(text, styled);
      if (!group) return null;
      const visible = visibleInner(text, group.start, group.end);
      return visible.end > visible.start ? { start: visible.start, end: visible.end, next: group.next } : null;
    }
    if (text[cursor] === '\\' && /[a-zA-Z]/.test(text[cursor + 1] || '')) return null;
    let end = cursor;
    while (end < text.length && text[end] !== '\n') {
      if (text[end] === '\\' && (text[end + 1] === '\\' || text.startsWith('par', end + 1))) break;
      if (text[end] === '\\') {
        end += 2;
        continue;
      }
      end++;
    }
    const next = end;
    while (end > cursor && /\s/.test(text[end - 1])) end--;
    return end > cursor ? { start: cursor, end, next } : null;
  }

  /* \textbf{left} \hfill right — the first line of an entry (role and date, or organization and location) */
  function readRoleLine(text, index) {
    const boldEnd = commandAt(text, index, 'textbf');
    if (boldEnd == null) return null;
    const name = readBraceGroup(text, boldEnd);
    if (!name) return null;
    let cursor = skipHorizontalSpace(text)(name.next);
    const fill = commandAt(text, cursor, 'hfill');
    if (fill == null) return null;
    cursor = skipHorizontalSpace(text)(fill);
    const right = readRightSide(text, cursor);
    if (!right) return null;
    return { role: visibleInner(text, name.start, name.end), date: { start: right.start, end: right.end }, next: right.next };
  }

  /* the optional second line of an entry: \textit{left} \hfill right, or just \textit{left} */
  function readDegreeLine(text, index) {
    const lineStart = skipVerticalGap(text, index);
    const italicEnd = commandAt(text, lineStart, 'textit') ?? commandAt(text, lineStart, 'emph');
    if (italicEnd == null) return null;
    const degree = readBraceGroup(text, italicEnd);
    if (!degree) return null;
    const left = visibleInner(text, degree.start, degree.end);
    let cursor = skipHorizontalSpace(text)(degree.next);
    const fill = commandAt(text, cursor, 'hfill');
    if (fill == null) return { degree: left, date: null, next: degree.next };
    cursor = skipHorizontalSpace(text)(fill);
    const right = readRightSide(text, cursor);
    if (!right) return { degree: left, date: null, next: degree.next };
    return { degree: left, date: { start: right.start, end: right.end }, next: right.next };
  }

  function splitDelimited(source, byRow) {
    const parts = [];
    let depth = 0;
    let last = 0;
    for (let index = 0; index < source.length; index++) {
      const character = source[index];
      if (character === '\\') {
        if (byRow && source[index + 1] === '\\' && !depth) {
          parts.push({ start: last, end: index });
          last = index + 2;
        }
        index++;
        continue;
      }
      if (character === '{') depth++;
      else if (character === '}') depth--;
      else if (!byRow && character === '&' && !depth) {
        parts.push({ start: last, end: index });
        last = index + 1;
      }
    }
    parts.push({ start: last, end: source.length });
    return parts;
  }

  function boldCell(text, cell) {
    let index = cell.start;
    while (index < cell.end && /\s/.test(text[index])) index++;
    const commandEnd = commandAt(text, index, 'textbf');
    if (commandEnd == null) return null;
    const group = readBraceGroup(text, commandEnd);
    if (!group || group.next > cell.end) return null;
    return visibleInner(text, group.start, group.end);
  }

  function italicCell(text, cell) {
    let index = cell.start;
    while (index < cell.end && /\s/.test(text[index])) index++;
    const commandEnd = commandAt(text, index, 'textit') ?? commandAt(text, index, 'emph');
    if (commandEnd == null) return null;
    const group = readBraceGroup(text, commandEnd);
    if (!group || group.next > cell.end) return null;
    return { start: group.start, end: group.end };
  }

  function plainCell(text, cell) {
    let index = cell.start;
    while (index < cell.end && /\s/.test(text[index])) index++;
    if (text[index] === '\\' || index >= cell.end) return null;
    let end = cell.end;
    while (end > index && /\s/.test(text[end - 1])) end--;
    return end > index ? { start: index, end } : null;
  }

  /* one line of a name: \textbf{X}, \textsc{X}, {X} or plain text up to the next brace, command or line break */
  function namePart(text, cursor, end) {
    for (let guard = 0; guard < 4; guard++) {
      const declaration = /^\\(bfseries|scshape|sffamily|rmfamily|centering|selectfont)(?![a-zA-Z])/.exec(text.slice(cursor, cursor + 20));
      if (!declaration) break;
      cursor = skipWhitespace(text, cursor + declaration[0].length);
    }
    const commandEnd = commandAt(text, cursor, 'textbf') ?? commandAt(text, cursor, 'textsc') ?? commandAt(text, cursor, 'textsf') ?? (text[cursor] === '{' ? cursor : null);
    if (commandEnd != null) {
      const group = readBraceGroup(text, commandEnd);
      if (!group || group.next > end) return null;
      const inner = text.slice(group.start, group.end);
      /* a group that itself holds a line break, e.g. \textbf{FIRST \\ LAST}: split it into lines */
      if (/\\\\|\\newline(?![a-zA-Z])/.test(inner)) {
        const sub = nameLines(text, skipWhitespace(text, group.start), group.end, null);
        if (sub.length) return sub.map((part, index) => index === sub.length - 1 ? Object.assign({}, part, { next: group.next }) : part);
      }
      const visible = visibleInner(text, group.start, group.end);
      return visible.end > visible.start ? [{ start: visible.start, end: visible.end, next: group.next }] : null;
    }
    let nameEnd = cursor;
    while (nameEnd < end && !/[{}\\&\n]/.test(text[nameEnd])) nameEnd++;
    const next = nameEnd;
    while (nameEnd > cursor && /\s/.test(text[nameEnd - 1])) nameEnd--;
    return nameEnd > cursor ? [{ start: cursor, end: nameEnd, next }] : null;
  }

  /* read up to three name lines separated by \\ or \newline, stopping once the text leaves the big font */
  function nameLines(text, cursor, end, sizeCommand) {
    const lines = [];
    let level = 0;
    for (let guard = 0; guard < 3 && cursor < end; guard++) {
      const parts = namePart(text, cursor, end);
      if (!parts) break;
      lines.push(...parts);
      cursor = parts[parts.length - 1].next;
      /* look for a line break, closing groups on the way; closing the group the size was set in ends the big font */
      let position = cursor;
      let inSize = true;
      while (position < end) {
        position = skipWhitespace(text, position);
        if (text[position] !== '}') break;
        if (level === 0) inSize = false; else level--;
        position++;
      }
      if (position >= end) break;
      if (text.startsWith('\\\\', position)) {
        position += 2;
        if (text[position] === '*') position++;
        position = skipWhitespace(text, position);
        if (text[position] === '[') { const close = text.indexOf(']', position); if (close > 0) position = close + 1; }
      } else {
        const newline = commandAt(text, position, 'newline');
        if (newline == null) break;
        position = newline;
      }
      position = skipWhitespace(text, position);
      while (text[position] === '{' && position < end) { level++; position = skipWhitespace(text, position + 1); }
      /* a fresh size command after the break starts a new big-font scope, but only the same size as the name */
      const size = /^\\(Huge|huge|LARGE)(?![a-zA-Z])/.exec(text.slice(position, position + 8));
      if (size) {
        if (sizeCommand && size[1] !== sizeCommand) break;
        inSize = true;
        level = 0;
        position = skipWhitespace(text, position + size[0].length);
      }
      if (!inSize) break;
      cursor = position;
    }
    return lines;
  }

  /* name set in a big font between start and end: \Huge \textbf{X}, \Huge{X}, {\Huge X}, \textbf{\Huge X},
     including names split over lines: \Huge FIRST \\ LAST, {\Huge FIRST} \\ {\Huge LAST} */
  function bigName(text, start, end) {
    const pattern = /\\(Huge|huge|LARGE)(?![a-zA-Z])/g;
    pattern.lastIndex = start;
    const match = pattern.exec(text);
    if (!match || match.index >= end) return null;
    const lines = nameLines(text, skipWhitespace(text, match.index + match[0].length), end, match[1]);
    return lines.length ? lines : null;
  }

  function colonItems(text, start, end) {
    let index = start;
    const skipSpaceCommand = () => {
      while (index < end && /\s/.test(text[index])) index++;
      const commandEnd = commandAt(text, index, 'hspace');
      if (commandEnd == null) return false;
      const group = readBraceGroup(text, commandEnd);
      if (!group) return false;
      index = group.next;
      return true;
    };
    while (skipSpaceCommand()) {}
    while (index < end && /\s/.test(text[index])) index++;
    if (text[index] !== ':') return null;
    index++;
    while (skipSpaceCommand()) {}
    while (index < end && /\s/.test(text[index])) index++;
    if (text[index] === '&') return null;
    let itemEnd = end;
    while (itemEnd > index && /\s/.test(text[itemEnd - 1])) itemEnd--;
    return itemEnd > index ? { start: index, end: itemEnd } : null;
  }

  /* ---- contact details under the name: (610) 555-5555 | \href{mailto:a@b.c}{a@b.c} | \href{...}{LinkedIn} ---- */

  /* a separator between contact pieces at index, returning where it ends */
  function separatorAt(text, index) {
    const rest = text.slice(index, index + 24);
    const match = /^(?:\\\\\*?(?:\s*\[[^\]]*\])?|\\newline(?![a-zA-Z])|\$\s*(?:\||\\vert|\\cdot|\\bullet|\\diamond(?:suit)?|\\star|\\circ)\s*\$|\\textbar(?![a-zA-Z])(?:\{\})?|\\textbullet(?![a-zA-Z])(?:\{\})?|\\(?:cdot|qquad|quad|hfill|enspace|emsp|par)(?![a-zA-Z])|\\(?:hspace|vspace)\*?\{[^}]*\}|[|&•·◦]|\n\s*\n)/.exec(rest);
    return match ? index + match[0].length : null;
  }

  const looksLikeDate = (value) => /\b(19|20)\d{2}\b|\b20XX\b|\b\d{1,2}\/\d{2,4}\b|\bpresent\b|\bcurrent\b|\bnow\b|\b(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?)\b\.?/i.test(value);

  function linkLabel(url, text) {
    const both = (url + ' ' + text).toLowerCase();
    if (/^\s*mailto:/.test(url) || /@/.test(text)) return 'Email';
    if (/^\s*tel:/.test(url)) return 'Phone';
    if (/linkedin/.test(both)) return 'LinkedIn';
    if (/github/.test(both)) return 'GitHub';
    return 'Website';
  }

  function textLabel(value) {
    const plain = value.replace(/[{}\\]/g, '').trim();
    if (/@/.test(plain)) return 'Email';
    if (/linkedin/i.test(plain)) return 'LinkedIn';
    if (/github/i.test(plain)) return 'GitHub';
    if (/^(https?:\/\/|www\.)|\.(com|org|net|io|dev|me|co|edu)\b/i.test(plain)) return 'Website';
    if ((plain.match(/\d/g) || []).length >= 7 && /^[\d\s()+.\-–/x]+$/i.test(plain)) return 'Phone';
    if (/,/.test(plain) && !/\d{4,}/.test(plain)) return 'Location';
    return 'Contact';
  }

  /* split text[start,end) into contact pieces at top-level separators; a {group} that is a whole piece is split inside */
  function contactPieces(text, start, end, out, pending) {
    out = out || [];
    pending = pending || { label: null };
    let pieceStart = start;
    let depth = 0;
    const flush = (pieceEnd) => {
      readContactPiece(text, pieceStart, pieceEnd, out, pending);
    };
    for (let index = start; index < end;) {
      const character = text[index];
      if (character === '\\' && !text.startsWith('\\\\', index)) {
        const command = /^\\[a-zA-Z]+/.exec(text.slice(index, index + 30));
        if (depth === 0 && separatorAt(text, index) != null) {
          flush(index);
          index = separatorAt(text, index);
          pieceStart = index;
          continue;
        }
        index += command ? command[0].length : 2;
        continue;
      }
      if (character === '{') { depth++; index++; continue; }
      if (character === '}') {
        /* closing a group we started outside of (e.g. the name's {\Huge ...}) ends the current piece */
        if (depth === 0) {
          flush(index);
          index++;
          pieceStart = index;
          continue;
        }
        depth--;
        index++;
        continue;
      }
      if (depth === 0) {
        const after = separatorAt(text, index);
        if (after != null) {
          flush(index);
          index = after;
          pieceStart = index;
          continue;
        }
      }
      index++;
    }
    flush(end);
    return out;
  }

  /* one contact piece: skip icons and size commands, then read a link, \url, bold label or plain text */
  function readContactPiece(text, start, end, out, pending) {
    let cursor = skipWhitespace(text, start);
    while (end > cursor && /\s/.test(text[end - 1])) end--;
    if (cursor >= end) return;
    for (let guard = 0; guard < 6; guard++) {
      const command = /^\\([a-zA-Z]+)\*?/.exec(text.slice(cursor, end));
      if (!command || /^(href|url|textbf|textit|emph|underline|textsc|textsf|texttt)$/.test(command[1])) break;
      cursor += command[0].length;
      /* an icon or decoration may take arguments, e.g. \raisebox{-1pt}{\faPhone} */
      while (text[cursor] === '{' || text[cursor] === '[') {
        const close = text[cursor] === '{' ? readBraceGroup(text, cursor) : { next: text.indexOf(']', cursor) + 1 };
        if (!close || close.next <= cursor || close.next > end) break;
        cursor = close.next;
      }
      cursor = skipWhitespace(text, cursor);
    }
    if (cursor >= end) return;
    /* a whole-piece {group}: split its inside (e.g. {\small a | b}) */
    if (text[cursor] === '{') {
      const group = readBraceGroup(text, cursor);
      if (group && group.next >= end) {
        contactPieces(text, group.start, group.end, out, pending);
        return;
      }
    }
    const take = (label) => { const chosen = pending.label || label; pending.label = null; return chosen; };
    const hrefEnd = commandAt(text, cursor, 'href');
    if (hrefEnd != null) {
      const url = readBraceGroup(text, hrefEnd);
      const shown = url && readBraceGroup(text, url.next);
      if (shown && shown.next <= end) {
        const visible = visibleInner(text, shown.start, shown.end);
        const urlText = text.slice(url.start, url.end);
        out.push({ label: take(linkLabel(urlText, text.slice(visible.start, visible.end))), link: true, start: visible.start, end: visible.end, url: { start: url.start, end: url.end }, mail: /^\s*mailto:/.test(urlText) });
        return;
      }
    }
    const urlEnd = commandAt(text, cursor, 'url');
    if (urlEnd != null) {
      const url = readBraceGroup(text, urlEnd);
      if (url && url.next <= end) {
        out.push({ label: take(textLabel(text.slice(url.start, url.end))), start: url.start, end: url.end });
        return;
      }
    }
    /* \textbf{Phone:} on its own labels the next piece; \textbf{Phone:} 555 labels the rest of this one */
    const boldEnd = commandAt(text, cursor, 'textbf');
    if (boldEnd != null) {
      const bold = readBraceGroup(text, boldEnd);
      if (bold && /:\s*$/.test(text.slice(bold.start, bold.end))) {
        const label = text.slice(bold.start, bold.end).replace(/[:\s]+$/, '').replace(/\\/g, '');
        if (skipWhitespace(text, bold.next) >= end) { pending.label = label; return; }
        pending.label = label;
        readContactPiece(text, bold.next, end, out, pending);
        return;
      }
      if (bold && skipWhitespace(text, bold.next) >= end) {
        const visible = visibleInner(text, bold.start, bold.end);
        out.push({ label: take('Headline'), start: visible.start, end: visible.end });
        return;
      }
    }
    const visible = visibleInner(text, cursor, end);
    if (visible.end <= visible.start) return;
    const value = text.slice(visible.start, visible.end);
    if (/^[\\{}\s]*$/.test(value)) return;
    const guess = textLabel(value);
    /* plain words first in the line (e.g. "Senior Designer") are the headline */
    out.push({ label: take(guess === 'Contact' && !out.length ? 'Headline' : guess), start: visible.start, end: visible.end });
  }

  /* the contact block after the name: up to the next \section, environment boundary or blank line */
  function contactRegionEnd(text, start) {
    const firstContent = skipWhitespace(text, start);
    const candidates = [
      text.indexOf('\\section', start),
      text.indexOf('\\end{', start),
      text.indexOf('\\begin{', start),
      (() => { const blank = /\n[ \t]*\n/g; blank.lastIndex = firstContent; const found = blank.exec(text); return found ? found.index : -1; })(),
      Math.min(text.length, start + 800),
    ].filter((position) => position >= 0);
    return Math.min(...candidates);
  }

  /* scan the LaTeX and list every editable piece, grouped into cards */
  function scan(source) {
    const masked = source.replace(/(^|[^\\])%.*$/gm, (full, prefix) => prefix + ' '.repeat(full.length - prefix.length));
    const documentIndex = masked.indexOf('\\begin{document}');
    const scanFrom = documentIndex < 0 ? 0 : documentIndex;
    const cards = [];
    let headerCard = null;
    let currentCard = null;
    let skillsCard = null;
    let sectionName = '';
    const newCard = (kind, title) => {
      const card = { kind, title, fields: [], items: [] };
      cards.push(card);
      return card;
    };
    const makeField = (label, range, extra) => Object.assign({ label, start: range.start, end: range.end }, extra || {});
    /* add each line of a name as its own field: Name, Name (line 2), ... */
    const pushNameLines = (lines) => {
      headerCard = headerCard || newCard('card', 'Header');
      for (const line of lines) {
        const count = headerCard.fields.filter((field) => field.nameLine).length;
        headerCard.fields.push(makeField(count ? `Name (line ${count + 1})` : 'Name', line, { nameLine: true }));
      }
    };
    const hasName = () => !!(headerCard && headerCard.fields.some((field) => field.nameLine));
    /* add contact pieces (phone, email, links...) to the header card */
    const pushContacts = (pieces) => {
      headerCard = headerCard || newCard('card', 'Header');
      for (const piece of pieces) {
        if (headerCard.fields.some((field) => field.start === piece.start)) continue;
        const { label, ...rest } = piece;
        headerCard.fields.push(Object.assign({ label }, rest));
      }
    };
    const pushLink = (card, label, info) => {
      if (info.link) card.fields.push({ label, link: true, start: info.start, end: info.end, url: info.url, mail: !!info.mail });
      else card.fields.push({ label, start: info.start, end: info.end });
    };
    const projectCard = (name, tech, link) => {
      const card = currentCard = newCard('card', '');
      card.first = true;
      card.fields.push(
        { label: 'Project name', start: name.start, end: name.end },
        { label: 'Technologies', start: tech.start, end: tech.end },
      );
      pushLink(card, 'Source Code', link);
      return card;
    };
    const subheadingLabels = ['Organization / School', 'Right side, top (date or location)', 'Role / Degree', 'Right side, bottom (location or date)'];
    const inEducationSection = () => /education/i.test(sectionName);
    /* label an entry's four corners by what they hold: dates on the right top mean "Role | Date",
       otherwise it's "Organization | Location" over "Role | Date" */
    const entryLabels = (topRight, bottomRight) => {
      const topIsDate = topRight != null && looksLikeDate(masked.slice(topRight.start, topRight.end));
      const bottomIsDate = bottomRight != null && looksLikeDate(masked.slice(bottomRight.start, bottomRight.end));
      if (/referenc/i.test(sectionName)) return ['Reference', 'Reference (right)', 'Details', 'Details (right)'];
      if (inEducationSection()) return ['School', topIsDate ? 'Date' : 'Location', 'Degree', bottomIsDate || topIsDate === false ? 'Date' : 'Location'];
      if (topIsDate) return ['Role', 'Date', 'Organization', bottomIsDate ? 'Date' : 'Location'];
      return ['Organization', 'Location', 'Role', bottomIsDate ? 'Date' : 'Location'];
    };
    const commandPattern = /\\(section|resumeSubheading|resumeProjectHeading|resumeItem|entry|begin|item|href|textbf|Huge)(?![a-zA-Z])\*?/g;
    commandPattern.lastIndex = scanFrom;
    let match;
    while ((match = commandPattern.exec(masked))) {
      const command = match[1];
      const afterCommand = match.index + match[0].length;
      if (command === 'Huge') {
        const lines = !cards.some((card) => card.kind === 'sec') && bigName(masked, match.index, masked.length);
        if (lines) {
          pushNameLines(lines);
          const contactStart = lines[lines.length - 1].next;
          const contactEnd = contactRegionEnd(masked, contactStart);
          pushContacts(contactPieces(masked, contactStart, contactEnd));
          commandPattern.lastIndex = Math.max(contactStart, contactEnd);
        }
      } else if (command === 'section') {
        const range = readBraceGroup(masked, afterCommand);
        if (!range) continue;
        sectionName = masked.slice(range.start, range.end);
        const card = { kind: 'sec', fields: [makeField('Section title', range)], items: [] };
        cards.push(card);
        currentCard = card;
        skillsCard = null;
        commandPattern.lastIndex = range.next;
      } else if (command === 'entry') {
        const ranges = [];
        let cursor = afterCommand;
        for (let index = 0; index < 4; index++) {
          const range = readBraceGroup(masked, cursor);
          if (!range) {
            ranges.length = 0;
            break;
          }
          ranges.push(range);
          cursor = range.next;
        }
        if (ranges.length === 4) {
          const card = currentCard = newCard('card', '');
          card.first = true;
          ['Role', 'Date', 'Organization', 'Location'].forEach((label, index) => card.fields.push(makeField(label, ranges[index])));
          commandPattern.lastIndex = cursor;
        }
      } else if (command === 'begin') {
        const environment = readBraceGroup(masked, afterCommand);
        if (!environment) continue;
        const environmentName = masked.slice(environment.start, environment.end);
        if (environmentName !== 'tabular' && environmentName !== 'tabular*') {
          commandPattern.lastIndex = environment.next;
          continue;
        }
        let cursor = environment.next;
        if (environmentName === 'tabular*') {
          const width = readBraceGroup(masked, skipWhitespace(masked, cursor));
          if (!width) {
            commandPattern.lastIndex = environment.next;
            continue;
          }
          cursor = width.next;
        }
        const columnSpec = readBraceGroup(masked, skipWhitespace(masked, cursor));
        if (!columnSpec) {
          commandPattern.lastIndex = environment.next;
          continue;
        }
        const endTag = '\\end{' + environmentName + '}';
        const end = masked.indexOf(endTag, columnSpec.next);
        if (end < 0) {
          commandPattern.lastIndex = columnSpec.next;
          continue;
        }
        const bodyStart = columnSpec.next;
        const body = masked.slice(bodyStart, end);
        const rows = [];
        splitDelimited(body, true).forEach((row) => {
          let rowStart = bodyStart + row.start;
          let slice = body.slice(row.start, row.end);
          const leadingSpace = /^\s*\[[^\]]*\]/.exec(slice);
          if (leadingSpace) {
            rowStart += leadingSpace[0].length;
            slice = slice.slice(leadingSpace[0].length);
          }
          if (!slice.trim()) return;
          const base = rowStart;
          rows.push(splitDelimited(slice, false).map((cell) => ({ start: base + cell.start, end: base + cell.end })).filter((cell) => masked.slice(cell.start, cell.end).trim()));
        });
        let nameRow = -2;
        const contactLabel = { label: null };
        for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
          const cells = rows[rowIndex];
          const beforeSections = !cards.some((card) => card.kind === 'sec');
          /* the name, or its next line when the previous row held the name too; other cells in the row are contact details */
          if (beforeSections && (!hasName() || nameRow === rowIndex - 1)) {
            const nameCell = cells.findIndex((cell) => bigName(masked, cell.start, cell.end));
            if (nameCell >= 0) {
              const lines = bigName(masked, cells[nameCell].start, cells[nameCell].end);
              pushNameLines(lines);
              pushContacts(contactPieces(masked, lines[lines.length - 1].next, cells[nameCell].end, [], contactLabel));
              cells.forEach((cell, cellIndex) => { if (cellIndex !== nameCell) pushContacts(contactPieces(masked, cell.start, cell.end, [], contactLabel)); });
              nameRow = rowIndex;
              continue;
            }
          }
          /* rows of the header table after the name: contact details */
          if (beforeSections && hasName()) {
            cells.forEach((cell) => pushContacts(contactPieces(masked, cell.start, cell.end, [], contactLabel)));
            continue;
          }
          const firstBold = boldCell(masked, cells[0] || { start: 0, end: 0 });
          if (cells.length >= 3 && firstBold && italicCell(masked, cells[1])) {
            const link = readLink(masked, cells[2].start, cells[2].end);
            if (link) {
              const technologies = italicCell(masked, cells[1]);
              projectCard(firstBold, { start: technologies.start, end: technologies.end }, link);
              continue;
            }
          }
          if (firstBold && cells.length >= 2) {
            const colon = cells.length >= 3 && masked.slice(cells[1].start, cells[1].end).trim() === ':'
              ? (() => {
                let start = cells[2].start;
                let end = cells[2].end;
                while (start < end && /\s/.test(masked[start])) start++;
                while (end > start && /\s/.test(masked[end - 1])) end--;
                return end > start ? { start, end } : null;
              })()
              : colonItems(masked, cells[1].start, cells[1].end);
            if (colon) {
              skillsCard = skillsCard || newCard('skills', 'Technical Skills');
              skillsCard.fields.push({ label: 'Category', skill: true, labelStart: firstBold.start, labelEnd: firstBold.end, start: colon.start, end: colon.end });
              continue;
            }
          }
          const secondCell = firstBold && cells.length >= 2 && (plainCell(masked, cells[1]) || italicCell(masked, cells[1]) || boldCell(masked, cells[1]));
          if (secondCell) {
            const nextRow = rows[rowIndex + 1];
            const nextIsBold = nextRow && nextRow[0] && boldCell(masked, nextRow[0]);
            const nextFirst = nextRow && !nextIsBold && nextRow[0] && (italicCell(masked, nextRow[0]) || plainCell(masked, nextRow[0]));
            const nextSecond = nextFirst && nextRow[1] && (italicCell(masked, nextRow[1]) || plainCell(masked, nextRow[1]));
            const card = currentCard = newCard('card', '');
            card.first = true;
            const labels = nextFirst ? entryLabels(secondCell, nextSecond || null) : (looksLikeDate(masked.slice(secondCell.start, secondCell.end)) ? ['Role', 'Date'] : ['Organization', 'Location']);
            card.fields.push({ label: labels[0], start: firstBold.start, end: firstBold.end }, { label: labels[1], start: secondCell.start, end: secondCell.end });
            if (nextFirst) {
              card.fields.push({ label: labels[2], start: nextFirst.start, end: nextFirst.end });
              if (nextSecond) card.fields.push({ label: labels[3], start: nextSecond.start, end: nextSecond.end });
              rowIndex++;
            }
          }
        }
        commandPattern.lastIndex = end + endTag.length;
      } else if (command === 'item') {
        let cursor = afterCommand;
        while (cursor < masked.length && /[ \t]/.test(masked[cursor])) cursor++;
        if (masked[cursor] === '[') {
          const close = masked.indexOf(']', cursor);
          if (close > 0) cursor = close + 1;
          while (cursor < masked.length && /[ \t]/.test(masked[cursor])) cursor++;
        }
        const lineEnd = masked.indexOf('\n', cursor);
        const limit = lineEnd < 0 ? masked.length : lineEnd;
        let start = cursor;
        let end = limit;
        while (end > start && /\s/.test(masked[end - 1])) end--;
        const link = readLink(masked, start, limit);
        if (link && skipHorizontalSpace(masked)(link.next) >= end) {
          start = link.start;
          end = link.end;
        }
        const raw = masked.slice(start, end).trim();
        if (currentCard && raw && raw !== '{' && raw !== '}') {
          currentCard.items.push({ markerStart: match.index, start, end, next: limit, plain: true });
        }
        commandPattern.lastIndex = limit;
      } else if (command === 'resumeSubheading') {
        const card = currentCard = newCard('card', '');
        card.first = true;
        let cursor = afterCommand;
        for (let index = 0; index < 4; index++) {
          const range = readBraceGroup(masked, cursor);
          if (!range) break;
          card.fields.push(makeField(subheadingLabels[index], range));
          cursor = range.next;
        }
        commandPattern.lastIndex = cursor;
      } else if (command === 'resumeProjectHeading') {
        const range = readBraceGroup(masked, afterCommand);
        if (!range) continue;
        const card = currentCard = newCard('card', '');
        card.first = true;
        const inner = masked.slice(range.start, range.end);
        const projectMatch = /^(\s*\\textbf\{)([\s\S]*?)(\}\s*\$\|\$\s*\\emph\{)([\s\S]*)(\}\s*)$/.exec(inner);
        if (projectMatch) {
          const nameStart = range.start + projectMatch[1].length;
          const nameEnd = nameStart + projectMatch[2].length;
          const techStart = nameEnd + projectMatch[3].length;
          card.fields.push(
            { label: 'Project name', start: nameStart, end: nameEnd },
            { label: 'Technologies', start: techStart, end: techStart + projectMatch[4].length },
          );
        } else card.fields.push(makeField('Project heading', range));
        const dateRange = readBraceGroup(masked, range.next);
        commandPattern.lastIndex = dateRange ? dateRange.next : range.next;
      } else if (command === 'resumeItem') {
        const range = readBraceGroup(masked, afterCommand);
        if (!range) continue;
        if (currentCard) currentCard.items.push({ markerStart: match.index, start: range.start, end: range.end, next: range.next });
        commandPattern.lastIndex = range.next;
      } else if (command === 'href') {
        const urlRange = readBraceGroup(masked, afterCommand);
        if (!urlRange) continue;
        const textRange = readBraceGroup(masked, urlRange.next);
        if (!textRange) continue;
        const inner = masked.slice(textRange.start, textRange.end);
        let textStart = textRange.start;
        let textEnd = textRange.end;
        if (/^\s*\\underline\{/.test(inner)) {
          textStart = textRange.start + inner.indexOf('{') + 1;
          textEnd = textRange.start + inner.lastIndexOf('}');
        }
        const before = masked.slice(Math.max(scanFrom, match.index - 25), match.index);
        const iconMatch = before.match(/fa(Envelope|Linkedin|Github)/g);
        const label = iconMatch ? { faEnvelope: 'Email', faLinkedin: 'LinkedIn', faGithub: 'GitHub' }[iconMatch[iconMatch.length - 1]] : 'Link';
        const card = cards.some((entry) => entry.kind === 'sec') ? (currentCard || newCard('card', 'Links')) : (headerCard = headerCard || newCard('card', 'Header'));
        card.fields.push({
          label,
          link: true,
          start: textStart,
          end: textEnd,
          url: { start: urlRange.start, end: urlRange.end },
          mail: /^\s*mailto:/.test(masked.slice(urlRange.start, urlRange.end)),
        });
        commandPattern.lastIndex = textRange.next;
      } else if (command === 'textbf') {
        const project = readProjectLine(masked, match.index);
        if (project) {
          projectCard(project.name, project.tech, project.link);
          commandPattern.lastIndex = project.next;
          continue;
        }
        const role = readRoleLine(masked, match.index);
        if (role) {
          const degree = readDegreeLine(masked, role.next);
          const card = currentCard = newCard('card', '');
          card.first = true;
          const labels = degree ? entryLabels(role.date, degree.date) : (looksLikeDate(masked.slice(role.date.start, role.date.end)) ? ['Role', 'Date'] : ['Organization', 'Location']);
          card.fields.push(
            { label: labels[0], start: role.role.start, end: role.role.end },
            { label: labels[1], start: role.date.start, end: role.date.end },
          );
          if (degree) {
            card.fields.push({ label: labels[2], start: degree.degree.start, end: degree.degree.end });
            if (degree.date) card.fields.push({ label: labels[3], start: degree.date.start, end: degree.date.end });
            commandPattern.lastIndex = degree.next;
          } else {
            commandPattern.lastIndex = role.next;
          }
          continue;
        }
        const range = readBraceGroup(masked, afterCommand);
        if (!range) continue;
        const nextGroup = readBraceGroup(masked, range.next);
        if (nextGroup && masked[nextGroup.start] === ':') {
          skillsCard = skillsCard || newCard('skills', 'Technical Skills');
          let valueStart = nextGroup.start + 1;
          while (valueStart < nextGroup.end && /\s/.test(masked[valueStart])) valueStart++;
          skillsCard.fields.push({ label: 'Category', skill: true, labelStart: range.start, labelEnd: range.end, start: valueStart, end: nextGroup.end });
          commandPattern.lastIndex = nextGroup.next;
        } else {
          const lineEnd = masked.indexOf('\n', range.next);
          const limit = lineEnd < 0 ? masked.length : lineEnd;
          const colon = colonItems(masked, range.next, limit);
          if (colon && masked.slice(range.next, colon.start).includes('&')) {
            skillsCard = skillsCard || newCard('skills', 'Technical Skills');
            skillsCard.fields.push({ label: 'Category', skill: true, labelStart: range.start, labelEnd: range.end, start: colon.start, end: colon.end });
            commandPattern.lastIndex = colon.end;
          }
        }
      }
    }
    return cards;
  }

  /* Field text is shown without LaTeX markup: \textbf{x} as **x**, \textit{x} / \emph{x} as *x*,
     and escaped characters (\& \% \# \_ \$) as plain characters. Typing converts it all back.
     Other commands (e.g. \href{...}{...}) and real math ($x^2$) are shown and kept as they are. */
  const PROTECTED = /\\[a-zA-Z]+\*?(?:\[[^\]]*\])?(?:\{[^{}]*\})*|\$(?:[^$\n]*[\\^_{}][^$\n]*|\s*[|·•=<>~+\-*/]\s*)\$/y;

  function readFieldText(source, start, end) {
    const text = source.slice(start, end);
    let out = '';
    for (let index = 0; index < text.length;) {
      const style = /^\\(textbf|textit|emph)\{([^{}]*)\}/.exec(text.slice(index));
      if (style) {
        const marker = style[1] === 'textbf' ? '**' : '*';
        out += marker + style[2].replace(/\\([&%#_$])/g, '$1') + marker;
        index += style[0].length;
        continue;
      }
      if (text[index] === '\\' && /[&%#_$]/.test(text[index + 1] || '')) {
        out += text[index + 1];
        index += 2;
        continue;
      }
      PROTECTED.lastIndex = index;
      const kept = PROTECTED.exec(text);
      if (kept && kept[0].length) {
        out += kept[0];
        index += kept[0].length;
        continue;
      }
      out += text[index++];
    }
    return out;
  }

  function escapeSpecials(value) {
    let out = '';
    for (let index = 0; index < value.length;) {
      if (value[index] === '\\' && /[&%#_${}]/.test(value[index + 1] || '')) {
        out += value.slice(index, index + 2);
        index += 2;
        continue;
      }
      PROTECTED.lastIndex = index;
      const kept = PROTECTED.exec(value);
      if (kept && kept[0].length) {
        out += kept[0];
        index += kept[0].length;
        continue;
      }
      const character = value[index++];
      out += /[&%#_$]/.test(character) ? '\\' + character : character;
    }
    return out
      .replace(/\*\*([^*\n]+?)\*\*/g, '\\textbf{$1}')
      .replace(/(^|[^*\w])\*([^*\s][^*\n]*?)\*(?![*\w])/g, '$1\\textit{$2}');
  }

  function bracesAreBalanced(value) {
    let depth = 0;
    for (let index = 0; index < value.length; index++) {
      const character = value[index];
      if (character === '\\') {
        index++;
        continue;
      }
      if (character === '{') depth++;
      else if (character === '}' && --depth < 0) return false;
    }
    return depth === 0;
  }

  const escapeAttribute = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const inputMarkup = (cardIndex, fieldIndex, part, label, value) => `<label>${label}</label><input data-c="${cardIndex}" data-f="${fieldIndex}" data-p="${part}" value="${escapeAttribute(value)}">`;

  function buildForm() {
    const form = select('#form');
    const source = sourceBox().value;
    const scrollTop = form.scrollTop;
    model = scan(source);
    if (!model.length) {
      form.innerHTML = '<p class="note">No editable fields were detected. This form works best with the resume template (name, links, sections, entries, bullets, skills). Use the LaTeX tab to edit this file directly.</p>';
      return;
    }
    let html = '';
    model.forEach((card, cardIndex) => {
      const bulletLines = (entry, index) => {
        let markup = '';
        entry.items.forEach((item, itemIndex) => {
          markup += `${itemIndex ? '' : '<label>Bullet points</label>'}<div class="row"><textarea class="form-ta" rows="2" data-c="${index}" data-i="${itemIndex}">${escapeAttribute(readFieldText(source, item.start, item.end))}</textarea><button class="x" data-del="${index},${itemIndex}" title="Remove bullet">×</button></div>`;
        });
        if (entry.items.length) markup += `<button class="add" data-add="${index}">+ Add bullet</button>`;
        return markup;
      };
      if (card.kind === 'sec') {
        html += `<h3>Section</h3><div class="card">${inputMarkup(cardIndex, 0, '', 'Section title', readFieldText(source, card.fields[0].start, card.fields[0].end))}${bulletLines(card, cardIndex)}</div>`;
        return;
      }
      const firstField = card.fields[0];
      const title = card.first && firstField ? readFieldText(source, firstField.start, firstField.end).replace(/\*+/g, '') : card.title;
      html += `<div class="card"><div class="ttl">${escapeAttribute(title || 'Entry')}</div>`;
      card.fields.forEach((field, fieldIndex) => {
        if (field.skill) html += `<div class="two"><div>${inputMarkup(cardIndex, fieldIndex, 'l', 'Category', readFieldText(source, field.labelStart, field.labelEnd))}</div><div>${inputMarkup(cardIndex, fieldIndex, 'v', 'Items', readFieldText(source, field.start, field.end))}</div></div>`;
        else if (field.link) html += field.mail
          ? inputMarkup(cardIndex, fieldIndex, 't', field.label, readFieldText(source, field.start, field.end))
          : `<div class="two eq"><div>${inputMarkup(cardIndex, fieldIndex, 't', field.label + ' text', readFieldText(source, field.start, field.end))}</div><div>${inputMarkup(cardIndex, fieldIndex, 'u', field.label + ' URL', source.slice(field.url.start, field.url.end))}</div></div>`;
        else html += inputMarkup(cardIndex, fieldIndex, '', field.label, readFieldText(source, field.start, field.end));
      });
      html += bulletLines(card, cardIndex);
      html += '</div>';
    });
    form.innerHTML = html;
    form.scrollTop = scrollTop;
    form.querySelectorAll('textarea.form-ta').forEach((textarea) => {
      textarea.style.height = Math.max(54, textarea.scrollHeight + 2) + 'px';
    });
  }

  function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      updatingFromForm = true;
      try {
        build();
      } finally {
        updatingFromForm = false;
      }
    }, 120);
  }

  const sameStructure = (previous, next) => previous.length === next.length && previous.every((card, index) => card.kind === next[index].kind && card.fields.length === next[index].fields.length && card.items.length === next[index].items.length);

  select('#form').addEventListener('input', (event) => {
    const target = event.target;
    if (target.dataset.c === undefined) return;
    const card = model[+target.dataset.c];
    const value = target.value;
    const part = target.dataset.p;
    const replacements = [];
    const escapedValue = part === 'u' ? value : escapeSpecials(value);
    if (part !== 'u' && !bracesAreBalanced(escapedValue)) {
      target.classList.add('bad');
      return;
    }
    target.classList.remove('bad');
    if (target.dataset.i !== undefined) {
      const item = card.items[+target.dataset.i];
      replacements.push([item.start, item.end, escapedValue]);
      target.style.height = Math.max(54, target.scrollHeight + 2) + 'px';
    } else {
      const field = card.fields[+target.dataset.f];
      if (field.skill) replacements.push(part === 'l' ? [field.labelStart, field.labelEnd, escapedValue] : [field.start, field.end, escapedValue]);
      else if (field.link) {
        if (part === 'u') replacements.push([field.url.start, field.url.end, value]);
        else {
          replacements.push([field.start, field.end, escapedValue]);
          if (field.mail) replacements.push([field.url.start, field.url.end, 'mailto:' + value]);
        }
      } else replacements.push([field.start, field.end, escapedValue]);
    }
    replacements.sort((left, right) => right[0] - left[0]);
    let source = sourceBox().value;
    replacements.forEach(([start, end, replacement]) => {
      source = source.slice(0, start) + replacement + source.slice(end);
    });
    sourceBox().value = source;
    const previous = model;
    const next = scan(source);
    if (sameStructure(previous, next)) {
      model = next;
      schedulePreview();
    } else {
      buildForm();
      schedulePreview();
    }
  });

  select('#form').addEventListener('click', (event) => {
    const deleteButton = event.target.closest('[data-del]');
    const addButton = event.target.closest('[data-add]');
    let source = sourceBox().value;
    if (deleteButton) {
      const [cardIndex, itemIndex] = deleteButton.dataset.del.split(',').map(Number);
      const item = model[cardIndex].items[itemIndex];
      let start = item.markerStart;
      while (start > 0 && /[ \t]/.test(source[start - 1])) start--;
      if (source[start - 1] === '\n') start--;
      sourceBox().value = source.slice(0, start) + source.slice(item.next);
      build();
    } else if (addButton) {
      const cardIndex = +addButton.dataset.add;
      const card = model[cardIndex];
      const lastItem = card.items[card.items.length - 1];
      const lineStart = source.lastIndexOf('\n', lastItem.markerStart - 1) + 1;
      const prefix = source.slice(lineStart, lastItem.markerStart);
      const indent = /^\s*$/.test(prefix) ? prefix : '        ';
      const newItem = lastItem.plain ? '\\item New bullet point' : '\\resumeItem{New bullet point}';
      sourceBox().value = source.slice(0, lastItem.next) + '\n' + indent + newItem + source.slice(lastItem.next);
      build();
      const textarea = select(`#form textarea[data-c="${cardIndex}"][data-i="${card.items.length}"]`);
      if (textarea) {
        textarea.focus();
        textarea.select();
      }
    }
  });

  /* tabs */
  const editor = select('#ed');
  select('#tf').onclick = () => {
    editor.classList.add('fields');
    select('#tf').classList.add('on');
    select('#tr').classList.remove('on');
  };
  select('#tr').onclick = () => {
    editor.classList.remove('fields');
    select('#tr').classList.add('on');
    select('#tf').classList.remove('on');
  };

  /* keep the form in sync when the file changes any other way (upload, sample, raw edits) */
  const renderPreview = build;
  build = function () {
    renderPreview();
    if (!updatingFromForm) buildForm();
  };

  /* Save .tex button */
  const saveButton = document.createElement('button');
  saveButton.textContent = 'Save .tex';
  saveButton.onclick = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([sourceBox().value], { type: 'text/plain' }));
    link.download = (select('#fn').textContent || 'resume.tex').replace(/^(?!.*\.tex$)(.*)$/, '$1.tex');
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  select('#more').append(saveButton);

  buildForm();
})();
