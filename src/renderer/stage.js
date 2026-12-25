// Small helpers shared by all tools.

export function setStage(name) {
  document.body.dataset.stage = name;
}

export function el(tag, props = {}, ...children) {
  const { aria, ...rest } = props;
  const e = Object.assign(document.createElement(tag), rest);
  for (const [k, v] of Object.entries(aria ?? {})) e.setAttribute(k === 'role' ? k : `aria-${k}`, v);
  e.append(...children);
  return e;
}
