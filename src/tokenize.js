// 中文按单字+二元组切分，拉丁字母与数字按词切分。纯函数、确定性。
const HAN = /\p{Script=Han}/u;

export function tokenize(text) {
  const tokens = [];
  const lower = String(text).toLowerCase();
  for (const m of lower.matchAll(/[a-z0-9]+/g)) tokens.push(m[0]);
  const han = [];
  for (const ch of String(text)) if (HAN.test(ch)) han.push(ch);
  for (const ch of han) tokens.push(ch);
  for (let i = 0; i < han.length - 1; i++) tokens.push(han[i] + han[i + 1]);
  return tokens;
}
