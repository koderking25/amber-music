// The few bits of Node's "path" module the shared organizer uses, for the browser (POSIX paths only).
const norm = (parts) => { const out = []; for (const p of parts) { if (!p || p === '.') continue; if (p === '..') out.pop(); else out.push(p); } return out; };
const basename = (p, ext) => { const b = String(p).replace(/\/+$/, '').split('/').pop() || ''; return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b; };
const dirname = (p) => { const s = String(p).replace(/\/+$/, ''); const i = s.lastIndexOf('/'); return i > 0 ? s.slice(0, i) : i === 0 ? '/' : '.'; };
const join = (...ps) => { const abs = String(ps[0] || '').startsWith('/'); return (abs ? '/' : '') + norm(ps.join('/').split('/')).join('/'); };
const relative = (from, to) => {
  const a = norm(String(from).split('/')), b = norm(String(to).split('/'));
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return [...Array(a.length - i).fill('..'), ...b.slice(i)].join('/');
};
const extname = (p) => { const b = basename(p); const i = b.lastIndexOf('.'); return i > 0 ? b.slice(i) : ''; };
export default { basename, dirname, join, relative, extname, sep: '/' };
export { basename, dirname, join, relative, extname };
