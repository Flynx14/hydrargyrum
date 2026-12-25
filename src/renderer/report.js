// Report for the police: a single HTML file that every browser can open and print.
const clean = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export async function fingerprint(buffer) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** r: { file, size, hash, facts, result, list, clues, picture, notes: { what, when, where }, made } */
export function buildReport(r) {
  const row = (name, value) => (value ? `<tr><th>${clean(name)}</th><td>${clean(value).replace(/\n/g, '<br>')}</td></tr>` : '');
  const stored = r.facts.place
    ? 'The original file contains the exact place where it was recorded. The police can read it from the file, so hand over the file unchanged.'
    : r.moving
      ? 'Not checked. Video files can contain the exact place and time, so hand over the file unchanged.'
      : 'No place is stored in the file.';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Location report</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;color:#1d2830}h1{font-size:30px}h2{font-size:20px;margin-top:32px}table{border-collapse:collapse;width:100%}th,td{text-align:left;vertical-align:top;padding:6px 12px 6px 0;border-bottom:1px solid #d5d9dc}th{width:34%}td{overflow-wrap:anywhere}img{max-width:100%}</style></head><body>
<h1>Location report</h1>
<p>Made with Hydrargyrum on ${clean(r.made)}. The location below is a computer estimate and can be wrong. It is a hint for investigators, not evidence.</p>
<h2>What the witness says</h2>
<table>${row('What happened', r.notes.what || 'Not filled in')}${row('When', r.notes.when)}${row('Known about the place', r.notes.where)}</table>
<h2>Estimated location</h2>
<table>${row('Result', r.result)}${row('Most likely countries', r.list)}${row('Clues on signs', r.clues || 'No readable clues')}</table>
<h2>The original file</h2>
<table>${row('Name', r.file)}${row('Size', `${r.size.toLocaleString('en')} bytes`)}${row('SHA-256', r.hash)}${row('Stored time', r.facts.time)}${row('Stored device', r.facts.device)}${row('Stored place', stored)}</table>
<p>The SHA-256 value shows whether a copy is identical to the file that was analysed.</p>
<h2>Picture that was analysed</h2>
<img alt="Analysed picture" src="${r.picture}">
<h2>What to do next</h2>
<ul><li>If someone is in danger, call the emergency number: 112 in the EU, 911 in the US.</li><li>Give the police the original file, not a screenshot or a copy sent through a messenger.</li><li>Do not post the picture online and do not confront anyone yourself.</li></ul>
</body></html>`;
}
