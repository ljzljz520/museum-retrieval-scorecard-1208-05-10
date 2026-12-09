// 旭日分层图：中心=整卷，内环=馆，外环=每题状态。
const STATUS_COLOR = { hit: '#1e8449', nomatch: '#ca6f1e', missing: '#7f8c8d' };
const INST_COLOR = { GUG: '#b03a2e', SHG: '#1f618d', NJB: '#117a65', SXB: '#9c640c', HNB: '#6c3483' };

function arcPath(cx, cy, r0, r1, a0, a1) {
  const p = (r, a) => `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${p(r1, a0)} A${r1},${r1} 0 ${large} 1 ${p(r1, a1)} L${p(r0, a1)} A${r0},${r0} 0 ${large} 0 ${p(r0, a0)} Z`;
}

export function renderSunburst(container, tree, { onInst, onQuestion } = {}) {
  const size = 460, cx = size / 2, cy = size / 2;
  const R0 = 62, R1 = 118, R2 = 168;
  const svg = [`<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">`];
  const totalLeaves = tree.children.reduce((a, c) => a + (c.children?.length || 1), 0) || 1;
  const FULL = Math.PI * 2 - 1e-4; // 整圆弧起止点重合会退化，留一丝缝隙
  let angle = -Math.PI / 2;
  for (const inst of tree.children) {
    const leaves = inst.children?.length || 1;
    const span = Math.min((leaves / totalLeaves) * Math.PI * 2, FULL);
    const a1 = angle + span;
    svg.push(`<path class="inst-arc" data-inst="${inst.name}" d="${arcPath(cx, cy, R0, R1, angle, a1)}" fill="${INST_COLOR[inst.name] || '#566573'}"><title>${inst.label || inst.name} 命中 ${inst.hit}/${inst.total}</title></path>`);
    const mid = (angle + a1) / 2;
    const lr = (R0 + R1) / 2;
    svg.push(`<text x="${cx + lr * Math.cos(mid)}" y="${cy + lr * Math.sin(mid)}" fill="#fff" font-size="11" text-anchor="middle" dominant-baseline="middle" pointer-events="none">${inst.name}</text>`);
    if (inst.children) {
      const qSpan = span / inst.children.length;
      inst.children.forEach((q, i) => {
        const q0 = angle + i * qSpan, q1 = q0 + qSpan;
        svg.push(`<path class="q-arc" data-inst="${inst.name}" data-qid="${q.qid}" d="${arcPath(cx, cy, R1, R2, q0, q1)}" fill="${STATUS_COLOR[q.status] || '#999'}"><title>${inst.name} ${q.qid} ${q.status}${q.top1 ? ' top1=' + q.top1 : ''}</title></path>`);
      });
    }
    angle = a1;
  }
  svg.push(`<circle cx="${cx}" cy="${cy}" r="${R0 - 4}" fill="#fdfefe" stroke="#d5dbdb"/>`);
  svg.push(`<text x="${cx}" y="${cy - 8}" fill="#212f3c" font-size="20" font-weight="700" text-anchor="middle">${tree.hit}/${tree.total}</text>`);
  svg.push(`<text x="${cx}" y="${cy + 14}" fill="#707b7c" font-size="11" text-anchor="middle">总命中</text>`);
  svg.push('</svg>');
  container.innerHTML = svg.join('');
  container.querySelectorAll('.inst-arc').forEach((el) =>
    el.addEventListener('click', () => onInst && onInst(el.dataset.inst))
  );
  container.querySelectorAll('.q-arc').forEach((el) =>
    el.addEventListener('click', () => onQuestion && onQuestion(el.dataset.inst, el.dataset.qid))
  );
}
