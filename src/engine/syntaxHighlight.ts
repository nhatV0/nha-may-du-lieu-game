export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const PY_TOKEN_REGEX =
  /(#.*$)|(&quot;[^&]*?&quot;|'[^']*?')|((?:while|for|if|elif|else|in|def|return|global|True|False|and|or|not))|((?:print|input|int|float|str|len|range|type|append|remove|insert|clear|split|join|find))|(\d+(?:\.\d+)?)|(<=|>=|==|!=|\+=|-=|[=+\-*/:%()[\],.])/gm;

export function highlightPython(raw: string): string {
  const escaped = escapeHtml(raw);
  return escaped.replace(PY_TOKEN_REGEX, (match, cmt, str, kw, fn, num, op) => {
    if (cmt) return `<span class="tok-cmt">${cmt}</span>`;
    if (str) return `<span class="tok-str">${str}</span>`;
    if (kw) return `<span class="tok-kw">${kw}</span>`;
    if (fn) return `<span class="tok-fn">${fn}</span>`;
    if (num) return `<span class="tok-num">${num}</span>`;
    if (op) return `<span class="tok-op">${op}</span>`;
    return match;
  });
}
