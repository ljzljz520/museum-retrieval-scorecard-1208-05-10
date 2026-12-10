// 盲展配图：按题材 motif 生成确定性抽象线描 SVG。
// 硬性约束：SVG 内不写任何文字（无 <title>/<text>/metadata 答案），
// 因此封签样本的答案名称不可能从配图渠道泄漏。

function escId(s) {
  return String(s).replace(/[^A-Za-z0-9_-]/g, '_');
}

function motifShape(motif, p) {
  // palette 约定：[主题色 main, 浅底 bg, 墨色 ink]
  const [main, bg, ink] = p;
  const dark = ink;
  const mid = main;
  const light = bg;
  const stroke = dark;
  switch (motif) {
    case 'ding': // 鼎：腹身 + 立耳 + 三足
      return `
        <path d="M210 210 h220 l-18 96 a92 92 0 0 1 -184 0 z" fill="${mid}" stroke="${stroke}" stroke-width="6"/>
        <path d="M232 210 v-46 a26 26 0 0 1 52 0 v46" fill="none" stroke="${stroke}" stroke-width="6"/>
        <path d="M376 210 v-46 a26 26 0 0 1 52 0 v46" fill="none" stroke="${stroke}" stroke-width="6"/>
        <path d="M236 306 l-26 78 M404 306 l26 78 M320 318 v70" stroke="${stroke}" stroke-width="8" stroke-linecap="round"/>
        <path d="M250 244 q70 26 140 0 M258 276 q62 22 124 0" fill="none" stroke="${light}" stroke-width="5"/>`;
    case 'jia': // 斝：侈口 + 三足 + 柱
      return `
        <path d="M220 150 h200 l-24 60 h-152 z" fill="${mid}" stroke="${stroke}" stroke-width="6"/>
        <path d="M244 210 h152 l-14 92 a64 64 0 0 1 -124 0 z" fill="${mid}" stroke="${stroke}" stroke-width="6"/>
        <path d="M250 150 v-40 M390 150 v-40" stroke="${stroke}" stroke-width="8" stroke-linecap="round"/>
        <path d="M262 300 l-30 84 M378 300 l30 84 M320 306 v80" stroke="${stroke}" stroke-width="8" stroke-linecap="round"/>
        <circle cx="320" cy="252" r="26" fill="none" stroke="${light}" stroke-width="5"/>`;
    case 'zun': // 兽形尊
      return `
        <ellipse cx="320" cy="270" rx="120" ry="78" fill="${mid}" stroke="${stroke}" stroke-width="6"/>
        <path d="M250 210 q-40 -70 10 -96 q40 -18 60 26" fill="${mid}" stroke="${stroke}" stroke-width="6"/>
        <circle cx="286" cy="150" r="7" fill="${stroke}"/>
        <path d="M268 176 l-22 18 M300 172 l18 22" stroke="${stroke}" stroke-width="6" stroke-linecap="round"/>
        <path d="M232 330 l-14 52 M408 330 l14 52 M290 344 l-6 44 M350 344 l6 44" stroke="${stroke}" stroke-width="8" stroke-linecap="round"/>
        <path d="M250 262 q70 30 140 0" fill="none" stroke="${light}" stroke-width="5"/>`;
    case 'bell': // 铙：合瓦形腔体 + 甬
      return `
        <path d="M250 120 h140 l34 220 q-104 40 -208 0 z" fill="${mid}" stroke="${stroke}" stroke-width="6"/>
        <rect x="306" y="60" width="28" height="64" rx="10" fill="${mid}" stroke="${stroke}" stroke-width="6"/>
        <path d="M278 200 q42 26 84 0 M270 250 q50 30 100 0 M264 300 q56 32 112 0" fill="none" stroke="${light}" stroke-width="5"/>`;
    case 'vase': // 瓶/壶：梅瓶/玉壶春轮廓
      return `
        <path d="M296 96 h48 v40 q52 26 52 96 q0 96 -76 118 q-76 -22 -76 -118 q0 -70 52 -96 z"
          fill="${mid}" stroke="${stroke}" stroke-width="6"/>
        <path d="M272 210 q48 24 96 0 M268 258 q52 26 104 0" fill="none" stroke="${light}" stroke-width="5"/>
        <ellipse cx="320" cy="350" rx="64" ry="14" fill="${stroke}" opacity="0.25"/>`;
    case 'cup': // 小杯 + 鸡趣抽象点线
      return `
        <path d="M232 190 h176 l-20 120 a70 70 0 0 1 -136 0 z" fill="${mid}" stroke="${stroke}" stroke-width="6"/>
        <ellipse cx="320" cy="190" rx="88" ry="18" fill="${light}" stroke="${stroke}" stroke-width="6"/>
        <circle cx="292" cy="252" r="16" fill="none" stroke="${stroke}" stroke-width="5"/>
        <path d="M308 252 q22 -10 34 6 M286 272 q-14 14 -30 8" fill="none" stroke="${stroke}" stroke-width="5" stroke-linecap="round"/>
        <circle cx="356" cy="268" r="9" fill="${stroke}" opacity="0.7"/>
        <path d="M250 330 h140" stroke="${stroke}" stroke-width="8" stroke-linecap="round"/>`;
    case 'bowl': // 洗/盏：碗形 + 开片/兔毫纹
      return `
        <path d="M190 210 h260 q-18 128 -130 132 q-112 -4 -130 -132 z" fill="${mid}" stroke="${stroke}" stroke-width="6"/>
        <ellipse cx="320" cy="210" rx="130" ry="26" fill="${light}" stroke="${stroke}" stroke-width="6"/>
        <path d="M240 236 q10 40 -6 78 M286 240 q4 44 -10 86 M330 240 q0 46 -4 90 M374 240 q-4 44 10 86 M416 236 q-10 40 6 78"
          fill="none" stroke="${stroke}" stroke-width="4" opacity="0.75"/>`;
    case 'scroll': // 卷轴画
      return `
        <rect x="170" y="120" width="300" height="200" rx="6" fill="${light}" stroke="${stroke}" stroke-width="6"/>
        <rect x="150" y="104" width="36" height="232" rx="16" fill="${mid}" stroke="${stroke}" stroke-width="6"/>
        <rect x="454" y="104" width="36" height="232" rx="16" fill="${mid}" stroke="${stroke}" stroke-width="6"/>
        <path d="M196 270 q60 -90 120 -20 q60 70 154 -30" fill="none" stroke="${stroke}" stroke-width="5"/>
        <circle cx="392" cy="168" r="18" fill="${mid}" stroke="${stroke}" stroke-width="4"/>`;
    case 'jade': // 玉璧/玉舞人抽象：璧环 + 舞人曲线
      return `
        <circle cx="320" cy="230" r="104" fill="${mid}" stroke="${stroke}" stroke-width="6"/>
        <circle cx="320" cy="230" r="40" fill="${light}" stroke="${stroke}" stroke-width="6"/>
        <path d="M320 330 q-10 30 0 58 M320 352 q-34 6 -44 34 M320 352 q34 6 44 34" fill="none" stroke="${stroke}" stroke-width="7" stroke-linecap="round"/>`;
    case 'figure': // 陶俑/仕女/说唱：人形剪影
      return `
        <circle cx="320" cy="150" r="42" fill="${mid}" stroke="${stroke}" stroke-width="6"/>
        <path d="M278 140 q42 -58 84 0 q-6 -26 -42 -26 q-36 0 -42 26 z" fill="${stroke}" opacity="0.85"/>
        <path d="M320 192 q-70 14 -78 120 q78 30 156 0 q-8 -106 -78 -120 z" fill="${mid}" stroke="${stroke}" stroke-width="6"/>
        <path d="M258 240 q-34 20 -40 64 M382 240 q34 20 40 64" fill="none" stroke="${stroke}" stroke-width="8" stroke-linecap="round"/>`;
    case 'camel': // 骆驼 + 乐俑
      return `
        <path d="M180 300 q-6 -70 40 -78 q10 -52 52 -40 q26 -30 64 -4 q40 -14 52 34 q46 8 40 88 z"
          fill="${mid}" stroke="${stroke}" stroke-width="6" stroke-linejoin="round"/>
        <circle cx="300" cy="178" r="16" fill="${light}" stroke="${stroke}" stroke-width="5"/>
        <path d="M220 300 l-10 70 M268 306 l-4 66 M372 306 l4 66 M420 300 l10 70" stroke="${stroke}" stroke-width="8" stroke-linecap="round"/>
        <path d="M430 220 q40 -10 46 -52" fill="none" stroke="${stroke}" stroke-width="8" stroke-linecap="round"/>`;
    case 'mural': // 壁画：骑射出行线条
      return `
        <rect x="150" y="110" width="340" height="220" rx="8" fill="${light}" stroke="${stroke}" stroke-width="6"/>
        <path d="M190 280 q40 -70 90 -30 q40 34 80 -6 q50 -44 110 20" fill="none" stroke="${stroke}" stroke-width="6" stroke-linecap="round"/>
        <circle cx="270" cy="196" r="16" fill="${mid}" stroke="${stroke}" stroke-width="5"/>
        <path d="M270 212 l-8 40 M262 232 l-26 18 M276 232 l24 14" stroke="${stroke}" stroke-width="6" stroke-linecap="round"/>
        <path d="M380 170 l40 -30 M420 140 l-6 26 M420 140 l24 4" stroke="${stroke}" stroke-width="5" stroke-linecap="round"/>`;
    case 'silk': // T形帛画：T 形分隔 + 日月
      return `
        <path d="M250 80 h140 v120 h-40 v220 h-60 v-220 h-40 z" fill="${light}" stroke="${stroke}" stroke-width="6" stroke-linejoin="round"/>
        <circle cx="320" cy="140" r="22" fill="${mid}" stroke="${stroke}" stroke-width="5"/>
        <path d="M270 250 h100 M270 320 h100" stroke="${stroke}" stroke-width="5"/>
        <circle cx="300" cy="370" r="12" fill="${mid}"/><circle cx="340" cy="370" r="12" fill="${mid}"/>`;
    case 'textile': // 织绣：屏面 + 狮虎抽象条纹
      return `
        <rect x="180" y="90" width="280" height="250" rx="6" fill="${light}" stroke="${stroke}" stroke-width="6"/>
        <rect x="200" y="110" width="240" height="210" fill="none" stroke="${mid}" stroke-width="3"/>
        <path d="M230 250 q40 -90 90 -40 q50 -50 90 40" fill="none" stroke="${stroke}" stroke-width="7" stroke-linecap="round"/>
        <path d="M250 230 l26 14 M290 210 l10 26 M350 210 l-10 26 M390 230 l-26 14" stroke="${stroke}" stroke-width="5" stroke-linecap="round"/>`;
    default:
      return `<circle cx="320" cy="210" r="90" fill="${mid}" stroke="${stroke}" stroke-width="6"/>`;
  }
}

export function renderThemeSvg(theme) {
  const id = escId(theme.themeId);
  const [dark, lightBg, mid] = theme.palette || ['#333', '#f5f5f5', '#bbb'];
  const shape = motifShape(theme.motif || 'default', [dark, lightBg, mid]);
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420" viewBox="0 0 640 420" role="img" aria-label="blind exhibition illustration">
  <defs>
    <linearGradient id="bg-${id}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${lightBg}"/>
      <stop offset="1" stop-color="${mid}" stop-opacity="0.35"/>
    </linearGradient>
  </defs>
  <rect width="640" height="420" rx="18" fill="url(#bg-${id})"/>
  <rect x="24" y="24" width="592" height="372" rx="14" fill="none" stroke="${dark}" stroke-opacity="0.25" stroke-width="2"/>
  <circle cx="92" cy="86" r="40" fill="${dark}" opacity="0.08"/>
  <circle cx="556" cy="344" r="56" fill="${dark}" opacity="0.08"/>
  ${shape}
</svg>
`;
}
