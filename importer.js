/* Import from image: a guided hand-off to an AI chatbot.
   The user adds a screenshot, copies the prompt, converts it in a chatbot of their choice,
   then pastes the LaTeX back here. Nothing is uploaded by this page: the image stays in the browser. */
(function () {
  /* The prompt sent to the chatbot. It asks for the layout CV Studio's Fields tab understands best,
     so every part of the result can be edited with form fields. Edit freely. */
  const PROMPT = String.raw`Convert the attached resume/CV image into a complete LaTeX document that compiles with pdflatex.

Copy every piece of text exactly as it appears in the image: do not add, remove, summarize or invent anything. Keep the original section order and headings.

Use exactly this structure, so the file works in a form-based LaTeX resume editor:

1. Preamble: \documentclass[10pt]{article} with only these packages: geometry (margin=0.6in), xcolor, titlesec, enumitem, hyperref. Add \pagestyle{empty} and \setlength{\parindent}{0pt}. Do not define custom commands (\newcommand) and do not use other packages, icons or images.

2. Header, at the top of the document:
\begin{tabular*}{\textwidth}{@{}l@{\extracolsep{\fill}}r@{}}
  {\Huge \textbf{FULL NAME}} & \\
  Job Title | Phone | \href{mailto:EMAIL}{EMAIL} | Location & \\
\end{tabular*}
Put any links (LinkedIn, website, GitHub) in the contact line as \href{URL}{visible text}. Leave out anything that is not in the image.

3. Every section heading uses \section{Heading}.

4. Every job, school or project entry is its own table, with the dates in italics on the right:
\begin{tabular*}{\textwidth}{@{}l@{\extracolsep{\fill}}r@{}}
  \textbf{Role or Degree} & \textit{Start -- End} \\
  Organization or School & Location \\
\end{tabular*}
If there is no location, leave that cell empty. Put a short description line, if any, directly under the table, and bullet points in an itemize environment:
\begin{itemize}
  \item ...
\end{itemize}

5. Skills, languages, tools and similar lists: use an itemize list, one item per line. For a labelled group, write \item \textbf{Label:} items.

6. Plain paragraphs (profile, summary) are plain text under their \section.

7. Escape special characters: \&, \%, \$, \#, \_. Use -- for date ranges.

Reply with only the complete LaTeX code in a single code block, from \documentclass to \end{document}, and nothing else.`;

  const CHATBOTS = [
    { name: 'ChatGPT', url: 'https://chatgpt.com/' },
    { name: 'Claude', url: 'https://claude.ai/new' },
    { name: 'Gemini', url: 'https://gemini.google.com/app' },
  ];

  const select = (query) => document.querySelector(query);
  const dialog = select('#imp');
  let imageBlob = null;
  let imageUrl = null;

  select('#imp-prompt-text').textContent = PROMPT;
  select('#imp-bots').innerHTML = CHATBOTS.map((bot) =>
    `<a class="btn" href="${bot.url}" target="_blank" rel="noopener noreferrer">${bot.name} ↗</a>`).join('');

  /* flash a short confirmation on a button, then restore its label */
  function flash(button, text) {
    const label = button.dataset.label || (button.dataset.label = button.textContent);
    button.textContent = text;
    clearTimeout(button.flashTimer);
    button.flashTimer = setTimeout(() => { button.textContent = label; }, 1800);
  }

  function setStatus(text, isError) {
    const status = select('#imp-status');
    status.textContent = text;
    status.classList.toggle('bad', !!isError);
  }

  function showImage(file) {
    if (!file || !file.type.startsWith('image/')) {
      setStatus('That file isn’t an image. Choose a PNG, JPG or WebP screenshot.', true);
      return;
    }
    imageBlob = file;
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    imageUrl = URL.createObjectURL(file);
    select('#imp-thumb').src = imageUrl;
    select('#imp-drop').classList.add('has');
    select('#imp-name').textContent = file.name || 'Pasted image';
    setStatus('');
  }

  /* open the dialog, optionally with an image already chosen (e.g. dropped on the page) */
  function openImport(file) {
    if (file) showImage(file);
    if (!dialog.open) dialog.showModal();
  }
  window.openImageImport = openImport;

  select('#img').onclick = () => openImport();
  select('#imp-close').onclick = () => dialog.close();
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });

  /* step 1: choose, drop or paste a screenshot */
  select('#imp-pick').onclick = () => select('#imp-file').click();
  select('#imp-file').onchange = (event) => { showImage(event.target.files[0]); event.target.value = ''; };
  const drop = select('#imp-drop');
  drop.addEventListener('dragover', (event) => { event.preventDefault(); event.stopPropagation(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (event) => {
    event.preventDefault();
    event.stopPropagation();
    drop.classList.remove('over');
    showImage(event.dataTransfer.files[0]);
  });
  dialog.addEventListener('paste', (event) => {
    if (event.target === select('#imp-latex')) return;
    const item = [...(event.clipboardData?.items || [])].find((entry) => entry.type.startsWith('image/'));
    if (item) { event.preventDefault(); showImage(item.getAsFile()); }
  });

  /* copy the screenshot as PNG, so it can be pasted straight into the chatbot */
  const copyImageButton = select('#imp-copy-img');
  if (!window.ClipboardItem || !navigator.clipboard?.write) copyImageButton.hidden = true;
  async function toPng(blob) {
    if (blob.type === 'image/png') return blob;
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  }
  copyImageButton.onclick = async () => {
    if (!imageBlob) { setStatus('Add a screenshot first.', true); return; }
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': await toPng(imageBlob) })]);
      flash(copyImageButton, 'Image copied ✓');
    } catch (error) {
      setStatus('Your browser blocked copying the image. Attach the file in the chatbot instead.', true);
    }
  };

  /* step 2: copy the prompt */
  select('#imp-copy').onclick = async (event) => {
    try {
      await navigator.clipboard.writeText(PROMPT);
      flash(event.target, 'Prompt copied ✓');
    } catch (error) {
      select('#imp-details').open = true;
      setStatus('Your browser blocked copying. Select the prompt text below and copy it by hand.', true);
    }
  };

  /* step 4: paste the LaTeX back and open it in the editor */
  function extractLatex(text) {
    const fenced = /```[a-zA-Z]*\s*\n([\s\S]*?)```/.exec(text);
    if (fenced && /\\begin\{document\}/.test(fenced[1])) text = fenced[1];
    const start = text.indexOf('\\documentclass');
    const endTag = '\\end{document}';
    const end = text.lastIndexOf(endTag);
    if (start >= 0 && end > start) text = text.slice(start, end + endTag.length);
    return text.trim();
  }

  select('#imp-paste').onclick = async () => {
    try {
      select('#imp-latex').value = await navigator.clipboard.readText();
      setStatus('');
    } catch (error) {
      select('#imp-latex').focus();
      setStatus('Your browser blocked reading the clipboard. Click in the box and press Ctrl+V (⌘V on Mac).', true);
    }
  };

  select('#imp-open').onclick = () => {
    const latex = extractLatex(select('#imp-latex').value);
    if (!latex) { setStatus('Paste the LaTeX from the chatbot first.', true); return; }
    if (!/\\begin\{document\}/.test(latex)) {
      setStatus('That doesn’t look like a full LaTeX document (no \\begin{document}). Copy the chatbot’s whole code block.', true);
      return;
    }
    select('#src').value = latex;
    select('#fn').textContent = imageBlob && imageBlob.name ? imageBlob.name.replace(/\.[^.]+$/, '') + '.tex' : 'imported.tex';
    build();
    dialog.close();
    select('#imp-latex').value = '';
    setStatus('');
  };
})();
